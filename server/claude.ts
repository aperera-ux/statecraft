// All Claude calls go through here. Two backends:
//  - 'cli': the local Claude Code CLI in headless mode (`claude -p`), signed in with the user's claude.ai plan,
//           so play draws on the plan's usage limits instead of API credits. Personal, local use only.
//  - 'api': the Anthropic API with ANTHROPIC_API_KEY (pay per token, daily dollar cap).
// STATECRAFT_BACKEND=cli|api picks one; by default the CLI is used when it can be found.
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import type { Source } from '../shared/types.ts';

export const HAIKU = 'claude-haiku-5-5';
export const SONNET = 'claude-sonnet-5-5';
export const OPUS = 'claude-opus-5-5';
type Effort = 'low' | 'medium' | 'high';

// $ per million tokens (input, output). Cache reads ~0.1x input, cache writes 1.25x input. Web search $10 / 1000.
const PRICE: Record<string, [number, number]> = { [HAIKU]: [0.1, 0.5], [SONNET]: [2, 10], [OPUS]: [4, 20] };
const SEARCH_USD = 0.01;

// ---------------------------------------------------------------- spend tracking
const SPEND_PATH = 'data/cache/spend.json';
let spend: { day: string; usd: number; planUsd?: number } = { day: '', usd: 0 };
try { spend = JSON.parse(readFileSync(SPEND_PATH, 'utf8')); } catch { /* first run */ }
const today = () => new Date().toISOString().slice(0, 10);
function rollDay() { if (spend.day !== today()) spend = { day: today(), usd: 0, planUsd: 0 }; }
function saveSpend() { try { mkdirSync(dirname(SPEND_PATH), { recursive: true }); writeFileSync(SPEND_PATH, JSON.stringify(spend)); } catch { /* non-fatal */ } }

export const dailyCapUsd = () => Number(process.env.STATECRAFT_DAILY_USD ?? 5);
export function todayUsd() { return spend.day === today() ? spend.usd : 0; }
/** API-list-price equivalent of today's plan usage (informational; nothing is billed). */
export function todayPlanUsd() { return spend.day === today() ? spend.planUsd ?? 0 : 0; }
export function budgetLeft() { return dailyCapUsd() - todayUsd(); }

export class BudgetError extends Error {}
export function assertBudget(needUsd = 0.05) {
  if (backend() === 'cli') return; // plan usage limits are enforced by Claude itself
  if (budgetLeft() < needUsd) throw new BudgetError(`Daily AI budget reached ($${todayUsd().toFixed(2)} of $${dailyCapUsd()}). Raise STATECRAFT_DAILY_USD in .env to continue today.`);
}

interface UsageLike { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null; server_tool_use?: { web_search_requests?: number | null } | null }
/** Records API spend and returns this call's cost in USD. */
export function charge(model: string, u: UsageLike): number {
  const [pin, pout] = PRICE[model] ?? PRICE[OPUS];
  const usd = (u.input_tokens * pin + (u.cache_read_input_tokens ?? 0) * pin * 0.1 + (u.cache_creation_input_tokens ?? 0) * pin * 1.25 + u.output_tokens * pout) / 1e6
    + (u.server_tool_use?.web_search_requests ?? 0) * SEARCH_USD;
  rollDay(); spend.usd += usd; saveSpend();
  return usd;
}
function notePlanUse(usd: number) { rollDay(); spend.planUsd = (spend.planUsd ?? 0) + usd; saveSpend(); }

// ---------------------------------------------------------------- backend selection
let binCache: string | null | undefined;
/** Finds the Claude Code CLI: STATECRAFT_CLAUDE_BIN, then PATH, then the copy bundled with the VS Code / Cursor extension. */
export function claudeBin(): string | null {
  if (binCache !== undefined) return binCache;
  const cands: string[] = [];
  if (process.env.STATECRAFT_CLAUDE_BIN) cands.push(process.env.STATECRAFT_CLAUDE_BIN);
  try { cands.push(execFileSync('/bin/sh', ['-lc', 'command -v claude'], { encoding: 'utf8' }).trim()); } catch { /* not on PATH */ }
  cands.push(join(homedir(), '.claude/local/claude'), join(homedir(), '.local/bin/claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude');
  for (const root of ['.vscode/extensions', '.cursor/extensions', '.vscode-insiders/extensions']) {
    try {
      const dirs = readdirSync(join(homedir(), root)).filter((d) => d.startsWith('anthropic.claude-code-'))
        .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
      for (const d of dirs) cands.push(join(homedir(), root, d, 'resources/native-binary/claude'));
    } catch { /* no such editor */ }
  }
  binCache = cands.find((p) => p && existsSync(p)) ?? null;
  return binCache;
}

export const hasKey = () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
export function backend(): 'cli' | 'api' {
  const want = process.env.STATECRAFT_BACKEND;
  if (want === 'api') return 'api';
  if (want === 'cli') return 'cli';
  return claudeBin() ? 'cli' : 'api';
}
let authCache: { at: number; signedIn: boolean; plan: string | null } | null = null;
/** Whether the Claude Code CLI is signed in to a claude.ai account (cached 20 s). Only the flag and plan name are kept. */
export function cliAuth(): { signedIn: boolean; plan: string | null } {
  const bin = claudeBin();
  if (!bin) return { signedIn: false, plan: null };
  if (authCache && Date.now() - authCache.at < 20_000) return { signedIn: authCache.signedIn, plan: authCache.plan };
  const env = { ...process.env }; delete env.ANTHROPIC_API_KEY; delete env.ANTHROPIC_AUTH_TOKEN;
  try {
    const s = JSON.parse(execFileSync(bin, ['auth', 'status'], { encoding: 'utf8', env, timeout: 15_000 })) as { loggedIn?: boolean; subscriptionType?: string };
    authCache = { at: Date.now(), signedIn: !!s.loggedIn, plan: s.subscriptionType ?? null };
  } catch { authCache = { at: Date.now(), signedIn: false, plan: null }; }
  return { signedIn: authCache.signedIn, plan: authCache.plan };
}

/** True when some backend can run. */
export const ready = () => (backend() === 'cli' ? !!claudeBin() && cliAuth().signedIn : hasKey());

let client: Anthropic | null = null;
export function api(): Anthropic {
  if (!hasKey()) throw new Error('No ANTHROPIC_API_KEY in .env: the simulator needs Claude to judge actions.');
  client ??= new Anthropic({ maxRetries: 3, timeout: 10 * 60_000 });
  return client;
}

export class RefusalError extends Error {}
export class PlanLimitError extends Error {}

// ---------------------------------------------------------------- CLI runner
const CLI_DIR = resolve('data/cache/cli'); // neutral working dir: no project CLAUDE.md or settings get picked up
interface CliOut { text: string; structured?: unknown; sources: Source[]; searches: number; model: string }

function runCli(o: { model: string; system: string; prompt: string; schema?: object; webSearch?: boolean; effort: Effort; timeoutMs?: number }): Promise<CliOut> {
  const bin = claudeBin();
  if (!bin) throw new Error('Claude Code CLI not found. Install Claude Code, set STATECRAFT_CLAUDE_BIN, or use STATECRAFT_BACKEND=api.');
  mkdirSync(CLI_DIR, { recursive: true });
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--model', o.model, '--effort', o.effort,
    '--system-prompt', o.system, '--tools', o.webSearch ? 'WebSearch' : '', '--strict-mcp-config', '--setting-sources', '',
    '--disable-slash-commands', '--no-session-persistence'];
  if (o.webSearch) args.push('--allowed-tools', 'WebSearch');
  if (o.model === OPUS) args.push('--fallback-model', SONNET);
  if (o.schema) args.push('--json-schema', JSON.stringify(o.schema));
  // Strip API credentials so the CLI uses the claude.ai login, not the paid key.
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY; delete env.ANTHROPIC_AUTH_TOKEN;

  return new Promise((res, rej) => {
    const p = spawn(bin, args, { cwd: CLI_DIR, env, stdio: ['pipe', 'pipe', 'pipe'] });
    const sources = new Map<string, Source>();
    let buf = '', stderr = '', searches = 0, model = o.model, final: Record<string, unknown> | null = null, text = '';
    const timer = setTimeout(() => { p.kill('SIGTERM'); rej(new Error('Claude CLI timed out.')); }, o.timeoutMs ?? 12 * 60_000);
    const onLine = (line: string) => {
      if (!line.trim()) return;
      let ev: any; // eslint-disable-line @typescript-eslint/no-explicit-any
      try { ev = JSON.parse(line); } catch { return; }
      if (ev.type === 'system' && ev.subtype === 'init' && ev.model) model = ev.model;
      if (ev.type === 'assistant' && Array.isArray(ev.message?.content)) {
        if (ev.message.model) model = ev.message.model;
        for (const b of ev.message.content) {
          if (b.type === 'tool_use' && b.name === 'WebSearch') searches++;
          if (b.type === 'text') text += b.text;
        }
      }
      if (ev.type === 'user' && Array.isArray(ev.message?.content)) {
        for (const b of ev.message.content) {
          if (b.type !== 'tool_result') continue;
          const c = typeof b.content === 'string' ? b.content : Array.isArray(b.content) ? b.content.map((x: { text?: string }) => x.text ?? '').join('\n') : '';
          for (const m of c.matchAll(/Links:\s*(\[.*?\])\s*(?:\n|$)/g)) {
            try { for (const l of JSON.parse(m[1]) as { title: string; url: string }[]) if (l.url) sources.set(l.url, { title: l.title, url: l.url }); } catch { /* partial */ }
          }
        }
      }
      if (ev.type === 'result') final = ev;
    };
    p.stdout.on('data', (d: Buffer) => { buf += d.toString(); let i; while ((i = buf.indexOf('\n')) >= 0) { onLine(buf.slice(0, i)); buf = buf.slice(i + 1); } });
    p.stderr.on('data', (d: Buffer) => { stderr += d.toString(); });
    p.on('error', (e) => { clearTimeout(timer); rej(e); });
    p.on('close', (code) => {
      clearTimeout(timer);
      onLine(buf);
      const f = final as Record<string, any> | null; // eslint-disable-line @typescript-eslint/no-explicit-any
      if (f && typeof f.total_cost_usd === 'number') notePlanUse(f.total_cost_usd);
      if (!f || f.is_error || f.subtype !== 'success') {
        const msg = String(f?.result ?? (stderr.trim() || `exit code ${code}`));
        if (/usage limit|hit your limit|limit reached|resets? (at|in)/i.test(msg)) return rej(new PlanLimitError(`Your Claude plan's usage limit is reached (${msg.slice(0, 160)}). Wait for it to reset, or set STATECRAFT_BACKEND=api to use API credits.`));
        if (/not logged in|\/login|authenticat|oauth/i.test(msg)) return rej(new Error('Claude Code is not signed in. Run `claude` in a terminal and log in with your claude.ai account, then try again.'));
        if (f?.stop_reason === 'refusal') return rej(new RefusalError('The model declined this request.'));
        return rej(new Error(`Claude CLI failed: ${msg.slice(0, 300)}`));
      }
      res({ text: String(f.result ?? text).trim(), structured: f.structured_output, sources: [...sources.values()], searches, model });
    });
    p.stdin.end(o.prompt);
  });
}

// ---------------------------------------------------------------- high-level calls
/** Structured output validated against a zod schema. `cached` is a large stable system block (prompt-cached on the API). */
export async function structured<S extends z.ZodType>(o: { model: string; system: string; cached?: string; user: string; schema: S; effort: Effort; maxTokens: number; what: string }): Promise<{ data: z.infer<S>; costUsd: number; model: string }> {
  if (backend() === 'cli') {
    const jsonSchema = z.toJSONSchema(o.schema, { target: 'draft-7' });
    let lastErr = '';
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await runCli({ model: o.model, system: o.cached ? `${o.system}\n\n${o.cached}` : o.system, prompt: o.user + (lastErr ? `\n\n(Your previous answer did not match the schema: ${lastErr}. Return valid output.)` : ''), schema: jsonSchema, effort: o.effort });
      const parsed = o.schema.safeParse(r.structured ?? tryJson(r.text));
      if (parsed.success) return { data: parsed.data, costUsd: 0, model: r.model };
      lastErr = parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    }
    throw new Error(`${o.what} came back in the wrong shape (${lastErr}).`);
  }
  const system = [{ type: 'text' as const, text: o.system }, ...(o.cached ? [{ type: 'text' as const, text: o.cached, cache_control: { type: 'ephemeral' as const } }] : [])];
  if (o.model === HAIKU) {
    const r = await api().messages.parse({ model: o.model, max_tokens: o.maxTokens, system, messages: [{ role: 'user', content: o.user }], output_config: { effort: o.effort, format: zodOutputFormat(o.schema as never) } });
    const cost = charge(o.model, r.usage);
    if (r.stop_reason === 'refusal') throw new RefusalError(`The model declined: ${o.what}.`);
    if (!r.parsed_output) throw new Error(`${o.what} could not be parsed (stop: ${r.stop_reason}).`);
    return { data: r.parsed_output as z.infer<S>, costUsd: cost, model: r.model ?? o.model };
  }
  const r = await api().beta.messages.parse({
    model: o.model, max_tokens: o.maxTokens, system, messages: [{ role: 'user', content: o.user }],
    betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    output_config: { effort: o.effort, format: betaZodOutputFormat(o.schema as never) },
  });
  const cost = charge(o.model, r.usage);
  if (r.stop_reason === 'refusal') throw new RefusalError(`The model declined: ${o.what}.`);
  if (!r.parsed_output) throw new Error(`${o.what} could not be parsed (stop: ${r.stop_reason}).`);
  return { data: r.parsed_output as z.infer<S>, costUsd: cost, model: r.model ?? o.model };
}

/** Plain-text answer. */
export async function complete(o: { model: string; system: string; cached?: string; user: string; effort: Effort; maxTokens: number }): Promise<{ text: string; costUsd: number }> {
  if (backend() === 'cli') {
    const r = await runCli({ model: o.model, system: o.cached ? `${o.system}\n\n${o.cached}` : o.system, prompt: o.user, effort: o.effort });
    return { text: r.text, costUsd: 0 };
  }
  const system = [{ type: 'text' as const, text: o.system }, ...(o.cached ? [{ type: 'text' as const, text: o.cached, cache_control: { type: 'ephemeral' as const } }] : [])];
  const r = await api().beta.messages.create({
    model: o.model, max_tokens: o.maxTokens, system, messages: [{ role: 'user', content: o.user }],
    betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', output_config: { effort: o.effort },
  });
  const cost = charge(o.model, r.usage);
  if (r.stop_reason === 'refusal') throw new RefusalError('The model declined to answer that.');
  return { text: r.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim(), costUsd: cost };
}

function tryJson(s: string): unknown {
  const m = s.match(/\{[\s\S]*\}/);
  try { return m ? JSON.parse(m[0]) : undefined; } catch { return undefined; }
}

/**
 * Web research. Returns the model's notes plus every result URL it saw.
 * The notes are used as grounding for a later structured call.
 */
export async function research(opts: { model: string; system: string; prompt: string; maxSearches: number; effort?: Effort }): Promise<{ notes: string; sources: Source[]; costUsd: number }> {
  assertBudget(0.1);
  if (backend() === 'cli') {
    const r = await runCli({ model: opts.model, system: `${opts.system}\nUse at most ${opts.maxSearches} web searches.`, prompt: opts.prompt, webSearch: true, effort: opts.effort ?? 'medium' });
    return { notes: r.text, sources: r.sources, costUsd: 0 };
  }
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
