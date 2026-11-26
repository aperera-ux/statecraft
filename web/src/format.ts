import { METRIC_INFO, type MetricKey } from '../../shared/types.ts';

export const fmtMetric = (k: MetricKey, v: number) => {
  const u = METRIC_INFO[k].unit;
  return u === '%' || u === '% GDP' ? `${v.toFixed(1)}%` : v.toFixed(0);
};
/** Total rule re-labels political capital as elite loyalty. */
export const metricLabel = (k: MetricKey, total?: boolean) => (total && k === 'politicalCapital' ? 'Elite loyalty' : METRIC_INFO[k].label);
export const signed = (v: number, digits = 1) => { const a = Math.abs(v).toFixed(digits); return Number(a) === 0 ? '0' : `${v > 0 ? '+' : '−'}${a}`; };
/** Is a change good for the ruler? 1 good, -1 bad, 0 none. */
export const goodness = (k: MetricKey, delta: number) => (Math.abs(delta) < 1e-9 ? 0 : (METRIC_INFO[k].good === 'up' ? delta : -delta) > 0 ? 1 : -1);
export const fmtDate = (iso: string) => new Date(iso + (iso.length === 10 ? 'T00:00:00Z' : '')).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const fmtMoney = (bn?: number) => (bn == null ? '—' : bn >= 1000 ? `$${(bn / 1000).toFixed(2)}tn` : `$${bn.toFixed(0)}bn`);
export const fmtPop = (n?: number) => (n == null ? '—' : n >= 1e9 ? `${(n / 1e9).toFixed(2)}bn` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1e3)}k`);

/** Diverging colour for a relation score -100..100 (red hostile, slate neutral, blue friendly). */
export function relationColor(score: number): string {
  const t = Math.max(-1, Math.min(1, score / 100));
  const neutral = [58, 66, 82];
  const end = t >= 0 ? [64, 156, 255] : [232, 72, 72];
  const a = Math.abs(t) ** 0.8;
  const c = neutral.map((n, i) => Math.round(n + (end[i] - n) * a));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}
