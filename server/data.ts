import { readFileSync } from 'node:fs';
import type { CountryInfo, CountrySummary } from '../shared/types.ts';

interface Snapshot { fetchedAt: string; note: string; labels: Record<string, string>; countries: Record<string, CountryInfo> }

let snap: Snapshot | null = null;
export function snapshot(): Snapshot {
  snap ??= JSON.parse(readFileSync('data/countries.json', 'utf8')) as Snapshot;
  return snap;
}
export const country = (iso3: string): CountryInfo | undefined => snapshot().countries[iso3];

// Dependencies without a government of their own to lead (self-governing places like Greenland, Hong Kong or Taiwan stay playable).
const NOT_PLAYABLE = new Set(['ASM', 'BMU', 'CHI', 'CUW', 'CYM', 'GIB', 'GUM', 'IMN', 'MAF', 'MNP', 'NCL', 'PYF', 'SXM', 'TCA', 'VGB', 'VIR', 'ABW', 'ATA', 'ESH']);
export const playable = (iso3: string) => !!country(iso3) && !NOT_PLAYABLE.has(iso3);

export function summaries(): CountrySummary[] {
  return Object.values(snapshot().countries).filter((c) => playable(c.iso3))
    .map((c) => ({ iso3: c.iso3, name: c.name, region: c.region, population: c.data.population?.value, gdpUsdBn: c.data.gdpUsdBn?.value }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const fmt = (k: string, v: number) => {
  if (k === 'population' || k === 'armedForces') return v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : `${Math.round(v).toLocaleString('en-US')}`;
  if (k.endsWith('Usd')) return `$${(v / 1e9).toFixed(1)}bn`;
  if (k === 'gdpUsdBn') return `$${v.toFixed(0)}bn`;
  if (k === 'gdpPcPpp') return `$${Math.round(v).toLocaleString('en-US')}`;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
};

/** Indicator table for prompts: every value with its year and source. */
export function dataBlock(iso3: string): string {
  const c = country(iso3);
  if (!c) return '(no data snapshot for this country)';
  const s = snapshot();
  const lines = Object.entries(c.data).map(([k, d]) => `- ${s.labels[k] ?? k}: ${fmt(k, d.value)} (${d.year}; ${d.source})`);
  const proj = Object.entries(c.projections).map(([k, byYear]) => `- ${s.labels[k] ?? k}: ${Object.entries(byYear).map(([y, v]) => `${y}: ${v}`).join(', ')}`);
  return `${c.name} (${iso3}), ${c.region}, ${c.incomeLevel}; capital ${c.capital || 'n/a'}.\nIndicators (snapshot fetched ${s.fetchedAt}):\n${lines.join('\n')}\nIMF WEO path (years after the latest actual are projections):\n${proj.join('\n')}`;
}

export function briefStats(iso3: string): string {
  const c = country(iso3);
  if (!c) return iso3;
  const d = c.data;
  const bits = [d.gdpUsdBn && `GDP ${fmt('gdpUsdBn', d.gdpUsdBn.value)}`, d.population && `pop ${fmt('population', d.population.value)}`, d.milSpendGdp && `mil ${d.milSpendGdp.value.toFixed(1)}% GDP`].filter(Boolean);
  return `${c.name} (${iso3}${bits.length ? ', ' + bits.join(', ') : ''})`;
}

/** IMF WEO value interpolated to a date (linear between annual averages placed at mid-year). */
export function imfTrend(iso3: string, key: string, isoDate: string): number | null {
  const byYear = country(iso3)?.projections[key];
  if (!byYear) return null;
  const pts = Object.entries(byYear).map(([y, v]) => [Number(y) + 0.5, v] as const).sort((a, b) => a[0] - b[0]);
  if (!pts.length) return null;
  const d = new Date(isoDate);
  const t = d.getUTCFullYear() + (d.getUTCMonth() * 30.4 + d.getUTCDate()) / 365;
  if (t <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (t <= pts[i][0]) { const [t0, v0] = pts[i - 1]; const [t1, v1] = pts[i]; return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0); }
  }
  return pts[pts.length - 1][1];
}
