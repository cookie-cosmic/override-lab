# Apex feature preservation and navigation map

All routes below retain the existing API, data ownership and numerical engines. Season context is carried by the shared router. Event context is carried by competition links. Role/feature restrictions still apply server-side.

| Retained workflow | New destination | Original implementation |
| --- | --- | --- |
| Team overview, record, season metrics, insights, recent results/activity, next registered event | Overview / home | Home, Dashboard, History |
| Team/workspace switching | Sidebar switcher; Settings → Workspace & session | TeamSwitcher, TeamContext, AccessContext |
| Event/season selection | Context bar; Events & Data | SeasonPicker and original context handlers |
| Next match, partners/opponents, estimated timing, preparation links | Match Day / match-day | NextUp, original schedule data |
| Match schedules, filters, scored match detail and analysis | Match Day → Matches | Matches, MatchPanel |
| Rankings, skills, published eliminations | Match Day → respective section | Rankings, Skills, Eliminations |
| Schedule planning and kiosk | Match Day → Schedule planner / Kiosk mode | Schedule, Kiosk |
| Automatic scouting, roster, partner recommendations | Scout & Teams → Automatic scouting | AutoScouting |
| Coverage, observations, private notes, profiles, opponent evidence | Scout & Teams → Scout notes | Scouting, original scoped stores |
| Team lookup, event metrics, Elo, win rates, matchup and archetypes | Scout & Teams → Team Lab → Event performance | TeamPage |
| Match history | Team Lab → Match history | Original TeamPage match log |
| Season history, percentile shape, awards, team comparison and strategy transfer | Team Lab → Season & comparisons; public team profiles | TeamDossier, PublicTeam |
| Opponent counters and observed weaknesses | Scout & Teams → Opponents & Counters | CounterPage |
| Regional archive ranks, calibration/model metrics | Scout & Teams → Analytics | SeasonRankings, MetaPage |
| Field objects, scoring, drawing, arrows, notes, undo/redo, zoom, rotation, image export | Strategy Studio → Field & Strategy | Field, unchanged scoring imports |
| Field save/load/share | Field → Saved plans | Original team store and scenario encoding |
| Match probabilities and score distributions | Strategy Studio → Match Simulation | MatchSim and original model |
| Monte Carlo comparisons, playbook, cancellation, validation, private saves | Strategy Studio → Monte Carlo | StrategyLab, unchanged worker |
| Partner fit, alliance predictions, selection board, saved alliance scenarios and method | Strategy Studio → Alliance Strategy | Alliance |
| Tournament-wide qualification outcomes and final rank forecasts | Tournaments → Tournament Outlook | TournamentScenarios, unchanged Dominion worker |
| Seed distribution and all-team forecasts | Tournaments → named analytical sections | Existing computed scenario results |
| Forced-outcome What-If, save/load scenarios | Tournaments → What-If Lab | Existing original scenario handlers |
| Target Seed Optimizer, importance and rooting guide | Tournaments → Target Seed Optimizer | Existing bounds and importance worker |
| Availability, notes, draft order, hypothetical eliminations/championship path | Tournaments → Alliance Draft Room / Elimination Outlook | Existing draft and elimination logic |
| Official elimination schedule | Match Day / Tournaments, when published | OfficialEliminations |
| Historical checkpoints and chronological evaluation | Tournaments → Chronological checkpoint evaluation | Existing checkpoint API/worker |
| Confidence, provenance and experimental boundaries | Tournaments → Evidence and confidence | Original evidence and limitation text |
| Partner identification, capabilities, responsibility planning, autonomous conflicts and discussion | Match Day → Briefing | AllianceBriefing |
| Driver instructions, fallback, private agreement revisions and approved exports | Briefing → Driver briefing and agreement sections | Original confirmation/save/export handlers |
| Factual alliance post-match review | Briefing for a completed official match | Original review/save handlers |
| Team events, whole-season search, favorites, history and official event opening | Events & Data → Find competitions | Tournaments and existing discovery/resolve endpoints |
| Season registry and supported-game boundaries | Events & Data → Seasons & game support | Existing /api/seasons metadata and game gates |
| Manual definitions, official Q&A, provenance | Events & Data → Rules & Q&A | Rules and original sources |
| Archive, provider ingestion, Tournament Manager CSV and provenance | Events & Data → Archive & imports (owner) | DataPage and original ingestion handlers |
| Account/session, saved teams, access boundaries | Settings → Workspace & session | Existing AccessForm/SessionSummary |
| Theme, reduced motion, pins, supported reminders | Settings → Preferences | Existing theme/motion/notification handlers; ToolFavorites |
| Browser backup, API token and privacy controls | Settings → Data & privacy | Existing BackupCode, ApiKey, storage controls |
| Chapter team directory, access requests, access-code status, opening authorized teams | Chapter workspace | Chapter, UnlockDialog, existing access endpoints |
| Chapter administrator sign-in and scope | Chapter → Administration | Existing ChapterAdmin in AccessPages |
| Chapters, team authorization/PINs/features, requests, sessions, audit, season | Owner → named administrative sections | Original Owner handlers and gates |
| Owner inspection of a team | Owner → team workspace | OwnerViewTeam |
| Public team search, competition browsing, public rules and sign-in | Public Home / Teams / Competitions / Rules | PublicSite, PublicTeam, AccessPages |
| Recent/frequent tools, pins, verified team lookup, archived and season event discovery | Search (Ctrl/Cmd+K) | Existing endpoints and permission descriptor |

Excluded video/replay/practice/testing/operations deep links show a retirement explanation. No excluded entry is in the tool index, competition navigation or related recommendations. Stored historical records and original backend contracts remain available to retained internal workflows.
