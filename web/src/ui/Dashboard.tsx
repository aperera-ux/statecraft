import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { METRICS, METRIC_INFO, type Game, type MetricKey } from '../../../shared/types.ts';
import { fmtDate, fmtMetric, goodness, relationColor, signed, metricLabel } from '../format.ts';
import { Spark } from './Spark.tsx';

export function Dashboard({ game, pick, names, onClearPick, onAddress }: { game: Game; pick: string | null; names: Record<string, string>; onClearPick: () => void; onAddress: (text: string) => void }) {
  const d = game.dossier!;
  const [tab, setTab] = useState<'state' | 'factions' | 'world' | 'news' | 'log' | 'dossier'>('state');
  const lastAction = [...game.turns].reverse().find((t) => t.kind === 'action');
  const risk = lastAction?.result?.removal.riskNext90Days;
  const rels = Object.values(game.relations).sort((a, b) => b.score - a.score);
  const picked = pick && pick !== game.iso3 ? game.relations[pick] : null;

  return (
    <aside className="panel left dash">
      <div className="ruler">
        <div className="muted tiny">{d.playerRole.title}</div>
        <div className="ruler-name">{game.countryName}</div>
        <div className="muted small">In place of {d.playerRole.currentHolder} ({d.playerRole.party}) · since {fmtDate(game.startDate)}</div>
        <div className="ruler-meta">
          {game.settings?.rule === 'total' ? <span>Rule by decree</span> : <span>Next election: <b>{d.nextElection.date}</b></span>}
          {risk != null && <span className={risk >= 0.25 ? 'bad' : risk >= 0.1 ? 'warn' : 'good'} title="Judge's estimated probability of losing power within 90 days if nothing changes">Ouster risk 90d: <b>{Math.round(risk * 100)}%</b></span>}
        </div>
      </div>

      {pick && pick !== game.iso3 && (
        <div className="pick-card">
          <div className="row-between"><b>{names[pick] ?? pick}</b><button className="ghost tiny-btn" onClick={onClearPick}>×</button></div>
          {picked ? (
            <>
              <div className="relbar"><div style={{ width: `${(picked.score + 100) / 2}%`, background: relationColor(picked.score) }} /></div>
              <div className="small">Relations {signed(picked.score, 0)}: {picked.note}</div>
            </>
          ) : <div className="muted small">No tracked relationship yet. Mention them in an action to engage.</div>}
          <div className="pick-actions">
            <button className="small" onClick={() => onAddress(`Toward ${names[pick] ?? pick}: `)}>Act toward {names[pick] ?? pick}</button>
            <button className="small ghost" onClick={() => onAddress(`What is the state of our relationship with ${names[pick] ?? pick}, and what are my options?`)}>Ask advisers</button>
          </div>
        </div>
      )}

      <nav className="tabs">
        {(['state', 'factions', 'world', 'news', 'log', 'dossier'] as const).map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{({ state: 'Scorecard', factions: 'Factions', world: 'Relations', news: 'News', log: 'Log', dossier: 'Dossier' } as const)[t]}</button>)}
      </nav>

      {tab === 'state' && (
        <>
          <div className="tiles">
            {METRICS.map((k) => <Tile key={k} k={k} game={game} />)}
          </div>
          <h3>Pending ({game.processes.length})</h3>
          {game.processes.length === 0 && <div className="muted small">Nothing in the pipeline.</div>}
          {game.processes.map((p) => (
            <div key={p.id} className="process">
              <div className="row-between"><b>{p.title}</b><span className="muted tiny">due {fmtDate(p.dueOn)}</span></div>
              <div className="small muted">{p.owner} · {p.description}</div>
            </div>
          ))}
        </>
      )}

      {tab === 'factions' && (
        <div className="factions">
          {[...game.factions].sort((a, b) => b.influence - a.influence).map((f) => (
            <div key={f.name} className="faction" title={f.notes}>
              <div className="row-between"><span>{f.name}</span><span className="muted tiny">{f.kind.replace('_', '/')} · influence {f.influence}</span></div>
              <div className="supportbar"><div className="mid" /><div className="fill" style={{ left: f.support >= 0 ? '50%' : `${50 + f.support / 2}%`, width: `${Math.abs(f.support) / 2}%`, background: f.support >= 0 ? 'var(--good)' : 'var(--bad)' }} /></div>
              <div className="tiny muted">support {signed(f.support, 0)} · {f.notes}</div>
            </div>
          ))}
        </div>
      )}

      {tab === 'world' && (
        <div className="relations">
          {rels.map((r) => (
            <div key={r.iso3} className="relation" title={r.note}>
              <span className="swatch" style={{ background: relationColor(r.score) }} />
              <span className="rname">{r.name}</span>
              <span className="rscore">{signed(r.score, 0)}</span>
              <div className="tiny muted rnote">{r.note}</div>
            </div>
          ))}
          <div className="muted tiny">Memberships: {d.memberships.join(', ')}</div>
        </div>
      )}

      {tab === 'news' && <News gameId={game.id} startDate={game.startDate} />}

      {tab === 'log' && (
        <div className="log">
          <div className="muted tiny">Your term so far: {game.turns.filter((t) => t.kind === 'action').length} moves over {Math.round((Date.parse(game.date) - Date.parse(game.startDate)) / 86400_000)} days · {game.costUsd > 0 ? `API cost $${game.costUsd.toFixed(2)}` : 'on your Claude plan'}</div>
          {[...game.turns].filter((t) => t.kind === 'action').reverse().map((t) => (
            <div key={t.id} className="log-item">
              <div className="tiny muted">{fmtDate(t.dateBefore)} → {fmtDate(t.dateAfter)}</div>
              <div className="small"><b>{t.result?.headline}</b></div>
              <div className="tiny muted">{t.text.slice(0, 140)}{t.text.length > 140 ? '…' : ''}</div>
            </div>
          ))}
        </div>
      )}

      {tab === 'dossier' && (
        <div className="dossier small">
          <p><b>{d.officialName}</b> · {d.systemType}</p>
          <p>{d.constitution}</p>
          <h4>Head of state</h4><p>{d.headOfState}</p>
          <h4>Your powers</h4><ul>{d.executivePowers.map((x) => <li key={x}>{x}</li>)}</ul>
          <h4>Checks on you</h4><ul>{d.checks.map((x) => <li key={x}>{x}</li>)}</ul>
          <h4>{d.legislature.name}</h4>
          <ul>{d.legislature.chambers.map((c) => <li key={c.name}><b>{c.name}</b>: {c.governmentSeats}/{c.seats} government seats. {c.notes}</li>)}</ul>
          <p className="muted">{d.legislature.notes}</p>
          <h4>Central bank</h4><p>{d.centralBank.name} ({d.centralBank.independent ? 'independent' : 'not independent'}), rate {d.centralBank.policyRate}. {d.centralBank.notes}</p>
          <h4>Military</h4><p>{d.military.nuclear ? 'Nuclear-armed. ' : ''}{d.military.notes}</p>
          <h4>Agenda you inherit</h4><ul>{d.currentAgenda.map((x) => <li key={x}>{x}</li>)}</ul>
          <h4>Live issues</h4><ul>{d.keyIssues.map((x) => <li key={x}>{x}</li>)}</ul>
          {(d.economyEstimates?.length ?? 0) > 0 && (<><h4>Economic estimates (not in IMF/World Bank data)</h4><ul>{d.economyEstimates!.map((e) => <li key={e.indicator}>{e.indicator}: {e.value} · {e.source}</li>)}</ul></>)}
          <h4>Approval at start</h4><p>{d.approval.value != null ? `${d.approval.value}%` : `no poll; estimated ${game.baseline.approval}% from the public's stance`} · {d.approval.source} {d.approval.date}</p>
          <h4>Sources ({d.sources.length})</h4>
          <ul className="sources">{d.sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.title || s.url}</a></li>)}</ul>
          <p className="muted tiny">Researched {fmtDate(d.asOf.slice(0, 10))} by {d.model} with live web search{d.costUsd > 0 ? ` ($${d.costUsd.toFixed(2)})` : ''}.</p>
        </div>
      )}
    </aside>
  );
}

function Tile({ k, game }: { k: MetricKey; game: Game }) {
  const v = game.metrics[k];
  const start = game.baseline[k];
  const delta = v - start;
  const g = goodness(k, delta);
  const series = game.history.map((h) => h.metrics[k]);
  return (
    <div className="tile" title={`${METRIC_INFO[k].help}\nStart: ${fmtMetric(k, start)}`}>
      <div className="tile-label">{metricLabel(k, game.settings?.rule === 'total')}</div>
      <div className="tile-val">{fmtMetric(k, v)}</div>
      <div className={`tile-delta ${g > 0 ? 'good' : g < 0 ? 'bad' : 'muted'}`}>{Math.abs(delta) < 0.05 ? 'no change' : `${signed(delta)} since start`}</div>
      <Spark values={series} color={g > 0 ? 'var(--good)' : g < 0 ? 'var(--bad)' : 'var(--muted)'} />
    </div>
  );
}

type Headline = { outlet: string; title: string; summary: string; url: string; published: string };
function News({ gameId, startDate }: { gameId: string; startDate: string }) {
  const [items, setItems] = useState<Headline[] | null>(null);
  useEffect(() => { api.news(gameId).then(setItems).catch(() => setItems([])); }, [gameId]);
  if (!items) return <div className="muted small">Loading…</div>;
  return (
    <div className="news">
      <div className="muted tiny">Real headlines mentioning your country from 22 outlets (live RSS). The simulation starts from this world on {fmtDate(startDate)}; anything after that date is simulated.</div>
      {items.length === 0 && <div className="muted small">No recent headlines mention your country.</div>}
      {items.map((h) => (
        <a key={h.url} className="headline-item" href={h.url} target="_blank" rel="noreferrer">
          <div className="small">{h.title}</div>
          <div className="tiny muted">{h.outlet} · {fmtDate(h.published.slice(0, 10))}</div>
        </a>
      ))}
    </div>
  );
}
