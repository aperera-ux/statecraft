import { useEffect, useRef, useState } from 'react';
import { METRIC_INFO, type Game, type MetricKey, type Turn } from '../../../shared/types.ts';
import { api } from '../api.ts';
import { fmtDate, goodness, metricLabel, signed } from '../format.ts';
import { Markdown } from './Markdown.tsx';

const PHASE: Record<string, string> = {
  classifying: 'Reading your order…',
  researching: 'Checking the latest facts with live web search…',
  adjudicating: 'Simulating how institutions, markets and other countries respond…',
  answering: 'Your advisers are preparing an answer…',
};

const SUGGESTIONS = [
  'What are my most urgent problems right now?',
  'What can I do on my own authority, without parliament?',
  'Wait 30 days and report.',
];
const SUGGESTIONS_TOTAL = [
  'Who could overthrow me, and how loyal are they?',
  'What should my first decrees be?',
  'Wait 30 days and report.',
];

export function Chat({ game, prefill, onSent, onUndo }: { game: Game; prefill: { text: string; n: number } | null; onSent: () => void; onUndo: () => void }) {
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [now, setNow] = useState(Date.now());
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (prefill) { setText(prefill.text); setTimeout(() => { inputRef.current?.focus(); inputRef.current?.setSelectionRange(prefill.text.length, prefill.text.length); }, 0); } }, [prefill]);
  const busy = !!game.job;
  const ended = game.status === 'removed';
  const total = game.settings?.rule === 'total';
  const quick = game.settings?.context === 'quick';
  const lastTurn = game.turns[game.turns.length - 1];
  const issue = !busy && !ended && lastTurn?.kind === 'action' ? lastTurn.result?.pressingIssue : undefined;

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [game.turns.length, busy]);
  useEffect(() => { if (!busy) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [busy]);
  useEffect(() => { if (game.error) setErr(game.error); }, [game.error]);

  const send = async (t = text) => {
    const s = t.trim();
    if (!s || busy) return;
    setErr('');
    try { await api.act(game.id, s); setText(''); onSent(); } catch (e) { setErr((e as Error).message); }
  };

  return (
    <section className="panel right chat">
      <div className="chat-log">
        {game.turns.length === 0 && (
          <div className="welcome">
            <h2>{total ? `You are now the absolute ruler of ${game.countryName}.` : `You are now ${game.dossier!.playerRole.title} of ${game.countryName}.`}</h2>
            <p>{total ? 'Your word is law: no parliament, court or election can stop an order. But generals, security chiefs, oligarchs, the street, markets and foreign powers can, and the ones you push too hard will try to remove you.' : 'Type what you want to do: give orders, propose laws, call foreign leaders, set budgets, move troops, make speeches.'} Ask your advisers a question and no time passes. Each order advances the clock by as long as it realistically takes.</p>
            <p className="muted small">{quick ? `Fixed scenario: the world as of ${fmtDate(game.startDate)} from the country briefing, IMF/World Bank data and that day's headlines. No web searching during play.` : `Outcomes are judged by Claude against ${total ? 'the loyalties and capacities of your regime' : 'your real constitutional powers, the parliament\'s arithmetic'}, live news and IMF/World Bank data. Major moves go to Claude Opus with live research.`}</p>
            {game.dossier!.keyIssues.length > 0 && (<><h4>What you inherit</h4><ul className="small">{game.dossier!.keyIssues.slice(0, 7).map((x) => <li key={x}>{x}</li>)}</ul></>)}
            <div className="suggestions">{(total ? SUGGESTIONS_TOTAL : SUGGESTIONS).map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}</div>
          </div>
        )}
        {game.turns.map((t) => <TurnView key={t.id} t={t} total={total} />)}
        {issue && issue.title && (
          <div className="issue">
            <div className="issue-tag">On your desk</div>
            <h4>{issue.title}</h4>
            <p className="small">{issue.situation}</p>
            <div className="issue-options">
              {issue.options.map((o) => <button key={o} onClick={() => send(o)}>{o}</button>)}
              <button className="ghost" onClick={() => inputRef.current?.focus()}>Something else…</button>
            </div>
          </div>
        )}
        {busy && (
          <>
            <div className="msg me">{game.job!.text}</div>
            <div className="thinking"><div className="spinner small" />{PHASE[game.job!.phase] ?? 'Working…'} <span className="muted">{Math.round((now - Date.parse(game.job!.startedAt)) / 1000)}s</span></div>
          </>
        )}
        {ended && <div className="ended">Your time in office is over. Start a new game from the country picker.</div>}
        <div ref={endRef} />
      </div>
      {err && <div className="error">{err}</div>}
      <div className="composer">
        <textarea ref={inputRef} value={text} disabled={busy || ended} placeholder={ended ? 'Out of power' : 'Your orders, or a question for your advisers…'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }} />
        <div className="composer-row">
          <span className="waits">
            <span className="muted tiny">Let time pass:</span>
            {[['1 wk', 7], ['1 mo', 30], ['3 mo', 90]].map(([l, d]) => <button key={l} className="ghost small" disabled={busy || ended} title={`Take no new initiative for ${d} days and see what happens`} onClick={() => send(`Wait ${d} days, handling only routine government business, and report what happened.`)}>{l}</button>)}
          </span>
          <span>
            {game.turns.length > 0 && <button className="ghost" disabled={busy} onClick={onUndo} title="Undo the last move (this session only)">Undo</button>}
            <button className="primary" disabled={busy || ended || !text.trim()} onClick={() => send()}>Send</button>
          </span>
        </div>
      </div>
    </section>
  );
}

const FEAS: Record<string, [string, string]> = {
  within_powers: ['Within your powers', 'good'],
  needs_approval: ['Needs approval', 'warn'],
  blocked: ['Blocked', 'bad'],
  unconstitutional: ['Unconstitutional', 'bad'],
};

function TurnView({ t, total }: { t: Turn; total: boolean }) {
  const [open, setOpen] = useState(false);
  if (t.kind === 'question') {
    return (
      <>
        <div className="msg me">{t.text}</div>
        <div className="msg advisor">
          <div className="msg-head"><span className="tag">Advisers</span><span className="muted tiny">{fmtDate(t.dateBefore)} · no time passes{t.researched ? ' · web-checked' : ''}</span></div>
          <Markdown text={t.answer ?? ''} />
          {t.research && t.research.sources.length > 0 && <Sources sources={t.research.sources} />}
        </div>
      </>
    );
  }
  const r = t.result!;
  const [feasLabel, feasCls] = total && r.legalPath.feasibility === 'within_powers' ? ['By decree', 'good'] : FEAS[r.legalPath.feasibility] ?? ['', ''];
  const drift = Object.entries(t.drift ?? {}) as [MetricKey, number][];
  return (
    <>
      <div className="msg me">{t.text}</div>
      <article className="result">
        <div className="result-meta">
          <span className="date-range">{fmtDate(t.dateBefore)} → {fmtDate(t.dateAfter)} <span className="muted">({r.daysElapsed} days)</span></span>
          <span className={`pill ${feasCls}`} title={r.legalPath.explanation}>{feasLabel}</span>
          <span className="muted tiny" title="Model that judged this turn">{t.model.replace('claude-', '')}{t.researched ? ' · web-checked' : ''}</span>
        </div>
        <h3 className="headline">{r.headline}</h3>
        <div className="changes">
          {r.metricChanges.map((c) => {
            const g = goodness(c.metric, c.delta);
            return (
              <span key={c.metric} className={`chip ${g > 0 ? 'good' : g < 0 ? 'bad' : ''}`} title={`${c.reason}\nRange ${signed(c.low)} to ${signed(c.high)} · ${c.confidence} confidence`}>
                {metricLabel(c.metric, total)} {signed(c.delta)}<i> ({signed(c.low)}…{signed(c.high)})</i>
              </span>
            );
          })}
        </div>
        <Markdown text={r.narrative} />
        {r.removal.removed && <div className="ended">Removed from power: {r.removal.how}</div>}
        <div className="advisor-note"><b>Chief of staff:</b> {r.advisorNote}</div>
        <button className="ghost small" onClick={() => setOpen(!open)}>{open ? 'Hide details' : `Details: legal path, ${r.reactions.length} reactions, ${r.worldEvents.length} world events`}</button>
        {open && (
          <div className="details">
            <h4>{total ? 'How it gets done' : 'How it works legally'}</h4>
            <p className="small"><b>{r.legalPath.authority.replace(/[.\s]+$/, '')}.</b> {r.legalPath.explanation}{r.legalPath.needsApprovalFrom.length ? ` Needs: ${r.legalPath.needsApprovalFrom.join(', ')}.` : ''}</p>
            <h4>Effects</h4>
            <ul className="small">
              {r.metricChanges.map((c) => <li key={c.metric}><b>{metricLabel(c.metric, total)} {signed(c.delta)}</b> (range {signed(c.low)} to {signed(c.high)}, {c.confidence} confidence): {c.reason}</li>)}
              {drift.length > 0 && <li className="muted">Baseline drift over the period (IMF WEO path, applied automatically): {drift.map(([k, v]) => `${METRIC_INFO[k].label} ${signed(v)}`).join(', ')}</li>}
              {r.factionChanges.map((f) => <li key={f.faction}>{f.faction}: support {signed(f.supportDelta, 0)}. {f.reason}</li>)}
              {r.relationChanges.map((x) => <li key={x.iso3}>Relations with {x.iso3}: {signed(x.delta, 0)}. {x.reason}</li>)}
            </ul>
            <h4>Reactions</h4>
            <ul className="small reactions">{r.reactions.map((x, i) => <li key={i}><span className={`stance ${x.stance}`}>{x.stance}</span> <b>{x.actor}:</b> {x.response}</li>)}</ul>
            {r.processesStarted.length + r.processesResolved.length + (r.processesDelayed?.length ?? 0) > 0 && (
              <>
                <h4>Processes</h4>
                <ul className="small">
                  {r.processesStarted.map((p) => <li key={p.title}>Started: <b>{p.title}</b> (~{p.daysToResolve} days, {p.owner})</li>)}
                  {r.processesResolved.map((p) => <li key={p.id}>Resolved {p.id}: {p.outcome}</li>)}
                  {(r.processesDelayed ?? []).map((p) => <li key={p.id}>Delayed {p.id} by ~{p.newDaysToResolve} days: {p.reason}</li>)}
                </ul>
              </>
            )}
            {r.worldEvents.length > 0 && (<><h4>Meanwhile</h4><ul className="small">{r.worldEvents.map((w, i) => <li key={i}><b>{w.title}.</b> {w.description}</li>)}</ul></>)}
            {r.risks.length > 0 && (<><h4>Risks</h4><ul className="small">{r.risks.map((x, i) => <li key={i}>{x}</li>)}</ul></>)}
            <p className="small muted">Ouster risk next 90 days: {Math.round(r.removal.riskNext90Days * 100)}% · {t.costUsd > 0 ? `cost $${t.costUsd.toFixed(3)}` : 'on your Claude plan'}</p>
            {t.research && (<><h4>Live research</h4><Markdown text={t.research.notes} /><Sources sources={t.research.sources} /></>)}
          </div>
        )}
      </article>
    </>
  );
}

function Sources({ sources }: { sources: { title: string; url: string }[] }) {
  return (
    <details className="sources-box">
      <summary className="tiny muted">{sources.length} web sources</summary>
      <ul className="sources">{sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.title || s.url}</a></li>)}</ul>
    </details>
  );
}
