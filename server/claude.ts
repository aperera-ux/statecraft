import Anthropic from '@anthropic-ai/sdk';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Source } from '../shared/types.ts';

export const HAIKU = 'claude-haiku-5-5';
export const SONNET = 'claude-sonnet-5-5';
export const OPUS = 'claude-opus-5-5';

// $ per million tokens (input, output). Cache reads ~0.1x input, cache writes 1.25x input. Web search $10 / 1000.
const PRICE: Record<string, [number, number]> = { [HAIKU]: [0.1, 0.5], [SONNET]: [2, 10], [OPUS]: [4, 20] };
const SEARCH_USD = 0.01;

const SPEND_PATH = 'data/cache/spend.json';
let spend: { day: string; usd: number } = { day: '', usd: 0 };
try { spend = JSON.parse(readFileSync(SPEND_PATH, 'utf8')); } catch { /* first run */ }
const today = () => new Date().toISOString().slice(0, 10);

export const dailyCapUsd = () => Number(process.env.STATECRAFT_DAILY_USD ?? 5);
export function todayUsd() { return spend.day === today() ? spend.usd : 0; }
export function budgetLeft() { return dailyCapUsd() - todayUsd(); }

export class BudgetError extends Error {}
export function assertBudget(needUsd = 0.05) {
  if (budgetLeft() < needUsd) throw new BudgetError(`Daily AI budget reached ($${todayUsd().toFixed(2)} of $${dailyCapUsd()}). Raise STATECRAFT_DAILY_USD in .env to continue today.`);
}

interface UsageLike { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null; server_tool_use?: { web_search_requests?: number | null } | null }
/** Records spend and returns this call's cost in USD. */
export function charge(model: string, u: UsageLike): number {
  const [pin, pout] = PRICE[model] ?? PRICE[OPUS];
  const usd = (u.input_tokens * pin + (u.cache_read_input_tokens ?? 0) * pin * 0.1 + (u.cache_creation_input_tokens ?? 0) * pin * 1.25 + u.output_tokens * pout) / 1e6
    + (u.server_tool_use?.web_search_requests ?? 0) * SEARCH_USD;
  if (spend.day !== today()) spend = { day: today(), usd: 0 };
  spend.usd += usd;
  try { mkdirSync(dirname(SPEND_PATH), { recursive: true }); writeFileSync(SPEND_PATH, JSON.stringify(spend)); } catch { /* non-fatal */ }
  return usd;
}

let client: Anthropic | null = null;
export const hasKey = () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
export function api(): Anthropic {
  if (!hasKey()) throw new Error('No ANTHROPIC_API_KEY in .env: the simulator needs Claude to judge actions.');
  client ??= new Anthropic({ maxRetries: 3, timeout: 10 * 60_000 });
  return client;
}

export class RefusalError extends Error {}

/**
 * Web research with Claude's server-side web search. Returns the model's notes plus every result URL it saw.
 * The notes are used as grounding for a later structured call (citations and structured output don't mix).
 */
export async function research(opts: { model: string; system: string; prompt: string; maxSearches: number; effort?: 'low' | 'medium' | 'high' }): Promise<{ notes: string; sources: Source[]; costUsd: number }> {
  assertBudget(0.1);
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: opts.prompt }];
  const sources = new Map<string, Source>();
  let notes = '';
  let cost = 0;
  for (let i = 0; i < 4; i++) {
    const r = await api().beta.messages.create({
      model: opts.model, max_tokens: 16000,
      system: opts.system,
      messages,
      tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: opts.maxSearches }],
      betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
      output_config: { effort: opts.effort ?? 'medium' },
    });
    cost += charge(opts.model, r.usage);
    for (const b of r.content) {
      if (b.type === 'text') notes += b.text;
      if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) {
        for (const s of b.content) if (s.type === 'web_search_result') sources.set(s.url, { title: s.title, url: s.url });
      }
    }
    if (r.stop_reason === 'refusal') throw new RefusalError('The model declined this research request.');
    if (r.stop_reason !== 'pause_turn') break;
    messages.push({ role: 'assistant', content: r.content as Anthropic.Beta.BetaContentBlockParam[] });
  }
  return { notes: notes.trim(), sources: [...sources.values()], costUsd: cost };
}
