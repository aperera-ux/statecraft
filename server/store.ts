import { readFileSync, writeFileSync, readdirSync, mkdirSync, renameSync } from 'node:fs';
import type { Game } from '../shared/types.ts';

const DIR = 'data/games';
const games = new Map<string, Game>();

export function loadAll() {
  mkdirSync(DIR, { recursive: true });
  for (const f of readdirSync(DIR)) {
    if (!f.endsWith('.json')) continue;
    try {
      const g = JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8')) as Game;
      if (g.job) { g.job = null; if (g.status === 'preparing') { g.status = 'error'; g.error = 'Server restarted while preparing; start a new game.'; } }
      games.set(g.id, g);
    } catch { /* skip corrupt file */ }
  }
}
export const getGame = (id: string) => games.get(id);
export const listGames = () => [...games.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
export function saveGame(g: Game) {
  games.set(g.id, g);
  const tmp = `${DIR}/${g.id}.json.tmp`;
  writeFileSync(tmp, JSON.stringify(g));
  renameSync(tmp, `${DIR}/${g.id}.json`);
}
