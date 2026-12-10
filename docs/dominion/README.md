# Project Dominion implementation and release record

## Scope and audit

Base: `563983a8158606445420bf321bda13dd4a96e269` (GitHub main). Local feature branch: `feature/project-dominion`.

This is a functional, explicitly experimental subset of Project Dominion, not a claim that all 53 specification sections are complete. The app is JavaScript/React/Vite with a Node HTTP API, SQLite canonical archive and private workspace records, and backend-only Supabase recovery snapshots. Firebase Hosting serves the SPA and Render serves the API. There is no separate primary navigation application, paid AI dependency, replacement Site, new authentication mechanism, or access-code change.

Reused components: `server/engine/ratings.js` (regularized OPR contribution estimates), `src/strategy/random.js` (seeded streams), RobotEvents' centralized `EventsProvider` (credential-partitioned caching/deduplication, throttling, retry/backoff/circuit breaker and validation), the Season Registry/versioned game-definition boundary, `ws_records`, existing feature grants, team-session ownership checks, durable recovery, Team Lab, Strategy Lab and Match Replay entry points.

Baseline: production build passed; 65 existing unit tests passed. The repository has no lint/type-check scripts or TypeScript app. Vite checks JSX/module compilation; Node checks/tests cover server/shared imports. No lint or type-check pass is claimed.

## Architecture and files

- `shared/dominion/rules.js`: reviewed, versioned tournament rules and explicit capability detection; universal code does not select a previous game's rules.
- `standings.js`: ranking averages, scoring/high-score tiebreakers, surrogate exclusion, disqualified-team zero ranking points, official-aggregate reconciliation, upstream average/total unit detection, and electronic-draw handling.
- `planning.js`: reproducible balanced hypothetical schedules from explicit user priors, and conservative ranking-point dominance proofs.
- `engine.js`: one shared tournament state per trial, seeded latent team contribution uncertainty, independent match variation, fixed official results, forced outcomes/scores, distributions, target statistics and common-random-number sensitivities.
- `draft.js`: sequential captain selection, distinct participants, declined-invitation eligibility, preference noise, legal locked picks, 16-slot byes, elimination series/tie limits and aggregate advancement paths. This is a hypothetical draft until official alliance seeds exist.
- `alliance.js`: provenance-bearing robot capabilities, feasible responsibility enumeration, locks, explicit agreements, timed autonomous/start/resource conflict detection, questions, deterministic briefings, feasible recorded backups and field-selected export projection.
- `validation.js`: strictly chronological probability scoring (Brier/log loss/baseline comparison/calibration bins), seed MAE/interval coverage and checkpoint timestamp validation.
- `server/dominion.js`: canonical division-scoped snapshots; ratings use scored qualifications only; readiness gates preserve unsupported official browsing. Input corrections change the state hash; sync timestamps alone do not.
- `server/dominion-workspace.js`: server-generated briefings, validated immutable records, private checkpoints, scenario constraints, audited exports and factual post-match review.
- `src/views/TournamentScenarios.jsx`, `AllianceBriefing.jsx`: lazy-loaded existing Match Day/Events contextual views. Existing Strategy Lab, selected-match and Alliance Strategy preparation shortcuts enter the same flow.
- `src/dominion/worker.js`: isolated computation; progress, termination-based cancellation, timeout and bounded session-memory result cache.
- `src/dominion/offline.js`: AES-GCM encrypted device-session records. Team/event scope is authenticated additional data; a different token cannot decrypt. Sign-out or session replacement removes these records.
- Provider changes retain raw surrogate/DQ metadata and canonical season identity. Required upstream match/ranking errors propagate, so a failed refresh cannot replace a good archive with empty required data.
- `src/api.js` retains last-good same-path data on network failure, and clears Dominion offline ciphertext at session changes. Private analysis components remount on workspace/session changes.

## User flows

Events → open existing tournament → Match Day → Scenarios. Match Day next-up card → Tournament outlook. The selected workspace team, event and unique division are inherited. Choose a division only for an ambiguous multi-division event.

The default Standard run uses 10,000 trials. Quick is 1,000 and Deep is 50,000, subject to worker budgets. Set a target, inspect seed distributions and the complete team forecast, force remaining outcomes or scores, compare baseline/scenario estimates, save named constraints, and run influence comparisons for up to 24 selected matches. A positive/negative impact is measured in percentage points, with a conservative Monte Carlo uncertainty bound. The neutral rooting guide is informational.

Hypothetical event planning supports 4–256 explicitly entered teams in groups of four and 1–20 rounds. Each robot receives equal appearances; seeded pairing choices prefer fewer repeated partners. Every strength, uncertainty and variation input must be supplied by the user. Generated schedules are always labeled hypothetical and saved in a separate private collection. This supports pre-tournament schedule uncertainty analysis without manufacturing historical robot statistics.

A hypothetical elimination format must be explicitly selected. Captain/partner/finalist/championship estimates and the representative bracket are conditional on that format, preference policy, reported availability and assumed acceptance. A representative bracket is one trial, not an official or most-likely bracket. Official elimination schedules replace the hypothetical display with published rounds, compositions, series identifiers, schedules and match results. Seeds, selection order, byes, series winners and champions are not inferred; draft/championship forecasts remain gated pending verified bracket constraints.

Save an official checkpoint to privately capture the actual reconciled state and the ratings available at that moment. Historical mode reuses only that captured snapshot. Later results/corrections/scouting do not enter the replay. It cannot reconstruct predictions for a time before the first saved checkpoint. Checkpoints deduplicate identical event states, are capped at 20 active checkpoints per workspace/event and 512 KB each; recoverable deleted records follow existing workspace retention, and require explicit deletion when the quota is reached.

Match Day → Briefing automatically selects the next published match, or honors the selected match key. An arbitrary opponent match cannot become the workspace team's briefing. The view separates public roster/skills/statistical estimates, existing private scouting/replay evidence, newly confirmed capabilities and unknowns. Actions and timed autonomous occupancy require recorded provenance. Role agreements/locks are bound to the capability revision and observation timestamp; changed evidence requires reconfirmation. Phone layouts default to the compact driver view; the engineering workspace stays one tap away. Default driver output excludes private notes. Save a private immutable revision, explicitly select approved export fields, then export a local coordination file. Nothing is sent and no public workspace link is created.

After an official completed result, save a factual observation against a private briefing. Final scores do not establish whether a team cooperated or what its robot did.

## Rules evidence

Reviewed 2026-12-10 against:

- https://manuals.vex.com/v5/override/v2.2/event/
- https://manuals.vex.com/v5/override/v2.2/definitions/
- https://manuals.vex.com/v5/override/v2.2/prefix/

The reviewed adapter handles average WP/AP/SP, two descending match-score tiebreakers, random draw, surrogate exclusion, individual qualification DQ ranking effects, sequential two-team selection, the published sixteen-slot bracket and the applicable single-division finals/tie procedures. Tactical scoring stays in the pre-existing Strategy Lab, which explicitly remains an experimental 2.1 adapter pending its separate current-version validation.

The adapter has a reviewed date window. Unknown seasons, historical rule versions, leagues with participation thresholds, and unsupported event formats do not inherit these rules. A future registry definition may explicitly register a reviewed instance of the supported declarative ranking adapter; unsupported ordering/format mechanisms require another adapter. Official schedules, standings and basic coordination remain readable while forecasts are gated.

## Statistical model

Only the existing OPR-derived contribution model is consumed; correlated Elo/OPR/win-rate signals are not multiplied as independent evidence. Each tournament trial draws a latent statistical contribution per team, shared across its matches. Each match draws independent alliance score variation around the sum of those contributions. These contributions are statistical estimates, not identified robot scoring capabilities.

Variation uses the larger of event residual margin scale/2, observed contribution spread, and a one-point floor. Strength uncertainty is that scale divided by the square root of observations plus 2.5. These are explicit experimental modeling choices, not calibrated posterior guarantees. Teams with no individual scores use event population priors. There must be completed event scores; the app does not invent pre-tournament historical priors.

Future autonomous bonus outcomes use an explicit uniform categorical prior; AWP uses pooled official ranking evidence with beta-style shrinkage of the event marginal rate. No routine, mechanism or individual autonomous success is inferred. Team-strength, consistency and unavailable-robot assumptions are labeled hypothetical. Forced results retain one consistent outcome for all participants.

The ranking base comes from official aggregates and fixed scored matches, not re-simulated history. The engine refuses inconsistent record counts, missing participation metadata, missing official coverage, ambiguous units, unsupported rules, truncated schedules and corrections that have not reconciled. Zero/all-success Monte Carlo counts are not impossibility/guarantee proofs. MC standard errors measure sampling noise only. Conservative ranking-point bounds prove a target guaranteed or ruled out only when strict ranking-point dominance suffices. Ties are treated against the target and shared-match feasibility can only tighten the outer bounds. The unresolved region is not a claim that all enclosed seeds are feasible. No unsupported minimum-win guarantee is made.

## Completion matrix

| Specification area | Status and material boundary |
| --- | --- |
| Current-event qualification simulation; fixed official matches; coherent shared event state | Implemented for reconciled supported single divisions |
| Season rules, ranking/AP/WP/SP, surrogate/DQ and score tiebreakers | Reviewed Override tournament adapter; unknown rules/league structures gated |
| Official data provider, pagination/cache/rate limits/retry/dedup | Existing provider reused; participation metadata preserved; live credentialed upstream verification still required |
| Current / What-If modes | Implemented |
| Historical replay | Implemented from privately saved server checkpoints; unavailable before capture |
| Hypothetical event / pre-tournament schedule uncertainty analysis | Implemented with explicit user priors, seeded balanced rounds, separate private saves and permanent hypothetical labeling |
| Automatic measured pre-tournament historical priors | Incomplete; no reviewed chronological historical prior cohort supplied; no invented capabilities |
| Seed distributions, expected/median/modal seed, record/points, intervals, meaningful thresholds | Implemented; target paths approximate |
| Proven seed bounds/minimum performance constraints | Conservative ranking-point outer bounds implemented and checked against exhaustive small fixtures; no unsupported exact minimum-win or feasibility claim |
| Match importance/rooting guide | Real controlled simulations, at most 24 selected matches and 1,000 draws per forced outcome |
| Draft forecasts, multiple preference policies and availability notes | Hypothetical supported; assumed acceptance and no known private preferences |
| Actual live draft / verified official alliance-seed import | Published match compositions, round/series identities, schedules and results imported; actual draft seeds/acceptance and complete bracket constraints remain unavailable, so official championship forecasts stay gated |
| Elimination brackets / series / path summaries / championship estimates | Implemented hypothetically for supported format; no automatic official bracket replacement claim |
| Partner identity/public metrics/private evidence/unknown separation | Implemented |
| Feasible role combinations/locks/agreements | Implemented for explicitly confirmed actions; no unsupported quantitative compatibility score |
| Autonomous start/time-zone/resource conflicts | Implemented from reported timed occupancy; no geometric path reconstruction or inferred route |
| Questions, opener, recorded backup contingencies, compact driver card | Implemented deterministic templates; unsupported contingencies remain questions |
| Strategy Lab / Team Lab / Scout Board / Replay contextual entry points | Implemented; existing tactical optimizer remains primary |
| Automatic measured tactical-to-tournament distribution feedback | Incomplete; existing tactical optimizer is uncalibrated, so a plan never gets an invented probability boost |
| Private revision save / approved sharing / post-match review | Implemented; sharing is an audited local field-selected export, not a public/revocable hosted link |
| Offline access | Encrypted saved records in an already-open authorized session; a cold-start offline SPA is not provided by existing PWA architecture |
| Automatic official-state updates and worker invalidation | Minute polling with existing refresh permission; state-hash invalidation; historical mode remains frozen |
| Smart push notifications | Incomplete; existing subscription storage lacks a working server delivery service; no notification is claimed sent |
| Historical backtesting / calibration / measured superiority | Private checkpoint-pair worker replay, held-out Brier/log loss/baselines/bins, seed MAE/target Brier/interval coverage implemented; no verified real pre-outcome cohort supplied, so real calibration and superiority remain unavailable |

## Security and persistence

No SQL migration is required. New collections reuse `ws_records`, its existing ownership indexes and backend-only recovery snapshot. The Supabase snapshot schema already enables RLS and revokes browser roles; no browser access or service credential was added. Production RLS and hosted credentials were not inspected or changed.

Every new API path checks the existing session and its feature permission. Chapter sessions cannot read strategies. Requested team/guessed record ID/export/delete operations remain scoped in SQL to the authenticated team. `workspace/all` strips the new collections when the relevant grant is disabled. New records are immutable revisions, apart from existing recoverable soft deletion. Existing accounts, owner MFA and access codes remain unchanged. Only allowed coordination fields are projected for an explicit export and the audit entry records IDs/field names, not strategy text. There is no public sharing endpoint.

Ordinary defensive synthetic HTTP tests cover public/chapter/disabled grants, modified workspace IDs, cross-team reads/exports/deletes, season isolation, impossible actions, immutable revisions, deleting/revoking export access, private-note exclusion and public statistics. No exploit development or production permission probing was performed.

## Workload measurements

Cloud Node 24.22.3, synthetic workloads, no upstream requests during Monte Carlo:

| Teams / scheduled matches | Trials | Elapsed | Aggregate result |
| --- | ---: | ---: | ---: |
| 8 / 16 | 1,000 | 140 ms | 9.3 KB |
| 64 / 128 | 1,000 | 891 ms | 209.5 KB |
| 64 / 128 | 10,000 | 7,586 ms | 220.8 KB |
| 64 / 128 | 50,000 | 41,008 ms | 229.4 KB |

Retained heap deltas after GC ranged from approximately -1.3 MiB to +408 KiB; these are retained allocations, not peak memory. Browser computation is isolated in a worker with a 120-second calculation timeout (180 seconds for a batch of sensitivities). Each comparison can require baseline plus modified trials. This is not a throughput or free-hosting guarantee. Results are aggregates; individual trials are not persisted. The private run cache retains at most four configurations. Explicit checkpoint quotas bound active snapshot count and per-record size; recoverable deleted records follow the existing retention policy.

## Release and rollback

Use existing GitHub PR review/CI. `Dominion critical checks` builds, runs the existing unit/security suites plus Dominion mathematical/HTTP tests, installs Chromium and exercises both real owner-facing flows against an isolated synthetic server. Existing Firebase PR previews remain in place. Merge only after relevant checks pass. The existing main deployment path waits for a matching Render health revision before releasing Firebase; do not bypass that gate.

Verify `/api/health.release` equals the merged Git SHA, verify Firebase's built asset revision, then smoke-test both authorized flows and existing public statistics. No production account/workspace data may be placed in public artifacts. A protected sign-in/MFA/credential wall or deployment permission failure is a release blocker, not permission to change credentials/settings.

Rollback with a normal reviewed revert of the Dominion commits and the same existing deployment path. Do not force-push. Because no destructive or schema migration was introduced, existing private records remain preserved; a rollback simply stops rendering the new collections. Do not restore an old database snapshot over newer team records merely to roll back application code.

## Local verification record

- `npm ci`: completed with the locked dependency versions.
- `npm run build`: passed. Main application chunk approximately 479.7 KB; Dominion views and workers are separate chunks.
- `node --test scripts/strategy-test.js scripts/infinity-test.js scripts/scouting-isolation-test.js scripts/rules-intelligence-test.js scripts/replay-test.js scripts/recordings-test.js scripts/replay-evidence-test.js scripts/dominion-test.js`: 89 passed, 0 failed.
- `node scripts/dominion-http-test.js`: 16 integration/security checks passed against an isolated synthetic database.
- `npm run test:security`: 48/48 existing access/owner/MFA/workspace checks passed against throwaway data.
- `node scripts/event-workspace-test.js`: existing event intelligence, schedule, public authorization, rankings/skills checks passed.
- `npm run test:dominion:browser`: 11 real production-bundle/API/worker flows passed, including historical checkpoint round-trip, upstream outage recovery, private saves, export filtering, phone layout, post-match review, workspace switch and completed sign-out cache clearing. No page errors or unexpected API 5xx responses.
- `npm run test:strategy:browser`: existing lookup, strategy worker/cancel/save/mobile, season gates/reset/isolation, Team Lab/Trophy Shelf/comparison and future-season replay flows passed with synthetic API fixtures.
- `npm run test:tools`: all existing real-API tool workflows passed (field editor, image/export/save, match simulator, strategy save, practice, replay, team tasks, alliance estimate, scouting, reduced motion and event intelligence).
- Browser tests used Debian Chromium headless shell 156.0.8078.129 extracted under ignored `qa/`, with `BROWSER_EXECUTABLE` set. The original cloud launcher was broken; the Playwright CDN download returned 403. No system/host configuration changed.
- `npm run lint` and `npm run typecheck`: attempted; both report “Missing script”. No pass is claimed.
- `git diff --check`: passed.

All API fixtures are explicitly synthetic and isolated from production storage. The live external VEX data integration, hosted RLS and authorized production flows still need deployment-environment verification. Historical Brier/log-loss/seed/calibration numbers are not reported because no real pre-outcome historical prediction cohort was available. The numerical examples in unit tests validate implementation arithmetic only.

Live read-only compatibility check: the existing Render API returned HTTP 200, `ok=true`, and release `563983a8158606445420bf321bda13dd4a96e269`. Its public registry reported the full official title `VEX V5 Robotics Competition 2026-2027: Override`; this observed naming format has an explicit adapter regression test. Existing event archives lack newly preserved format/participation metadata and will need an ordinary official resynchronization before current-event forecasting can reconcile. Private briefing saves also accept an exact canonical season-registry name match, so legacy archives do not require a fabricated season identifier.


## Official evidence follow-up (2026-12-10)

Follow-up base: main `e05a42a9bdee33ab13f582be19c8fee21230681d` (PR #3), branch `feature/dominion-official-evidence`. Read-only health checks confirmed this exact production revision before changes; no redundant redeployment of PR #3 was requested.

- `shared/dominion/official.js` imports the canonical provider's published elimination facts. It preserves API round chronology (6,3,4,5), series `instance`, match number, scheduled time, field, both compositions and completed scores. Unknown rounds remain visibly unverified. Duplicate/missing identities and incomplete lineups produce explicit warnings. Qualification seed, alliance color or match number never becomes an invented draft seed. The existing Match Day Scenarios view can open the precise published matchup in Strategy Lab or the workspace team's briefing. Published official schedules suppress stale hypothetical bracket/probability displays.
- An explicit upstream `scored:false` now clears placeholder scores before archive import; zero–zero can still be a completed tie when `scored:true`. Missing scores do not become completed matches. Older payloads without a boolean scored flag retain a numeric-both-sides fallback. Contradictory nonzero scores with an explicit false flag reject the refresh and preserve the existing good archive. Historical API inconsistencies cannot be silently repaired: a provider that reports false for a played match must be reconciled upstream or through a reviewed adapter.
- `shared/dominion/backtest.js` and `CheckpointEvaluation.jsx` evaluate two preserved private server captures through an isolated cancellable worker. The earlier snapshot alone supplies profiles, standings and schedule. Later profiles never enter predictions. Only previously unplayed matches with unchanged participants/eligibility and later completed results are scored; missing or changed matches are excluded. Final seed/target/90% interval metrics require a complete unchanged schedule and full official order. Reversed times, missing/future sync timestamps and cross-event/season/division/team/rules inputs are rejected. Budgets are capped at 10,000; the UI uses 1,000 reproducible trials. No extra server compute service or database collection is introduced.
- Evaluation is **retrospective replay with the current model**, not a claim these exact probabilities were generated at the earlier time. A later capture proves local observation, not official publication time. Binary match metrics mean red win versus blue win or tie; target metrics treat each team's seed outcome, which is correlated within an event. The match baseline is constant 50%; target baseline is current official seed membership. The scorer exposes paired model Brier on the same baseline cohort. Several independent chronological events and a locked model-development cutoff remain necessary before any calibration/superiority claim.
- No real preserved pre-outcome checkpoint cohort was available. Synthetic fixtures test arithmetic, leakage prevention and complete browser integration; their metrics are never reported as competition accuracy. No real alliance seed/acceptance payload is available from the currently integrated match endpoint. Imported compositions are partial published evidence, not a complete official selection/bracket reconstruction.
- No SQL/Supabase migration, auth/credential/hosting change, production workspace write, paid service or new primary navigation was needed. Existing server authorization and private record scoping apply to checkpoint reads; nothing is shared automatically.

Manual read-only production smoke command: `npm run test:dominion:production -- <exact-merged-sha> --compare-build` (set `BROWSER_EXECUTABLE` only if the normal Playwright browser is unavailable). It checks exact Render revision, public event regressions, private route denial, production JS bytes against the tested build, and both real Firebase entry-point sign-in gates. It explicitly reports that authenticated production positive flows are unverified when no authorized signed-in session is supplied. Do not bypass sign-in, MFA or approvals. Use `npm run test:dominion:browser` for isolated authenticated flows.

Follow-up validation: production build passed; 94 combined unit tests passed (29 Dominion), 18 Dominion HTTP security/integration checks passed, 13 Dominion real app/API/worker browser flows passed, existing security checks 48/48 passed, and existing event workspace checks passed. Test data remains isolated and explicitly synthetic. Additional release evidence is recorded in the private handoff report.


The cloud terminal's separate headless Chromium could fetch neither production page (`net::ERR_EMPTY_RESPONSE`), although Node HTTP checks succeeded. The attached cloud browser visibly verified the production Scenarios and Briefing sign-in gates without entering authentication. The smoke script supports `--http-only` to explicitly skip browser checks in such a restricted terminal environment; that option never counts browser or authenticated-flow verification as passed.


Follow-up synthetic benchmark on this cloud computer: 64 teams/128 matches took 806 ms (1,000 trials), 7,588 ms (10,000) and 42,361 ms (50,000), with aggregate JSON 209,518–229,370 bytes and zero API calls during simulation. Garbage-collected heap deltas ranged from -1,292 to 404 KiB and are noisy, not peak-memory bounds. Main UI bundle remains 479.76 KB; the expanded lazy Tournament Scenarios chunk is approximately 44.9 KB. These figures describe this machine and synthetic workload only.
