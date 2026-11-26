import { describe, expect, it } from 'vitest';
import { addDays, applyTurn, baselineDrift, newGame } from '../server/engine.ts';
import { imfTrend } from '../server/data.ts';
import { judgeSystem, looksLikeQuestion, sanitize } from '../server/turn.ts';
import type { TurnResult } from '../shared/types.ts';

const base: TurnResult = {
  interpretation: 'x', legalPath: { authority: 'decree', needsApprovalFrom: [], feasibility: 'within_powers', explanation: '' },
  daysElapsed: 30, headline: 'h', narrative: 'n', metricChanges: [], factionChanges: [], relationChanges: [], reactions: [],
  processesStarted: [], processesResolved: [], worldEvents: [], risks: [], removal: { removed: false, how: '', riskNext90Days: 0.05 }, advisorNote: '',
};

function game() {
  const g = newGame('DEU', '2026-11-26');
  g.status = 'active';
  g.metrics = { approval: 40, gdpGrowth: 1, inflation: 2, unemployment: 4, debtGdp: 60, fiscalBalanceGdp: -3, stability: 70, politicalCapital: 50, internationalStanding: 70 };
  g.baseline = { ...g.metrics };
  g.factions = [{ name: 'SPD', kind: 'party', influence: 80, support: 50, notes: '' }];
  return g;
}

describe('dates', () => {
  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-20', 15)).toBe('2027-01-04');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  });
});

describe('IMF baseline', () => {
  it('interpolates between annual values', () => {
    const a = imfTrend('DEU', 'gdpGrowth', '2026-07-01');
    const b = imfTrend('DEU', 'gdpGrowth', '2027-07-01');
    const mid = imfTrend('DEU', 'gdpGrowth', '2027-01-01');
    expect(a).not.toBeNull();
    expect(mid!).toBeGreaterThanOrEqual(Math.min(a!, b!) - 1e-9);
    expect(mid!).toBeLessThanOrEqual(Math.max(a!, b!) + 1e-9);
  });
  it('drift is zero for a zero-length period', () => {
    expect(baselineDrift('DEU', '2026-11-26', '2026-11-26')).toEqual({});
  });
});

describe('applyTurn', () => {
  it('advances the date, applies changes, clamps to bounds, and records history', () => {
    const g = game();
    const t = applyTurn(g, 'do it', { ...base, daysElapsed: 10, metricChanges: [{ metric: 'approval', delta: 90, low: 80, high: 95, reason: '', confidence: 'low' }] }, { model: 'm', researched: false, costUsd: 0.01 });
    expect(g.date).toBe('2026-12-06');
    expect(g.metrics.approval).toBe(100);
    expect(g.history.length).toBe(1);
    expect(t.dateAfter).toBe('2026-12-06');
  });
  it('updates factions by name (case-insensitive) and relations, ignoring self and bad codes', () => {
    const g = game();
    applyTurn(g, 'x', { ...base, factionChanges: [{ faction: 'spd', supportDelta: -70, reason: '' }], relationChanges: [{ iso3: 'fra', delta: 20, reason: 'ok' }, { iso3: 'DEU', delta: 50, reason: '' }, { iso3: 'France', delta: 5, reason: '' }] }, { model: 'm', researched: false, costUsd: 0 });
    expect(g.factions[0].support).toBe(-20);
    expect(g.relations.FRA.score).toBe(20);
    expect(g.relations.DEU).toBeUndefined();
    expect(Object.keys(g.relations)).toEqual(['FRA']);
  });
  it('starts and resolves processes', () => {
    const g = game();
    applyTurn(g, 'x', { ...base, processesStarted: [{ title: 'Bill', description: '', daysToResolve: 60, owner: 'Bundestag' }] }, { model: 'm', researched: false, costUsd: 0 });
    expect(g.processes).toHaveLength(1);
    const id = g.processes[0].id;
    expect(g.processes[0].dueOn).toBe(addDays(g.date, 60));
    applyTurn(g, 'w', { ...base, daysElapsed: 5, processesDelayed: [{ id, newDaysToResolve: 20, reason: 'recess' }] }, { model: 'm', researched: false, costUsd: 0 });
    expect(g.processes[0].dueOn).toBe(addDays(g.date, 20));
    applyTurn(g, 'y', { ...base, processesResolved: [{ id, outcome: 'passed' }] }, { model: 'm', researched: false, costUsd: 0 });
    expect(g.processes).toHaveLength(0);
    applyTurn(g, 'z', { ...base, processesStarted: [{ title: 'Next', description: '', daysToResolve: 9, owner: 'x' }] }, { model: 'm', researched: false, costUsd: 0 });
    expect(g.processes[0].id).not.toBe(id);
  });
  it('ends the game on removal', () => {
    const g = game();
    applyTurn(g, 'x', { ...base, removal: { removed: true, how: 'coup', riskNext90Days: 1 } }, { model: 'm', researched: false, costUsd: 0 });
    expect(g.status).toBe('removed');
  });
});

describe('sanitize', () => {
  it('orders ranges around the central estimate and normalises percent probabilities', () => {
    const r = sanitize({ ...base, metricChanges: [{ metric: 'inflation', delta: 1, low: 2, high: 0.5, reason: '', confidence: 'low' }], removal: { removed: false, how: '', riskNext90Days: 30 } });
    expect(r.metricChanges[0]).toMatchObject({ low: 0.5, high: 2 });
    expect(r.removal.riskNext90Days).toBeCloseTo(0.3);
  });
});

describe('game modes', () => {
  it('total rule swaps the power and removal rules', () => {
    const t = judgeSystem({ rule: 'total', context: 'live' });
    expect(t).toContain('TOTAL RULE MODE');
    expect(t).not.toContain('POWER AND PROCESS');
    expect(t).toContain('no scheduled elections or impeachments');
    expect(t).not.toContain('lost election, impeachment completed');
    expect(t).toContain('WRITING');
    expect(t).toContain('pressingIssue');
  });
  it('constitutional mode keeps the original rules', () => {
    const t = judgeSystem({ rule: 'constitutional', context: 'quick' });
    expect(t).toContain('POWER AND PROCESS');
    expect(t).toContain('FIXED-CONTEXT MODE');
    expect(t).toContain('1-3 short, punchy paragraphs');
  });
  it('guesses questions locally in quick mode', () => {
    expect(looksLikeQuestion('What are my options on inflation?')).toBe(true);
    expect(looksLikeQuestion('Should I devalue')).toBe(true);
    expect(looksLikeQuestion('Nationalise the banks.')).toBe(false);
    expect(looksLikeQuestion('Wait 30 days, then what?')).toBe(false);
  });
});
