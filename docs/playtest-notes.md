# Playtest notes (2026-11-26)

Live runs used to check realism. Total API spend for all of them: about $2.70.

| Country | Move | Judge | Days | Cost | What it got right |
|---|---|---|---|---|---|
| Germany | Temporary electricity tax and grid-fee cut, funded from the KTF climate fund | Sonnet | 21 | $0.07 | Named the legal channels: cabinet bill, Bundestag, Bundesrat, EU state-aid review. Small effects (inflation −0.2, approval +1.5). Opened a 30-day bill process. |
| Germany | Taurus "immediately" + 5,000-strong brigade to western Ukraine | Opus + research | 8 | $0.34 | Said "immediately" is physically impossible (6–10 weeks). Counted that CDU/CSU + Greens can't outvote SPD + AfD + Left. Moscow and US reactions plausible. Opened three linked processes. |
| Germany | Wait 30 days | Sonnet | 30 | $0.07 | Quiet holiday month. Resolved the coalition committee on its due date. Bill slipped (led to adding `processesDelayed`). |
| Argentina | Question: urgent problems; inflation tools without Congress | Sonnet + research | 0 | $0.19 | Cited October 2026 INDEC CPI (2.2% m/m), the vacant Chief of Cabinet, seat counts. Flagged what it could not confirm. |
| Argentina | Self-coup: state of siege, dissolve Congress, arrest opposition | Opus + research | 6 | $0.31 | Army refuses (Defence and Internal Security laws). Supreme Court annuls under Art. 36. Impeached 219–21 and removed 64–6. Villarruel sworn in. Game ends. |
| Iran | Via Oman: reopen Hormuz + ship 60% uranium to Russia for blockade lift + $20bn | Opus + research | 14 | $0.39 | Supreme Leader acts under Art. 110 through the SNSC. US counter-offers $6bn phased. Russia volunteers as custodian. Mines already laid don't obey the stand-down. Israeli coalition change extrapolated from real headlines. |

Dossiers: Germany $0.25 (54 sources), Argentina $0.43 (105), Iran $0.38 (95). All named the correct office-holder and seat counts, and flagged facts they could not confirm.

## Fixes made from these runs
- Research ran out of searches → recency-focused prompts, sequential searches, larger budgets.
- No approval poll (Iran) → estimate from the public faction instead of a flat 45%.
- A slipped bill stayed "pending" with a past due date → `processesDelayed`, OVERDUE flags.
- Thin country news → Google News per-country search feed.
- Countries without IMF data (Cuba, North Korea, Syria, Eritrea…) → the dossier estimates those indicators with sources. **Untested live**: the API credit balance ran out on the first try.

## To check next time
- Cuba or North Korea dossier (economy estimates path).
- A long game (20+ moves) for consistency and context size.
- An election falling inside a wait.

## Claude plan backend (2026-11-26)
- Cuba dossier via `claude -p` (Sonnet + WebSearch): 2m20s, 127 sources. Economy estimates filled GDP growth -10.3%, inflation 25%, and flagged debt/fiscal figures as stale 2017 estimates. Correct office-holder.
- Major move (farm reform) judged by Opus on the plan: about 3 min. Cited Decree 143, Law 185 and Constitution Art. 23; split decree-able price changes from the land-ownership bill (July 2027 session).
- Researched question: 48s. Would have cost about $0.43 at API prices for the dossier.

## Quick + Total rule modes (2026-11-26)
Added because Live mode felt slow and constrained ("not fun").
- Iran, total rule + quick, using the saved briefing: started instantly. First move (dissolve the Guardian Council and Assembly of Experts, replace the IRGC chief, lift the hijab law, call constituent elections) took **51 s** (Live mode was about 3 min). The orders went out, but the IRGC deputies stalled ("needs verification"), the Artesh stayed loyal but passive, and approval rose 11 while elite loyalty fell 34. Ouster risk 58%. The pressing issue was a veiled IRGC ultimatum with three real options.
- Follow-up via an issue option (live TV defiance), about 40 s: consistent with the previous move, ranks wavered, risk fell to 43%, and a new issue followed.
- Germany, constitutional + quick, a question: about 40 s, using the dossier seat math and IMF numbers without searching.
