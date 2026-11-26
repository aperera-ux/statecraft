// Live headlines from editor-curated RSS feeds (list shared with Geo Pulse, probed 2026-11-12).
// Headlines ground the simulator's picture of "the world right now"; they are untrusted data, never instructions.
import { XMLParser } from 'fast-xml-parser';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

interface FeedDef { id: string; outlet: string; url: string }
export interface Headline { outlet: string; title: string; summary: string; url: string; published: string }

export const FEEDS: FeedDef[] = [
  { id: 'bbc-world', outlet: 'BBC News', url: 'https://feeds.bbci.co.uk/news/world/rss.xml' },
  { id: 'bbc-business', outlet: 'BBC News', url: 'https://feeds.bbci.co.uk/news/business/rss.xml' },
  { id: 'nyt-world', outlet: 'New York Times', url: 'https://rss.nytimes.com/services/xml/rss/nyt/World.xml' },
  { id: 'nyt-business', outlet: 'New York Times', url: 'https://rss.nytimes.com/services/xml/rss/nyt/Business.xml' },
  { id: 'guardian-world', outlet: 'The Guardian', url: 'https://www.theguardian.com/world/rss' },
  { id: 'wapo-world', outlet: 'Washington Post', url: 'https://feeds.washingtonpost.com/rss/world' },
  { id: 'aljazeera', outlet: 'Al Jazeera', url: 'https://www.aljazeera.com/xml/rss/all.xml' },
  { id: 'npr-world', outlet: 'NPR', url: 'https://feeds.npr.org/1004/rss.xml' },
  { id: 'dw-world', outlet: 'DW', url: 'https://rss.dw.com/rdf/rss-en-world' },
  { id: 'france24', outlet: 'France 24', url: 'https://www.france24.com/en/rss' },
  { id: 'rfi', outlet: 'RFI', url: 'https://www.rfi.fr/en/rss' },
  { id: 'euronews', outlet: 'Euronews', url: 'https://www.euronews.com/rss' },
  { id: 'cnbc-world', outlet: 'CNBC', url: 'https://www.cnbc.com/id/100727362/device/rss/rss.html' },
  { id: 'sky-world', outlet: 'Sky News', url: 'https://feeds.skynews.com/feeds/rss/world.xml' },
  { id: 'cbc-world', outlet: 'CBC News', url: 'https://www.cbc.ca/webfeed/rss/rss-world' },
  { id: 'abc-au', outlet: 'ABC News (Australia)', url: 'https://www.abc.net.au/news/feed/51120/rss.xml' },
  { id: 'hindu-intl', outlet: 'The Hindu', url: 'https://www.thehindu.com/news/international/feeder/default.rss' },
  { id: 'japantimes', outlet: 'The Japan Times', url: 'https://www.japantimes.co.jp/feed/' },
  { id: 'mee', outlet: 'Middle East Eye', url: 'https://www.middleeasteye.net/rss' },
  { id: 'africanews', outlet: 'Africanews', url: 'https://www.africanews.com/feed/rss' },
  { id: 'voa', outlet: 'VOA', url: 'https://www.voanews.com/api/zq$omekvi_' },
  { id: 'economist-intl', outlet: 'The Economist', url: 'https://www.economist.com/international/rss.xml' },
];

const CACHE = 'data/cache/news.json';
const KEEP_MS = 10 * 86400_000;
const POLL_MS = 15 * 60_000;
const UA = 'statecraft/0.1 (personal simulation; RSS reader)';

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', textNodeName: '#text', trimValues: true });
const decode = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;|&#x27;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/\s+/g, ' ').trim();
const text = (v: unknown): string => {
  if (v == null) return '';
  if (typeof v === 'string' || typeof v === 'number') return decode(String(v));
  if (Array.isArray(v)) return text(v[0]);
  if (typeof v === 'object') { const o = v as Record<string, unknown>; return text(o['#text'] ?? o['@href'] ?? ''); }
  return '';
};

export function parseFeed(xml: string, outlet: string, now = Date.now()): Headline[] {
  const doc = parser.parse(xml);
  const items: any[] = [].concat(doc?.rss?.channel?.item ?? [], doc?.['rdf:RDF']?.item ?? [], doc?.feed?.entry ?? []);
  const out: Headline[] = [];
  for (const it of items) {
    const title = text(it.title);
    let url = text(it.link);
    if (!url && typeof it.guid === 'string' && /^https?:/.test(it.guid)) url = it.guid;
    const t = Date.parse(text(it.pubDate ?? it['dc:date'] ?? it.published ?? it.updated));
    if (!title || !/^https?:\/\//.test(url) || !Number.isFinite(t)) continue;
    out.push({ outlet, title, url, summary: text(it.description ?? it.summary ?? '').slice(0, 300), published: new Date(Math.min(t, now)).toISOString() });
  }
  return out;
}

let store: { fetchedAt: string | null; items: Record<string, Headline> } = { fetchedAt: null, items: {} };
try { store = JSON.parse(readFileSync(CACHE, 'utf8')); } catch { /* first run */ }

export async function poll(log = console.log) {
  const now = Date.now();
  let ok = 0;
  await Promise.all(FEEDS.map(async (f) => {
    try {
      const r = await fetch(f.url, { headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/xml, text/xml' }, signal: AbortSignal.timeout(15_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      for (const h of parseFeed(await r.text(), f.outlet, now)) store.items[h.url.replace(/[?#].*$/, '')] ??= h;
      ok++;
    } catch { /* a dead feed is fine */ }
  }));
  for (const [k, h] of Object.entries(store.items)) if (now - Date.parse(h.published) > KEEP_MS) delete store.items[k];
  store.fetchedAt = new Date().toISOString();
  try { mkdirSync('data/cache', { recursive: true }); writeFileSync(CACHE, JSON.stringify(store)); } catch { /* non-fatal */ }
  log(`news: ${ok}/${FEEDS.length} feeds, ${Object.keys(store.items).length} headlines kept`);
}

export function startNews() {
  void poll();
  setInterval(() => void poll(), POLL_MS).unref?.();
}

export function newsStats() {
  const items = Object.values(store.items);
  return { articles: items.length, newest: items.reduce<string | null>((m, h) => (!m || h.published > m ? h.published : m), null), fetchedAt: store.fetchedAt };
}

const norm = (s: string) => s.toLowerCase();
/**
 * Headlines for the prompt: those mentioning any of `terms` (the ruler's country and its key partners) first,
 * then the most recent world headlines, deduplicated by title.
 */
export function headlinesFor(terms: string[], nRelevant = 35, nWorld = 20): Headline[] {
  const items = Object.values(store.items).sort((a, b) => b.published.localeCompare(a.published));
  const ts = terms.filter((t) => t.length >= 4).map(norm);
  const seen = new Set<string>();
  const pick = (h: Headline) => { const k = norm(h.title).slice(0, 60); if (seen.has(k)) return false; seen.add(k); return true; };
  const rel = items.filter((h) => { const s = norm(h.title + ' ' + h.summary); return ts.some((t) => s.includes(t)); }).filter(pick).slice(0, nRelevant);
  const world = items.filter(pick).slice(0, nWorld);
  return [...rel, ...world];
}

export const formatHeadlines = (hs: Headline[]) => hs.map((h) => `- ${h.published.slice(0, 10)} | ${h.outlet} | ${JSON.stringify(h.title)}${h.summary ? ` — ${JSON.stringify(h.summary.slice(0, 200))}` : ''}`).join('\n');

// ---- Per-country search feed (Google News RSS) for depth on any country, cached 30 minutes. ----
const countryCache = new Map<string, { at: number; items: Headline[] }>();
const COUNTRY_TTL = 30 * 60_000;
const POLITICS = '(government OR minister OR president OR "prime minister" OR parliament OR congress OR economy OR military OR election OR protest OR sanctions)';

export async function countryNews(name: string): Promise<Headline[]> {
  const hit = countryCache.get(name);
  if (hit && Date.now() - hit.at < COUNTRY_TTL) return hit.items;
  const short = name.replace(/,.*$/, '').replace(/\s*\(.*\)$/, '');
  const q = encodeURIComponent(`"${short}" ${POLITICS} when:14d`);
  try {
    const r = await fetch(`https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const items = parseFeed(await r.text(), 'Google News').map((h) => {
      const m = h.title.match(/^(.*) - ([^-]{2,60})$/); // "Headline - Outlet"
      return { ...h, title: m ? m[1] : h.title, outlet: m ? m[2] : h.outlet, summary: '' };
    }).sort((a, b) => b.published.localeCompare(a.published)).slice(0, 40);
    countryCache.set(name, { at: Date.now(), items });
    return items;
  } catch {
    return hit?.items ?? [];
  }
}

/** Country-specific headlines first (search feed + curated feeds), then world headlines. */
export async function headlinesForCountry(name: string, terms: string[], nRelevant = 35, nWorld = 20): Promise<Headline[]> {
  const local = await countryNews(name);
  const curated = headlinesFor(terms, nRelevant, nWorld);
  const seen = new Set<string>();
  const out: Headline[] = [];
  for (const h of [...local.slice(0, 25), ...curated]) {
    const k = h.title.toLowerCase().slice(0, 60);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(h);
  }
  return out;
}
