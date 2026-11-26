// Deterministic game mechanics: initial state from data + dossier, baseline drift, applying a judged turn.
import { randomUUID } from 'node:crypto';
import { METRICS, METRIC_INFO, type Dossier, type Game, type MetricKey, type Metrics, type Turn, type TurnResult } from '../shared/types.ts';
import { country, imfTrend } from './data.ts';

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const r1 = (x: number) => Math.round(x * 10) / 10;

export function addDays(iso: string, days: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + Math.round(days));
  return d.toISOString().slice(0, 10);
}

export function newGame(iso3: string, today: string): Game {
  const c = country(iso3);
  const zero = Object.fromEntries(METRICS.map((m) => [m, 0])) as Metrics;
  return {
    id: randomUUID().slice(0, 8), iso3, countryName: c?.name ?? iso3, createdAt: new Date().toISOString(),
    startDate: today, date: today, status: 'preparing', job: { phase: 'dossier', startedAt: new Date().toISOString() },
    metrics: zero, baseline: zero, history: [], factions: [], relations: {}, processes: [], turns: [], costUsd: 0,
  };
}

/** Starting metrics: economic values from the IMF/WB snapshot, political ones from the dossier. */
export function initFromDossier(g: Game, d: Dossier) {
  const c = country(g.iso3);
  const est = Object.fromEntries((d.economyEstimates ?? []).map((e) => [e.indicator, e.value]));
  const v = (k: string, fallback: number) => c?.data[k]?.value ?? est[k] ?? fallback;
  const lower = d.legislature.chambers[0];
  const share = lower && lower.seats > 0 ? lower.governmentSeats / lower.seats : 0.5;
  const totalInf = d.factions.reduce((s, f) => s + f.influence, 0) || 1;
  const factionSupport = d.factions.reduce((s, f) => s + f.influence * f.support, 0) / totalInf; // -100..100
  const relAvg = d.relations.length ? d.relations.reduce((s, r) => s + r.score, 0) / d.relations.length : 0;
  const m: Metrics = {
    // No poll (common in autocracies): infer from the public faction's stance rather than a flat default.
    approval: clamp(d.approval.value ?? 45 + (d.factions.find((f) => f.kind === 'public')?.support ?? 0) * 0.4, 5, 95),
    gdpGrowth: v('gdpGrowth', 2),
    inflation: v('inflation', 3),
    unemployment: v('unemployment', v('unemploymentWB', 6)),
    debtGdp: v('debtGdp', 60),
    fiscalBalanceGdp: v('fiscalBalanceGdp', -3),
    stability: v('wgiStability', 50),
    // Total rule: no parliament to count, so this becomes elite loyalty (influence-weighted faction support).
    politicalCapital: r1(clamp(g.settings?.rule === 'total' ? 50 + factionSupport / 2 : 0.5 * (50 + (share - 0.5) * 100) + 0.5 * (50 + factionSupport / 2), 5, 95)),
    internationalStanding: r1(clamp(50 + relAvg / 3 + (v('wgiVoice', 50) - 50) / 10, 5, 95)),
  };
  for (const k of METRICS) m[k] = r1(m[k]);
  g.dossier = d;
  g.metrics = m;
  g.baseline = { ...m };
  g.history = [{ date: g.date, metrics: { ...m } }];
  g.factions = d.factions.map((f) => ({ ...f }));
  g.relations = Object.fromEntries(d.relations.map((r) => [r.iso3, { ...r }]));
  g.status = 'active';
  g.job = null;
}

const IMF_KEYS: Partial<Record<MetricKey, string>> = { gdpGrowth: 'gdpGrowth', inflation: 'inflation', unemployment: 'unemployment', debtGdp: 'debtGdp', fiscalBalanceGdp: 'fiscalBalanceGdp' };

/** How the no-policy-change baseline (IMF WEO path) moves between two dates. */
export function baselineDrift(iso3: string, from: string, to: string): Partial<Metrics> {
  const out: Partial<Metrics> = {};
  for (const [m, k] of Object.entries(IMF_KEYS) as [MetricKey, string][]) {
    const a = imfTrend(iso3, k, from), b = imfTrend(iso3, k, to);
    if (a != null && b != null && Math.abs(b - a) >= 0.05) out[m] = r1(b - a);
  }
  return out;
}

export function applyTurn(g: Game, text: string, res: TurnResult, meta: { model: string; researched: boolean; research?: Turn['research']; costUsd: number }): Turn {
  const days = clamp(Math.round(res.daysElapsed), 1, 730);
  const before = g.date;
  const after = addDays(before, days);
  const drift = baselineDrift(g.iso3, before, after);
  const m = { ...g.metrics };
  for (const [k, d] of Object.entries(drift) as [MetricKey, number][]) m[k] += d;
  for (const ch of res.metricChanges) {
    if (!(ch.metric in m)) continue;
    const info = METRIC_INFO[ch.metric];
    m[ch.metric] = clamp(m[ch.metric] + ch.delta, info.min, info.max);
  }
  for (const k of METRICS) m[k] = r1(clamp(m[k], METRIC_INFO[k].min, METRIC_INFO[k].max));

  for (const fc of res.factionChanges) {
    const f = g.factions.find((x) => x.name.toLowerCase() === fc.faction.toLowerCase());
    if (f) f.support = Math.round(clamp(f.support + fc.supportDelta, -100, 100));
  }
  for (const rc of res.relationChanges) {
    const iso = rc.iso3.toUpperCase();
    if (iso === g.iso3 || !/^[A-Z]{3}$/.test(iso)) continue;
    const cur = g.relations[iso] ?? { iso3: iso, name: country(iso)?.name ?? iso, score: 0, note: '' };
    cur.score = Math.round(clamp(cur.score + rc.delta, -100, 100));
    cur.note = rc.reason;
    g.relations[iso] = cur;
  }
  const resolved = new Set(res.processesResolved.map((p) => p.id));
  g.processes = g.processes.filter((p) => !resolved.has(p.id));
  for (const pd of res.processesDelayed ?? []) {
    const p = g.processes.find((x) => x.id === pd.id);
    if (p) { p.dueOn = addDays(after, clamp(pd.newDaysToResolve, 1, 1460)); p.description = `${p.description} [Delayed: ${pd.reason}]`; }
  }
  let n = g.processes.reduce((mx, p) => Math.max(mx, Number(p.id.slice(1)) || 0), g.turns.length * 10); // ids stay unique across the game
  for (const p of res.processesStarted) {
    g.processes.push({ id: `p${++n}`, title: p.title, description: p.description, owner: p.owner, startedOn: after, dueOn: addDays(after, clamp(p.daysToResolve, 1, 1460)) });
  }

  const turn: Turn = {
    id: randomUUID().slice(0, 8), kind: 'action', text, dateBefore: before, dateAfter: after,
    model: meta.model, researched: meta.researched, research: meta.research, result: { ...res, daysElapsed: days }, drift,
    metricsAfter: m, costUsd: meta.costUsd, at: new Date().toISOString(),
  };
  g.turns.push(turn);
  g.metrics = m;
  g.date = after;
  g.history.push({ date: after, metrics: { ...m } });
  g.costUsd += meta.costUsd;
  if (res.removal.removed) g.status = 'removed';
  return turn;
}

export function applyQuestion(g: Game, text: string, answer: string, meta: { model: string; researched: boolean; research?: Turn['research']; costUsd: number }): Turn {
  const t: Turn = { id: randomUUID().slice(0, 8), kind: 'question', text, dateBefore: g.date, dateAfter: g.date, model: meta.model, researched: meta.researched, research: meta.research, answer, metricsAfter: { ...g.metrics }, costUsd: meta.costUsd, at: new Date().toISOString() };
  g.turns.push(t);
  g.costUsd += meta.costUsd;
  return t;
}
