import type { Game, Status } from '../../../shared/types.ts';
import { fmtDate } from '../format.ts';

export function TopBar({ status, game, onExit }: { status: Status | null; game: Game | null; onExit: () => void }) {
  const newsAgeH = status?.news.newest ? Math.round((Date.now() - Date.parse(status.news.newest)) / 3600_000) : null;
  return (
    <header className="topbar">
      <div className="brand" onClick={onExit} title="Back to country selection">STATECRAFT</div>
      {game?.dossier && (
        <div className="topbar-game">
          <span className="flag-dot" />
          <strong>{game.countryName}</strong>
          <span className="muted">{game.settings?.rule === 'total' ? 'Absolute ruler' : game.dossier.playerRole.title}</span>
          <span className="date-pill">{fmtDate(game.date)}</span>
          {game.settings?.rule === 'total' && <span className="pill crown" title="Total rule: your orders are law">Total rule</span>}
          {game.settings?.context === 'quick' && <span className="pill muted" title={`Fixed scenario as of ${game.startDate}; no web searching during play`}>Quick</span>}
          {game.status === 'removed' && <span className="pill bad">Out of power</span>}
        </div>
      )}
      <div className="topbar-right">
        {status && (
          <>
            <span className="muted" title="Indicator snapshot: World Bank WDI/WGI + IMF World Economic Outlook">data {status.dataAsOf}</span>
            <span className="muted" title="Live RSS headlines from 22 outlets, refreshed every 15 minutes">news {status.news.articles} · {newsAgeH == null ? '—' : `${newsAgeH}h old`}</span>
            {status.backend === 'cli'
              ? <span className="muted" title={`Running on your Claude plan through the Claude Code CLI; nothing is billed. Today's use would cost about $${status.todayPlanUsd.toFixed(2)} at API prices.`}>AI: Claude plan</span>
              : <span className={status.todayUsd > status.dailyCapUsd * 0.8 ? 'warn' : 'muted'} title="Claude API spend today vs daily cap (STATECRAFT_DAILY_USD)">AI ${status.todayUsd.toFixed(2)} / ${status.dailyCapUsd}</span>}
            {!status.hasKey && <span className="pill bad">{status.backend === 'api' ? 'no API key' : status.cli.found ? 'Claude not signed in' : 'Claude Code not installed'}</span>}
          </>
        )}
        {game && <button className="ghost" onClick={onExit}>Exit</button>}
      </div>
    </header>
  );
}
