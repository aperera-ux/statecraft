import { useEffect, useMemo, useState } from 'react';
import type { CountryInfo, CountrySummary, Status } from '../../../shared/types.ts';
import type { GameBrief } from '../api.ts';
import { api } from '../api.ts';
import { fmtDate, fmtMoney, fmtPop } from '../format.ts';

interface Props {
  countries: CountrySummary[]; games: GameBrief[]; selected: string | null; status: Status | null;
  onSelect: (iso3: string) => void; onStart: (iso3: string) => Promise<void>; onOpen: (id: string) => void;
}

export function StartPanel({ countries, games, selected, status, onSelect, onStart, onOpen }: Props) {
  const [q, setQ] = useState('');
  const [info, setInfo] = useState<CountryInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    const xs = s ? countries.filter((c) => c.name.toLowerCase().includes(s) || c.iso3.toLowerCase() === s) : [...countries].sort((a, b) => (b.gdpUsdBn ?? 0) - (a.gdpUsdBn ?? 0));
    return xs.slice(0, 60);
  }, [q, countries]);
  useEffect(() => { setInfo(null); setErr(''); if (selected) api.country(selected).then(setInfo).catch(() => {}); }, [selected]);

  const d = info?.data ?? {};
  const row = (label: string, v: string, src?: { year: string; source: string }) => (
    <div className="kv" title={src ? `${src.source}, ${src.year}` : ''}><span>{label}</span><b>{v}</b>{src && <i>{src.year.slice(0, 4)}</i>}</div>
  );

  return (
    <aside className="panel left start">
      <h1>Choose a country to lead</h1>
      <p className="muted small">You take over as its real chief executive today, with the real constitution, parliament, economy and enemies. Click the globe or search.</p>
      <input className="search" placeholder="Search 220+ countries…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="country-list">
        {list.map((c) => (
          <button key={c.iso3} className={`country-row ${selected === c.iso3 ? 'on' : ''}`} onClick={() => onSelect(c.iso3)}>
            <span>{c.name}</span><span className="muted">{fmtMoney(c.gdpUsdBn)}</span>
          </button>
        ))}
      </div>
      {info && (
        <div className="country-card">
          <h2>{info.name}</h2>
          <div className="muted small">{info.region}{info.incomeLevel ? ` · ${info.incomeLevel}` : ''}{info.capital ? ` · ${info.capital}` : ''}</div>
          <div className="kvs">
            {row('Population', fmtPop(d.population?.value), d.population)}
            {row('GDP', fmtMoney(d.gdpUsdBn?.value), d.gdpUsdBn)}
            {row('Growth', d.gdpGrowth ? `${d.gdpGrowth.value.toFixed(1)}%` : '—', d.gdpGrowth)}
            {row('Inflation', d.inflation ? `${d.inflation.value.toFixed(1)}%` : '—', d.inflation)}
            {row('Govt debt', d.debtGdp ? `${d.debtGdp.value.toFixed(0)}% GDP` : '—', d.debtGdp)}
            {row('Military', d.milSpendGdp ? `${d.milSpendGdp.value.toFixed(1)}% GDP` : '—', d.milSpendGdp)}
            {row('Stability', d.wgiStability ? `${d.wgiStability.value.toFixed(0)}/100` : '—', d.wgiStability)}
          </div>
          {!countries.some((c) => c.iso3 === info.iso3) ? <div className="muted small" style={{ marginTop: 10 }}>A dependent territory without its own government to lead. Pick a country.</div> : <>
          <button className="primary big" disabled={busy || !status?.hasKey} onClick={async () => {
            setBusy(true); setErr('');
            try { await onStart(info.iso3); } catch (e) { setErr((e as Error).message); setBusy(false); }
          }}>{busy ? 'Starting…' : `Take power in ${info.name}`}</button>
          {err && <div className="error">{err}</div>}
          <div className="muted tiny">{status?.backend === 'cli' ? 'Starting researches the current government with live web search (takes 1–3 minutes on your Claude plan).' : 'Starting researches the current government with live web search (≈$0.25–0.45 of API use).'}</div></>}
        </div>
      )}
      {games.length > 0 && (
        <div className="saved">
          <h3>Continue</h3>
          {games.slice(0, 8).map((g) => (
            <button key={g.id} className="country-row" onClick={() => onOpen(g.id)}>
              <span>{g.countryName}{g.status === 'removed' ? ' (ousted)' : g.status === 'error' ? ' (failed)' : ''}</span>
              <span className="muted">{fmtDate(g.date)} · {g.turns} moves</span>
            </button>
          ))}
        </div>
      )}
    </aside>
  );
}
