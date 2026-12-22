# Project Apex review

Review branch `feature/project-apex-ui-redesign`, based on `927f05b`. No merge or production deployment is authorized by this brief. Server, shared models, authentication, database, ingestion and hosting configuration have no changes.

## Navigation and preservation matrix

| Area | Destination | Existing implementation retained |
| --- | --- | --- |
| Overview | home | Dashboard history, record, insights, activity, upcoming events, team context, existing NextUp schedule card |
| Match Day | match-day | NextUp, schedule planner, official matches, ranks, skills, eliminations, match detail, kiosk, AllianceBriefing |
| Scout & Teams | intelligence | Team Lab search via TeamPage/PublicTeam, automatic scouting, private notes, profiles, counters, analytics |
| Strategy Studio | simulation | Original Field, MatchSim, StrategyLab workers and private saves, Alliance scenarios |
| Tournament Intelligence | tournaments | Original TournamentScenarios, seed forecasts, What-If, importance, draft, eliminations, checkpoints, evidence |
| Alliance negotiation | Match Day / Briefing | Original responsibilities, capabilities, conflicts, unknowns, driver card, private agreement revisions, approved exports and factual reviews |
| Events & Data | events | Tournament discovery/results, Rules & Q&A, owner-only imports/archive |
| Settings & Access | settings | Existing session, preferences, permissions, browser data and backup controls |
| Administration | owner, chapter, chapter-admin, data | Existing gates and handlers, shared Apex surfaces |

Legacy Match Day Scenarios deep links still render the original scenario engine. Video/practice legacy routes show a retirement explanation. Direct official data and match detail routes remain. Team Lab adds a presentation-level team search using existing endpoints.

## Removed interface inventory

Simulation Replay and Practice tabs and lazy mounts, Match Day Video and Operations tabs and mounts, command palette practice entry, match-detail replay and recording cards, manual video score tagger mount, dashboard robot-test activity, landing robot-testing feature and related example copy. Historical reviewed observations remain evidence where shared alliance coordination already reads them. Their records and server endpoints are preserved. No database record is deleted.

## Design system

`src/styles-apex.css` loads after existing CSS layers. It owns the new shell, component surfaces and responsive overrides. Existing theme keys and light/system preferences remain. Dark base #080B11, panel #111722, raised #172131, border #263244, text #F1F5FB, secondary #A3B0C2, accent #3B82F6, secondary blue #83B4FF. Original alliance colors and semantic warnings remain distinct. System sans typography avoids a new font request. Tabular numerals are global. Spacing tokens use 4/8/12/16/24/32/48. Shared Card, Stat, Table, Field, Note, Empty, button and drawer treatments apply across retained views, including administration.

## Motion system

Native transitions only. No dependency added. Micro feedback 120ms, menus 180ms, panel movement 260ms, chart reveal 400ms. Transform and opacity preferred. Navigation indicator uses existing measured position. Native View Transitions crossfade only the content canvas and keep the shell stable, with immediate fallback in browsers without support. Line charts reveal their exact existing path, probability bars transition to actual widths. Keyboard command search focuses its input and traps focus. Reduced motion disables transitions/animations globally through both the system media query and saved preference. No invented simulation progress or statistical values.

## Research log

Public page text inspected through web access for Refero Styles, Mobbin, Cosmos, Framer, Linear and Raycast. Principles used include restrained hierarchy, purpose-based workspace grouping, compact labels, searchable tools and preserving context. Awwwards was inaccessible. No signed-in reference application or private design library was inspected. These are page-level references, not frame-by-frame visual audits.

## Verification

Baseline build and 32 Dominion/scouting tests passed before implementation. The pre-Apex production bundle was captured under qa/apex/before. After implementation the production build passed, 77 unit tests passed, 18 Dominion HTTP checks passed and 48 security checks passed. The 13 Dominion browser flows passed using the real bundle/API/worker against synthetic fixture data. 63 responsive checks covered nine routes at 360/390/430/768/1024/1440/1920 pixels without page overflow or browser errors. The existing Strategy Lab browser suite passed lookup, optimizer/cancellation/save, populated mobile results, season gates/reset, dossier, awards, comparison, transfer and retired route assertions. Its excluded replay UI assertions were replaced by retirement checks while server replay tests remain. Retired routes, command search, focus dismissal and reduced-motion behavior were checked. qa/apex/responsive-results.json records results.

Before/after screenshots cover Overview desktop/mobile, Match Day desktop/mobile, Scouting, Team Lab, Match Simulation, Tournament Intelligence, Alliance Negotiation and Settings. Additional after captures cover Owner, Chapter, Data and Rules. Fixture data is synthetic. Upstream-dependent history screens show genuine missing-token/error states instead of fabricated metrics.

## Limits and remaining review

This branch is a review implementation. Shared styling reaches all retained surfaces, but individual legacy screen compositions are not all rebuilt. Full match-card shared-element expansion, smooth chart-axis morphing, remote event discovery from the palette, frequency tracking and pin management outside the palette remain incomplete. Existing statistical engines are untouched. No physical-device, screen-reader or measured 60 FPS certification is claimed. The zoom screenshot approximates enlarged text/compact viewport, not an actual browser 200% zoom verification. Existing fixture history has no upstream token, so a real populated dashboard needs authorized review with real data. Existing npm audit reports 3 dependency vulnerabilities (2 moderate, 1 critical), inherited from the locked dependency tree. No production security audit or dependency upgrade was performed.

## Review, deployment and rollback

Run npm ci, npm run build, node --test scripts/dominion-test.js scripts/scouting-isolation-test.js, npm run test:security and npm run test:dominion. Set BROWSER_EXECUTABLE to installed Chrome if needed, then run npm run test:dominion:browser. For responsive review start scripts/dominion-fixture-server.js on PORT 4695, then node scripts/apex-responsive.mjs. node scripts/apex-review.mjs after manages its own isolated server.

Review the feature matrix, changed source and screenshots before approving a merge. Keep the existing release pipeline and hosting configuration. After explicit merge/deploy approval, use existing CI and verify the matching backend release and public frontend bundle. Roll back presentation changes with a reviewed git revert through the same pipeline. Do not restore or delete database snapshots to roll back UI.

Changed source files include App.jsx, main.jsx, styles-apex.css, WorkspaceHeader, CommandPalette, shared ui/charts, Home/Dashboard, Intelligence, MatchDay/Matches/Overview, Simulation, TournamentScenarios, AllianceBriefing and Landing. Review scripts and the updated Strategy Lab browser test are included. Changed files can be enumerated using git diff --name-only origin/main. QA artifacts use only synthetic records.
