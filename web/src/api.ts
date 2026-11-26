import type { CountryInfo, CountrySummary, Game, GameSettings, Status } from '../../shared/types.ts';

export interface GameBrief { id: string; iso3: string; countryName: string; date: string; startDate: string; status: Game['status']; turns: number; createdAt: string; role?: string; settings?: GameSettings }

async function j<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((body as { error?: string }).error ?? `HTTP ${r.status}`);
  return body as T;
}

export const api = {
  status: () => j<Status>('/api/status'),
  countries: () => j<CountrySummary[]>('/api/countries'),
  country: (iso3: string) => j<CountryInfo & { briefingAsOf: string | null }>(`/api/countries/${iso3}`),
  games: () => j<GameBrief[]>('/api/games'),
  game: (id: string) => j<Game>(`/api/games/${id}`),
  newGame: (iso3: string, settings: GameSettings) => j<GameBrief>('/api/games', { method: 'POST', body: JSON.stringify({ iso3, settings }) }),
  act: (id: string, text: string) => j<{ ok: true }>(`/api/games/${id}/actions`, { method: 'POST', body: JSON.stringify({ text }) }),
  news: (id: string) => j<{ outlet: string; title: string; summary: string; url: string; published: string }[]>(`/api/games/${id}/news`),
  undo: (id: string) => j<{ ok: true }>(`/api/games/${id}/undo`, { method: 'POST', body: '{}' }),
};
