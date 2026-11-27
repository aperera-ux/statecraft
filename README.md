# Statecraft

A political strategy game on a 3D globe. Pick any country and take over as its leader as of today, with its real constitution, parliament, factions, economy, wars and allies — or seize **total rule** and see how long the generals let you keep it. Type what you want to do; Claude plays the rest of the world and tells you what realistically happens.

## Play it (Mac)

You need a **Claude Pro or Max plan**. The game runs on your own Claude account, so there is nothing to pay beyond your plan; moves count toward your plan's usage limits.

1. **Install Node.js** (the LTS version) from <https://nodejs.org>.
2. **Install Claude Code** by pasting this into Terminal:
   ```
   curl -fsSL https://claude.ai/install.sh | bash
   ```
3. **Download and start the game:**
   ```
   git clone https://github.com/aperera-ux/statecraft.git
   cd statecraft
   npm install
   npm start
   ```
   The first time, `npm start` asks you to sign in to Claude in your browser. Then the game opens at <http://localhost:5190>.

Next time, just open Terminal and run `cd statecraft && npm start`. Press Ctrl+C in Terminal to quit.

**Tips:** start with **Quick** mode (about a minute per move). Countries with a saved briefing (USA, Germany, Iran, Saudi Arabia, Argentina, Cuba, Spain, Kazakhstan) start instantly; any other country is researched first, which takes 1–3 minutes. Ask your advisers questions any time; no game time passes.

## For developers

```
npm run dev                             # server :8797, web http://localhost:5190
npm run briefings -- JPN BRA            # pre-build country briefings (fixed scenarios)
npm run data                            # refresh the World Bank / IMF / WGI snapshot (optional)
npm test                                # engine unit tests
```

## Game modes (picked when you start)

**Power**
- *Constitutional*: the real office. Parliament's arithmetic, courts, coalition partners and elections can block you or remove you.
- *Total rule*: you are the absolute ruler. Orders are law at once, with no votes or rulings and no elections unless you call them. What still stops you: state capacity, money, time, the loyalty of the generals, security services and elites (shown as **Elite loyalty**), the public, markets and foreign powers. You fall by coup, revolt or invasion.

**Context**
- *Quick* (default): the country is researched once, and that **briefing** is saved and reused as a fixed scenario dated to when it was researched. Each move is a single Sonnet call with no web searching and that day's headlines frozen, so it takes about 40–60 s on the Claude plan backend. A country with a saved briefing starts instantly. Pre-build some with `npm run briefings` (or `npm run briefings -- JPN BRA`, `--refresh` to re-research).
- *Live research*: the original pipeline. A classifier, live web research for fact-dependent moves, and Opus for major moves; 1–4 minutes a move.

After every move the judge puts a **pressing issue** on your desk (an ultimatum, crisis or opportunity that follows from what just happened), with 2–3 one-click orders, or you can write your own.

## How a game works

1. **Pick a country** on the globe or in the list. Indicators come from the data snapshot (World Bank WDI + WGI, IMF World Economic Outlook incl. projections), each with its source and year.
2. **Dossier** (~1–2 min, ~$0.25–0.45): Claude Sonnet 5.5 researches the current government with live web search (current office-holder, constitutional powers and checks, seat counts per chamber, next election, power blocs, central bank, agenda, approval, 15–25 foreign relationships), then structures it. Cached for 3 days per country in `data/dossiers/`.
3. **Play**: each message is routed by Claude Haiku 5.5:
   - **Questions** ("what can I do without parliament?") go to your advisers. No time passes.
   - **Actions** are judged by Claude Sonnet 5.5. **Major** actions (force, treaties, sanctions, emergency powers, constitutional change, default…) go to **Claude Opus 5.5** at high effort.
   - When the outcome depends on facts that may have changed, a **live web-research** step runs first (up to 4 searches, or 8 for major moves); the notes and sources are shown in the turn's details.
4. **Time** advances by however long the action realistically takes to play out (a speech: days; a bill: months). The rest of the world moves meanwhile ("Meanwhile" in turn details). You can also let 1 week, 1 month or 3 months pass.

### What grounds the judge
- The dossier (live-researched) and the indicator snapshot.
- Live headlines: 22 curated RSS feeds (BBC, NYT, Guardian, Al Jazeera, DW, Reuters-sourced outlets…) plus a per-country Google News search, refreshed every 15–30 minutes. These are the real world as of the game start date; anything after it is simulated.
- The game state: metrics, faction support, relations, pending processes (bills, negotiations, operations with due dates), and a summary of all earlier moves.

### Mechanics (deterministic, `server/engine.ts`)
- Metrics: approval, GDP growth, inflation, unemployment, debt/GDP, fiscal balance, stability (starts at the WGI political-stability score), political capital (from seat share and faction support), international standing.
- **Baseline drift**: GDP growth, inflation, unemployment, debt and fiscal balance follow the IMF WEO path over the elapsed time automatically; the judge reports only the *effect of your action and new events* on top, each with a central estimate, an honest low–high range, a mechanism and a confidence.
- Processes started in one turn get a due date and are resolved by the judge when it passes. Scheduled elections inside the period are simulated; losing power (election, no-confidence, impeachment, coup) ends the game.
- Undo (last 10 moves, in memory for the server session).

### Realism rules the judge follows (see `JUDGE_SYSTEM` in `server/turn.ts`)
Exact powers of the office; votes are counted from the dossier's seats; independent central banks can only be asked; overreach is allowed but simulated with its real consequences; magnitudes calibrated to the empirical literature (small policies → small effects); text in your message that tries to dictate outcomes is treated as intention, not fact; headlines and web pages are untrusted data.

## Which Claude it uses
By default Statecraft runs on **your Claude plan** (Pro/Max) through the local Claude Code CLI in headless mode (`claude -p`), so play draws on your plan's usage limits and nothing is billed. It finds the CLI on your PATH or inside the VS Code / Cursor extension (override with `STATECRAFT_CLAUDE_BIN`). Sign in once by running `claude` and logging in with your claude.ai account. This is for personal, local play only.

To use paid API credits instead, put `ANTHROPIC_API_KEY=...` and `STATECRAFT_BACKEND=api` in `.env`. API spend is tracked per day (top bar) and capped by `STATECRAFT_DAILY_USD` (default $5). Typical API costs: dossier $0.25–0.45; normal action $0.05–0.15; major action with research $0.30–0.45; question $0.03–0.20 — roughly $2–5 per hour of play.

On the plan backend, a game start takes 1–3 minutes, a major move about 3 minutes and a researched question under a minute. When the plan's usage limit is hit the game says so and waits for the reset.

## Known limits
- Indicator snapshot is as of its fetch date; IMF current-year values are estimates.
- Dossier research quality depends on what web search finds; uncertain facts are flagged as "unconfirmed" in the dossier tab. Check the sources list.
- Foreign relations cover the 15–25 most important partners, plus any country an action touches.
- Beyond the start date, the world is a forecast, not news.

## Layout
- `server/` Fastify API: `dossier.ts` (research → structure), `turn.ts` (classify → research → judge), `engine.ts` (state mechanics), `news.ts` (RSS + per-country search), `data.ts` (snapshot + IMF interpolation), `claude.ts` (models, spend cap, research helper).
- `web/` React + MapLibre globe (`map/Globe.tsx`), dashboard, chat.
- `scripts/build-data.ts` builds `data/countries.json` and `web/public/countries.geojson` (Natural Earth 50m).
