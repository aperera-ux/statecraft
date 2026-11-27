import './env.ts';
import Fastify from 'fastify';
import { DEFAULT_SETTINGS, type Game, type GameSettings, type Status } from '../shared/types.ts';
import { BudgetError, PlanLimitError, RefusalError, backend, claudeBin, cliAuth, dailyCapUsd, ready, todayPlanUsd, todayUsd } from './claude.ts';
import { country, playable, snapshot, summaries } from './data.ts';
import { buildDossier, cachedDossier } from './dossier.ts';
import { initFromDossier, newGame } from './engine.ts';
import { headlinesForCountry, newsStats, startNews } from './news.ts';
import { getGame, listGames, loadAll, saveGame } from './store.ts';
import { runTurn, startHeadlines } from './turn.ts';

const PORT = Number(process.env.PORT ?? 8797);
const app = Fastify({ logger: false });
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const realToday = () => new Date().toISOString().slice(0, 10);

const errMsg = (e: unknown) => {
  if (e instanceof BudgetError || e instanceof RefusalError || e instanceof PlanLimitError) return e.message;
  const m = String((e as Error)?.message ?? e);
  if (/credit balance is too low/i.test(m)) return 'Your Anthropic API credit balance is empty. Add credits at console.anthropic.com (Plans & Billing), then try again.';
  if (/authentication|invalid x-api-key|401/i.test(m)) return 'The Anthropic API key in .env was rejected. Check ANTHROPIC_API_KEY.';
  if (/overloaded|529|rate limit|429/i.test(m)) return 'Claude is busy right now (rate limit or overload). Wait a minute and try again.';
  return `Something went wrong: ${m.slice(0, 300)}`;
};

/** Light game listing for the start screen. */
const brief = (g: Game) => ({ settings: g.settings ?? DEFAULT_SETTINGS, id: g.id, iso3: g.iso3, countryName: g.countryName, date: g.date, startDate: g.startDate, status: g.status, turns: g.turns.length, createdAt: g.createdAt, role: g.dossier?.playerRole.title });

app.get('/api/status', async (): Promise<Status> => ({ hasKey: ready(), backend: backend(), cli: { found: !!claudeBin(), ...cliAuth() }, todayPlanUsd: todayPlanUsd(), todayUsd: todayUsd(), dailyCapUsd: dailyCapUsd(), news: newsStats(), dataAsOf: snapshot().fetchedAt }));
app.get('/api/countries', async () => summaries());
app.get<{ Params: { iso3: string } }>('/api/countries/:iso3', async (req, reply) => {
  const c = country(req.params.iso3);
  if (!c) return reply.code(404).send({ error: 'unknown country' });
  return { ...c, briefingAsOf: cachedDossier(c.iso3, Infinity)?.asOf ?? null };
});
app.get('/api/games', async () => listGames().filter((g) => g.status !== 'error').map(brief));
app.get<{ Params: { id: string } }>('/api/games/:id', async (req, reply) => getGame(req.params.id) ?? reply.code(404).send({ error: 'no such game' }));

app.get<{ Params: { id: string } }>('/api/games/:id/news', async (req, reply) => {
  const g = getGame(req.params.id);
  if (!g) return reply.code(404).send({ error: 'no such game' });
  const terms = [g.countryName, country(g.iso3)?.capital ?? '', g.dossier?.playerRole.currentHolder.split(' ').slice(-1)[0] ?? ''];
  return headlinesForCountry(g.countryName, terms, 40, 0);
});

app.post<{ Body: { iso3: string; settings?: Partial<GameSettings> } }>('/api/games', async (req, reply) => {
  const iso3 = String(req.body?.iso3 ?? '').toUpperCase();
  if (!playable(iso3)) return reply.code(400).send({ error: 'That territory has no government of its own to lead. Pick a country.' });
  if (!ready()) return reply.code(400).send({ error: backend() === 'api' ? 'No ANTHROPIC_API_KEY in .env' : claudeBin() ? 'Claude Code is not signed in. In Terminal run: claude auth login' : 'Claude Code is not installed. See the setup steps on the left.' });
  const s = req.body?.settings ?? {};
  const settings: GameSettings = { rule: s.rule === 'total' ? 'total' : 'constitutional', context: s.context === 'quick' ? 'quick' : DEFAULT_SETTINGS.context };
  const g = newGame(iso3, realToday());
  g.settings = settings;
  saveGame(g);
  log(`new game ${g.id}: ${g.countryName} (${settings.rule}, ${settings.context})`);
  void (async () => {
    try {
      const d = await buildDossier(iso3, realToday(), log, settings.context === 'quick' ? Infinity : undefined);
      if (settings.context === 'quick') {
        // A fixed scenario: the game starts on the briefing's date, with the headlines of that moment.
        g.startDate = g.date = d.asOf.slice(0, 10);
        g.startHeadlines = await startHeadlines(g, d);
      }
      initFromDossier(g, d);
      g.costUsd += d.costUsd;
    } catch (e) {
      g.status = 'error'; g.error = errMsg(e); g.job = null;
      log(`game ${g.id} dossier failed:`, (e as Error).message);
    }
    saveGame(g);
  })();
  return brief(g);
});

app.post<{ Params: { id: string }; Body: { text: string } }>('/api/games/:id/actions', async (req, reply) => {
  const g = getGame(req.params.id);
  if (!g) return reply.code(404).send({ error: 'no such game' });
  const text = String(req.body?.text ?? '').trim().slice(0, 4000);
  if (!text) return reply.code(400).send({ error: 'empty action' });
  if (g.status !== 'active') return reply.code(409).send({ error: g.status === 'removed' ? 'You are no longer in power. Start a new game.' : 'Game is not ready.' });
  if (g.job) return reply.code(409).send({ error: 'Still resolving the previous action.' });
  g.job = { phase: 'classifying', text, startedAt: new Date().toISOString() };
  g.error = undefined;
  saveGame(g);
  void (async () => {
    try {
      await runTurn(g, text, (phase) => { g.job = { phase, text, startedAt: g.job?.startedAt ?? new Date().toISOString() }; }, log);
    } catch (e) {
      g.error = errMsg(e);
      log(`game ${g.id} turn failed:`, (e as Error).message);
    }
    g.job = null;
    saveGame(g);
  })();
  return { ok: true };
});

/** Undo the last turn (sandbox convenience): restores the state recorded before it. */
app.post<{ Params: { id: string } }>('/api/games/:id/undo', async (req, reply) => {
  const g = getGame(req.params.id);
  if (!g) return reply.code(404).send({ error: 'no such game' });
  if (g.job) return reply.code(409).send({ error: 'busy' });
  const snap = undoStack.get(g.id)?.pop();
  if (!snap) return reply.code(409).send({ error: 'Nothing to undo in this session.' });
  Object.assign(g, snap);
  saveGame(g);
  return { ok: true };
});
const undoStack = new Map<string, Game[]>();
app.addHook('preHandler', async (req) => {
  // Snapshot before each action so undo can restore it (in memory only).
  if (req.method === 'POST' && /\/api\/games\/[^/]+\/actions$/.test(req.url)) {
    const id = req.url.split('/')[3];
    const g = getGame(id);
    if (g && !g.job && g.status === 'active') {
      const st = undoStack.get(id) ?? [];
      st.push(structuredClone(g));
      if (st.length > 10) st.shift();
      undoStack.set(id, st);
    }
  }
});

loadAll();
startNews();
app.listen({ port: PORT, host: '127.0.0.1' }).then(() => log(`statecraft server on :${PORT} (AI: ${backend() === 'cli' ? 'Claude plan via CLI' : 'API key'}${ready() ? '' : ' NOT READY'}, data ${snapshot().fetchedAt})`));
