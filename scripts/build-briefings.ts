// Pre-builds country briefings (dossiers) so Quick-mode games start instantly from a fixed scenario.
// Each briefing is one web-researched dossier (~1-3 min on the Claude plan backend).
//   npm run briefings                 # the default set below, skipping ones already saved
//   npm run briefings -- JPN BRA      # specific countries
//   npm run briefings -- --refresh    # re-research even if saved
import '../server/env.ts';
import { buildDossier, cachedDossier } from '../server/dossier.ts';
import { playable } from '../server/data.ts';
import { backend } from '../server/claude.ts';

const DEFAULT = ['USA', 'CHN', 'RUS', 'UKR', 'GBR', 'FRA', 'DEU', 'JPN', 'IND', 'BRA', 'ISR', 'IRN', 'SAU', 'TUR', 'KOR', 'PRK', 'TWN', 'VEN', 'ARG', 'MEX', 'NGA', 'ZAF', 'EGY', 'CUB'];
const args = process.argv.slice(2);
const refresh = args.includes('--refresh');
const list = (args.filter((a) => !a.startsWith('--')).map((a) => a.toUpperCase()));
const todo = (list.length ? list : DEFAULT).filter((c) => {
  if (!playable(c)) { console.log(`skip ${c}: not a playable country`); return false; }
  if (!refresh && cachedDossier(c, Infinity)) { console.log(`skip ${c}: briefing already saved`); return false; }
  return true;
});
console.log(`building ${todo.length} briefings via ${backend() === 'cli' ? 'your Claude plan (CLI)' : 'the API'}`);
const today = new Date().toISOString().slice(0, 10);
for (const c of todo) {
  const t0 = Date.now();
  try {
    // maxAge 0 forces a fresh build when --refresh is set; otherwise nothing is cached for these anyway.
    await buildDossier(c, today, (...a: unknown[]) => console.log(' ', ...a), refresh ? 0 : Infinity);
    console.log(`ok ${c} in ${Math.round((Date.now() - t0) / 1000)}s`);
  } catch (e) {
    console.log(`FAILED ${c}: ${(e as Error).message}`);
    if (/usage limit/i.test((e as Error).message)) break;
  }
}
