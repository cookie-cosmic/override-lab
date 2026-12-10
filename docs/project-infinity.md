# Project Infinity — rolling implementation record

This is an incremental implementation, not a completed platform or production release. Branch: `feature/project-infinity`, based on the unmerged Strategy Lab branch. Preserve that dependency when reviewing or deploying.

## Repository audit and plan

The inspected application is React/JavaScript + Vite on Firebase Hosting, with a Node HTTP API on Render and SQLite recovered through the existing private Supabase snapshot service. It does not have direct browser-accessible per-team Supabase tables. Existing owner/chapter/team sessions are custom server-resolved sessions. Keep those boundaries and the current infrastructure.

The first confirmed defects were a team-only reader of season-keyed history, implicit use of registration metadata as access expiry, numeric-only team numbers interpreted as upstream IDs, and legacy globally stored scouting annotations entering public analysis. Source/configuration changes and regression coverage address those paths. Existing explicit expiry/revocation mechanisms and access codes remain intact.

Implementation order:

1. Centralize the existing provider, persist discovered seasons, isolate histories and contexts, introduce durable discovery jobs and owner health diagnostics.
2. Add evidence-labeled dossiers, Performance Shape, archived award shelves, trends, comparisons and archive ratings within existing navigation.
3. Extend reviewed game definitions and official-rules provenance/review before enabling any new game-specific tools.
4. Build recording discovery and timestamp provenance without inventing recordings or downloading restricted media.
5. Add the shared replay format, observed/manual/telemetry inputs and renderer; keep unknown states explicit.
6. Connect reviewed evidence and representative simulation playback; retain the Strategy Lab research limitations.
7. Complete lifecycle scheduling, offline behavior, operational verification and production review.

## Completion matrix

| Area | Current implementation | Remaining work |
| --- | --- | --- |
| Season registry | Stable program/upstream identities, validated idempotent metadata upserts, correction audit, historical lookup, announced/started distinction | Full lifecycle evidence, registrations and canonical team-season entities |
| Provider | Existing API client uses shared authenticated partitions, pagination, two-request concurrency, bounded queue/cache, timeout, deduplication, Retry-After/backoff, circuit breaker | Live verification with credentials, durable health history, expanded endpoint-specific canonical schemas |
| Season context | Public/private season picker, preferences, contextual links, season-isolated team history and caches, selected-season events/find/import | Audit all legacy routes, private collection migration and offline caches |
| Authorization | Explicit expiry policy retained; registration metadata no longer implicitly revokes sessions | Review previously stored chapter expiries; no automatic rewrite of existing chapter records |
| Durable jobs | Idempotency keys, durable claim checkpoints, atomic renewable leases, crash-recovery attempt limits, credential-aware pause/resume and owner diagnostics; authenticated scheduler endpoint | Remaining job kinds, retention, distributed-worker fencing, wall-clock budgets and live scheduler activation |
| Team dossiers | Archived identity, skills, cohort percentiles, missing-data gaps, raw definitions, selected-season trends | Complete official identity/registration, global skills and qualifications synchronization |
| Trophy Shelf | Data-driven award names/filters, archived lifetime/season views, deduplication, provenance labels, verified-only highlights | Complete upstream career award import, stronger award identity/division handling |
| Comparison | Two to six dossiers, overlaid cohort percentiles and raw tables; four-team simulation transfer | Head-to-head/partner histories, revision comparisons and complete cohorts |
| Ratings | Reuses chronological Elo with independent season priors, source-content cache invalidation, archive standings, grade/region filters and paginated UI | TrueSkill-equivalent uncertainty, DPR/CCWM/CCVM definitions, robust corrections/DQ/surrogate semantics and global coverage |
| Region intelligence | Archive population, median/upper-quartile Elo withheld below five teams | Connectivity-adjusted strength and reliable interregional uncertainty |
| Backtesting | Chronological pre-match binary replay metrics against 50% baseline on available archive | Broader chronological holdout evaluation, calibration and correction-publication timestamps |
| Game definitions | Small declarative validator/scorer, conservation and novel-mechanic rejection, different-layout synthetic fixture | Unified production adapters, authoritative scoring examples and all existing scoring consumers |
| Official rules intelligence | Official-host URL/redirect restrictions, bounded fetches, hashes, version/date extraction, preserved source versions, owner metadata review and a durable discovery job | Direct index fetch returned 403; no bypass. Complete scoring extraction and activation validation remain pending |
| Feature degradation | Unsupported selected games withhold Override field/tactical tools; generic statistics remain separate | Centralize every legacy season-dependent feature |
| Privacy | Workspace-scoped scouting store, request-local analysis scope and cache keys, public exclusion, owner-only legacy review | Complete platform-wide privacy audit, offline private-data policy |
| Recordings | Stream Finder automatically indexes archived upstream match links and submitted event streams; deduplicated source candidates, explicit match associations, timestamp provenance, correction-sensitive hashes and unavailable states | Discovery from event webpages/authorized channel APIs, remote availability checks and reviewed match-start certification |
| Replay | Shared validated format; private JSON import/export, manual annotation, observed/telemetry/simulated playback, local video, timeline/speed/robot/trail/density controls, season isolation and immutable corrections | Game-specific field assets, scoring-event semantics and representative optimizer traces |
| Reviewed learning | Measured intervals/binary outcomes, build revisions, observation dates, saved team review, explicit promotion, idempotency, correction supersession and source-deletion retraction; supported Override adapter only | Automated observation extraction, empirical calibration and broader game adapters |
| Capture/CV | Local video review without upload | Capture, tracking, calibration, CV processing and retention jobs remain incomplete |
| Practice/watchlists | Existing tools preserved | New season-aware universal workflows remain incomplete |

## Architecture and files

- `server/providers/events.js`: reusable authenticated request transport. Credentials never enter health payloads.
- `server/season-registry.js`, `server/season.js`: persistent metadata and explicit season resolution. A calendar fallback is unverified and has no upstream ID.
- `server/sync-jobs.js`, `server/system.js`: durable discovery lifecycle and owner/scheduler boundaries.
- `src/season/context.js`, `src/components/SeasonPicker.jsx`, `src/api.js`, `src/router.js`, `src/App.jsx`: shared selected-season context and navigation.
- `server/history.js`, `src/team/history-cache.js`, `src/team/data.js`: exact season scoping and last-known-good history behavior.
- `shared/game-definition.js`: declarative fixture-compatible rules core; no arbitrary source execution or automatic production activation.
- `server/rules-intelligence.js`: source discovery and metadata review, explicitly separate from scoring approval. Access denials pause scheduled source requests pending review.
- `server/team-dossier.js`, `src/components/TeamDossier.jsx`, public/event Team Lab integration: public evidence only. Normalized comparisons require known matching grade and at least five cohort values.
- `server/season-ratings.js`, `src/views/SeasonRankings.jsx`, existing Intelligence Analytics: archive-only Elo and regional summaries. Missing uncertainty is null, never a fabricated interval.
- `server/request-context.js`, `server/analytics.js`, `server/db.js`, `server/routes.js`, `server/routes-access.js`: scoped private scouting and public/private analysis separation.
- `src/views/Owner.jsx`: owner diagnostics and explicit review of unowned legacy scouting.
- `shared/replay.js`, `src/components/ReplayPlayer.jsx`, `src/views/ReplayLab.jsx`: portable replay validation and generic playback in Simulation/Match Replay; linked from match details. Unknown games do not inherit Override geometry or timing.
- `src/access/workspace.js`: stale private responses are discarded on context changes; replay lists explicitly select the automatically discovered season.
- `shared/recordings.js`, `server/recordings.js`, `src/components/RecordingFinder.jsx`: archive-driven recording discovery shared by Match Day video review, match details and Match Replay. Public responses exclude private records and submission notes. Indexes cap at 10,000 matches/2,000 submitted videos per event and disclose truncation.
- Stream alignment now skips mismatched/unknown fields and ambiguous video windows, respects known durations, preserves manual associations, and labels schedule-derived timestamps as estimates. Legacy heuristic percentages are no longer shown as calibrated confidence. Source links are restricted to supported YouTube origins. Old stream bookmarks route to Match Day video review.
- Remembered event context now carries a season identity, including deep-link season changes; a different season cannot silently inherit it. Field and Match Simulation load on demand.
- `.github/workflows/infinity-season-sync.yml`: six-hour external scheduler, disabled unless explicitly configured.
- Tests: `scripts/infinity-test.js`, `scouting-isolation-test.js`, and extended browser, HTTP access and event regression suites.

## Persistence and additive migrations

Startup creates `season_registry`, `season_registry_audit`, `sync_jobs`, `rules_sources` and `workspace_scouting`, following the repository's existing SQLite migration pattern. Existing tables and rows are not reset. Private simulation/observation/replay records accept season context in the existing `ws_records` store. Replay corrections append a new record with an owning-workspace-only parent reference, retaining season/event/match context. Legacy unscoped records are not assumed to belong to a future season.

The same backend-only SQLite snapshot goes to the existing Supabase project. No new Supabase project, browser role grant or remote SQL migration was made. Supabase guidance informed retaining existing RLS/service-role separation; the new tables remain inside the protected snapshot rather than exposing a new Data API surface.

Unowned legacy scouting stays intact in its original table. It is excluded from public/team analytics and available to the owner under System Health for manual ownership review. It is not copied between teams.

## Verification

Reviewed replay evidence adds `server/replay-evidence.js` and two additive SQLite tables: `replay_evidence_batches` tracks the current promoted revision of a replay lineage; `replay_evidence_links` retains observation provenance and active/superseded state. Raw replay and strategy records remain in `ws_records`. Corrections replace the active evidence set without counting old measurements twice. Deleting a source retracts its evidence; restoring it requires a new reviewed correction. Promotion requires both Stream Analysis and Simulation permissions, a server-recorded team review, an owning-workspace source and a supported season adapter. Simulations and video-only references cannot train real capability estimates. Duration observations must match the marked interval; probability observations record individual binary outcomes. This changes private prior inputs, not official scores or public ratings, and does not establish predictive accuracy.

Automatic season selection now supplies the discovered upstream ID to scoped APIs and browser history caches. The picker retains its Automatic label, while workspace requests resolve the actual season. Main content remounts when the effective season changes.

Baseline: build and existing 41 HTTP security checks passed before implementation. There are no existing lint or type-check commands; build success is not described as those checks passing.

Current executed checks:

- Production Vite build: passed.
- Infinity foundation/analytics tests: 23 passed, including future-season discovery, preservation, corrections, lease renewal/recovery/crash limits, pre-work checkpoint failures, credential pause/resume, outages, cache isolation, different-game scoring, expiry policy, awards, dossiers, Elo, replay season isolation and correction-sensitive recording indexes.
- Rules intelligence tests: 5 passed, including distinct release/effective dates, allowed-host redirects, bounded/hash-checked sources, version retention, metadata-only review and access-denial handling.
- Existing Strategy Lab unit/data tests: 17 passed. Synthetic Quick optimization including sensitivity measured approximately 4.7 seconds per run on this machine.
- HTTP access/security suite: 48 passed, including scoped scouting, public exclusion, forged-workspace attempts, owning-team private analysis, replay feature/ownership gates, immutable corrections, rejection of client scoring certification, public recording-index privacy and real HTTP alignment ambiguity handling.
- Replay contract tests: 5 passed, including source provenance, unknown intervals, bounded interpolation, malformed/oversized input, allowed video origins and dense trajectory lookup.
- Reviewed evidence tests: 5 passed, including private capability updates, idempotency, supersession, duplicate/branch rejection, deletion retraction, source/adapter gates and measurement validation. Browser checks cover adding a measured interval, reviewing/saving it, and explicitly promoting the saved version; API responses are synthetic in that browser check.
- Recording contract tests: 7 passed, covering URL/timestamp validation, deduplication, missing recordings, cross-event and cross-field exclusion, schedule provenance and ambiguous/multi-day alignment.
- Focused scouting regression: 3 passed; the original unauthenticated disclosure was reproduced before the fix, and legacy data remains preserved.
- Real bundled browser/worker flow with synthetic APIs: passed for input behavior, optimization, cancellation, saves, mobile, future-game gating, context reset, radar, awards, comparisons, transfer, Stream Finder/legacy stream routing and future-season replay import/annotation/scrubbing/private save/reset. Native Field labels now reference their controls for accessible interaction.
- Existing event regressions passed, including all 14 rankings and skills fixture rows.
- Existing snapshot and HTTP recovery tests passed earlier in this execution. No live database disruption tests were performed.

Tests are synthetic where identified. This is not empirical prediction validation. Dossier and region cohorts are incomplete archive populations. Elo replay metrics are dataset-dependent; no superiority claim is made. Binary replay excludes ties from binary scoring while Elo updates support ties.

## Operational prerequisites and limits

No local upstream server credential was configured, so a live request using the new provider could not be verified. This does not imply that the existing Render service lacks its configured credential. Do not print or copy credentials into frontend code, logs or this document.

Before enabling scheduled discovery, configure a high-entropy `INFINITY_JOB_TOKEN` of at least 32 bytes on Render and as the GitHub Actions secret of the same name. Set repository variable `INFINITY_SYNC_ENABLED=true` only after the matching backend is deployed and reviewed. The workflow otherwise skips. It runs against the existing backend and does not independently restore/write competing database snapshots. GitHub scheduling is not an exact-time guarantee. Retries are resumed on subsequent invocations; live-event polling jobs are not implemented by this season-discovery workflow.

The small rules core has been checked against a synthetic structurally different game, not certified for every official game. Current Override tactical code remains experimental and is not automatically adapted to novel mechanics. Existing Strategy Lab limitations in `docs/strategy-lab.md` still apply.

## Performance and cost assumptions

Latest reviewed-evidence checkpoint: main JavaScript 481.1 kB / 143.0 kB gzip; Replay Lab 20.5 kB / 7.4 kB gzip; Strategy Lab 19.4 kB / 7.3 kB gzip plus shared capabilities. The latest synthetic Quick optimizer test measured about 9.6 seconds/run while other verification was running, versus about 4.7 seconds in an earlier run. These are local measurements, not a service latency guarantee. All 17 strategy checks passed. Unknown/loading season metadata now withholds tactical tools until an adapter can be identified; generic Match Simulation and Replay remain available.

Discovery claims are checkpointed to the existing recovery service before upstream work. Renewals update the local SQLite lease every 30 seconds. Five claims exhaust recovery attempts, including repeated crashes. Missing/rejected server credentials pause automatic season requests until the credential fingerprint changes; diagnostics expose pause flags, not fingerprints or tokens. This remains a single-writer service: cross-instance fencing and job-wide wall-clock budgets are not implemented. Checkpoint writes add recovery-service traffic and snapshot cost to the existing quotas.

Measured build output at this checkpoint: approximately 480 kB main JavaScript before gzip and 143 kB gzip, plus lazy Replay Lab (16.5 kB / 6.3 kB gzip), Field (14.1 kB / 4.9 kB gzip), Match Simulation (4.7 kB / 2 kB gzip), shared chunks and Strategy Lab/worker bundles. The previous 500 kB main-chunk warning is resolved. Simple foundation/analytics fixture tests complete in well under a second; that is not a production-load benchmark. Private analysis caches are bounded to 64 event/workspace entries. Provider caches are bounded per credential partition and simultaneous requests are capped at two. Replay files are bounded to 2 MiB and 50,000 positions; rendering uses bounded trails and density samples, and position lookup uses binary search.

The external scheduler plans four invocations/day. With a 180-second HTTP limit that is at most about 360 runner minutes per 30-day month if each invocation reaches the limit; normal invocation duration remains unmeasured without credentials. Each discovery is capped at 20 upstream pages, excluding independent user requests and retries. Core functionality adds no paid AI dependency. Existing hosting/database/Actions quotas and actual archive sizes determine cost; no unlimited-free or dollar-cost claim is made.

## Deployment and rollback

Do not deploy this checkpoint as the completed Project Infinity specification. Review the completion matrix and run critical checks first. Backend and frontend must be released together for new endpoints and schema support. Do not merge the stacked Infinity branch before its Strategy Lab dependency is accounted for.

Keep Firebase project `vexx-ana`, Hosting target `app`, Render backend and existing Supabase snapshot configuration. An eventual verified hosting release uses `npx -y firebase-tools@latest deploy --only hosting:app --project vexx-ana`; this execution has not deployed production. Do not use an unrelated active Firebase project.

Rollback by reverting the relevant feature commits and deploying the preceding verified frontend/backend revisions. Additive tables can remain stored; deleting them is unnecessary and would discard history. Preserve the new scoped scouting table and keep unowned legacy annotations quarantined rather than reintroducing the public disclosure. Stop the new workflow by disabling `INFINITY_SYNC_ENABLED`. Existing user records and access codes do not need replacement.
