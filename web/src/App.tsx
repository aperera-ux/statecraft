import { useEffect, useMemo, useState } from 'react';
import type { GameSettings, CountrySummary, Game, Status } from '../../shared/types.ts';
import { api, type GameBrief } from './api.ts';
import { Globe } from './map/Globe.tsx';
import { relationColor } from './format.ts';
import { StartPanel } from './ui/StartPanel.tsx';
import { Dashboard } from './ui/Dashboard.tsx';
import { Chat } from './ui/Chat.tsx';
import { TopBar } from './ui/TopBar.tsx';

const RULER = '#f2c14e';
const DEFAULT = '#2a3344';

export function App() {
  const [countries, setCountries] = useState<CountrySummary[]>([]);
  const [games, setGames] = useState<GameBrief[]>([]);
  const [status, setStatus] = useState<Status | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [gameId, setGameId] = useState<string | null>(() => new URLSearchParams(location.search).get('game'));
  const [fly, setFly] = useState<{ lon: number; lat: number; zoom?: number } | null>(null);
  const [mapPick, setMapPick] = useState<string | null>(null); // country clicked during a game
  const [prefill, setPrefill] = useState<{ text: string; n: number } | null>(null);

  useEffect(() => {
    api.countries().then(setCountries).catch(() => {});
    api.games().then(setGames).catch(() => {});
  }, []);
  useEffect(() => {
    const tick = () => api.status().then(setStatus).catch(() => {});
    tick();
    const t = setInterval(tick, 20_000);
    return () => clearInterval(t);
  }, []);

  // Poll the open game while it is preparing or resolving an action.
  useEffect(() => {
    if (!gameId) { setGame(null); return; }
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const g = await api.game(gameId);
        if (stop) return;
        setGame(g);
        if (g.status === 'preparing' || g.job) timer = setTimeout(load, 1500);
      } catch { if (!stop) setGameId(null); }
    };
    load();
    return () => { stop = true; clearTimeout(timer); };
  }, [gameId]);

  useEffect(() => {
    const u = new URL(location.href);
    if (gameId) u.searchParams.set('game', gameId); else u.searchParams.delete('game');
    history.replaceState(null, '', u);
  }, [gameId]);

  const refresh = () => { if (gameId) api.game(gameId).then(setGame).catch(() => {}); };
  const pollUntilDone = () => {
    if (!gameId) return;
    const go = async () => {
      const g = await api.game(gameId).catch(() => null);
      if (!g) return;
      setGame(g);
      if (g.job || g.status === 'preparing') setTimeout(go, 1500);
      else api.status().then(setStatus).catch(() => {});
    };
    setTimeout(go, 600);
  };

  const names = useMemo(() => Object.fromEntries(countries.map((c) => [c.iso3, c.name])), [countries]);

  const inGame = !!game && game.status !== 'preparing' && !!game.dossier;
  const colors = useMemo(() => {
    if (inGame && game) {
      const out: Record<string, string> = {};
      for (const r of Object.values(game.relations)) out[r.iso3] = relationColor(r.score);
      out[game.iso3] = RULER;
      return out;
    }
    return selected ? { [selected]: RULER } : {};
  }, [inGame, game, selected]);

  useEffect(() => {
    if (game?.dossier) {
      api.country(game.iso3).then((c) => { if (c.lat != null && c.lon != null) setFly({ lon: c.lon, lat: c.lat, zoom: 2.2 }); }).catch(() => {});
    }
  }, [game?.id, !!game?.dossier]);

  const touched = useMemo(() => {
    const last = game ? [...game.turns].reverse().find((t) => t.kind === 'action') : undefined;
    if (!last?.result) return [];
    const xs = new Set<string>(last.result.relationChanges.map((r) => r.iso3.toUpperCase()));
    for (const w of last.result.worldEvents) for (const c of w.countries) xs.add(c.toUpperCase());
    xs.delete(game!.iso3);
    return [...xs].filter((x) => /^[A-Z]{3}$/.test(x));
  }, [game?.turns.length]);

  const tooltip = (iso3: string, name: string) => {
    if (inGame && game) {
      if (iso3 === game.iso3) return `${name} (you)`;
      const r = game.relations[iso3];
      return r ? `${name}: relations ${r.score > 0 ? '+' : ''}${r.score}` : `${name}: no tracked relationship`;
    }
    return names[iso3] ?? name;
  };

  const start = async (iso3: string, settings: GameSettings) => {
    const g = await api.newGame(iso3, settings);
    setGames((gs) => [g, ...gs]);
    setGameId(g.id);
  };

  return (
    <div className="app">
      <Globe
        colors={colors}
        defaultColor={DEFAULT}
        outline={inGame ? game!.iso3 : selected}
        touched={inGame ? touched : []}
        selected={inGame ? mapPick : null}
        flyTo={fly}
        tooltip={tooltip}
        onSelect={(iso) => {
          if (inGame) setMapPick(iso);
          else if (iso) setSelected(iso);
        }}
      />
      <TopBar status={status} game={game} onExit={() => { setGameId(null); setMapPick(null); api.games().then(setGames).catch(() => {}); }} />
      {!gameId && (
        <StartPanel countries={countries} games={games} selected={selected} status={status}
          onSelect={(iso) => { setSelected(iso); api.country(iso).then((c) => { if (c.lat != null && c.lon != null) setFly({ lon: c.lon, lat: c.lat, zoom: 2.4 }); }).catch(() => {}); }}
          onStart={start} onOpen={(id) => setGameId(id)} />
      )}
      {gameId && game && !inGame && <Preparing game={game} onBack={() => setGameId(null)} />}
      {inGame && game && (
        <>
          <Dashboard game={game} pick={mapPick} names={names} onClearPick={() => setMapPick(null)} onAddress={(t) => setPrefill({ text: t, n: Date.now() })} />
          <div className="legend">
            <span><i style={{ background: '#f2c14e' }} />You</span>
            <span className="grad" />
            <span className="muted">hostile · neutral · ally</span>
            <span><i style={{ background: 'transparent', border: '1px dashed #ffd98a' }} />last move</span>
          </div>
          <Chat game={game} prefill={prefill} onSent={pollUntilDone} onUndo={async () => { await api.undo(game.id).catch((e) => alert(e.message)); refresh(); }} />
        </>
      )}
    </div>
  );
}

function Preparing({ game, onBack }: { game: Game; onBack: () => void }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const secs = game.job ? Math.round((now - Date.parse(game.job.startedAt)) / 1000) : 0;
  return (
    <div className="center-card">
      {game.status === 'error' ? (
        <>
          <h2>Could not prepare {game.countryName}</h2>
          <p className="muted">{game.error}</p>
          <button onClick={onBack}>Back</button>
        </>
      ) : (
        <>
          <div className="spinner" />
          <h2>Briefing you on {game.countryName}</h2>
          <p className="muted">Researching the current government, constitution, parliament, factions and foreign relations with live web search, then building your dossier. This usually takes 1–2 minutes. ({secs}s)</p>
        </>
      )}
    </div>
  );
}
