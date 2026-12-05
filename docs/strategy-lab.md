# Strategy Lab implementation checkpoint

Status: experimental feature branch, not production-ready. No production deployments or database resets were performed. This document distinguishes implemented research behavior from the full implementation brief.

## Implemented

- Simulation's third subtab, lazy-loaded dashboard and worker bundle; no new sidebar entry.
- Upcoming Match Day and match-index links transfer event, match, teams and alliance where known. An event match selector also supports historical and hypothetical matchups.
- Explicit Enter/blur/Load team lookup, debounced local/event autocomplete, public history cache, in-flight request deduplication, consumer cancellation, stale-response protection and per-field loading/errors. Numeric-only identifiers are accepted. Shared onboarding also cancels stale exact lookups.
- Robot revision scoped observations and recency-weighted beta/lognormal estimates. Public alliance scores remain context; they never become invented individual cycle times. Unobserved metrics are labeled broad engineering priors, not empirical season estimates.
- Seeded chronological shared-state simulation with object identities, resource reservation/release, nested pin/cup stacks, autonomous boundary, driver match loads, toggle ownership, midfield, failed attempts, congestion time and mechanical failure draws.
- Existing field scoring primitives reused for visible halves, ownership and points. Separate versioned Strategy Lab AWP evaluation counts pin halves and distinguishes standard/Worlds-qualifier criteria. Auto scoring excludes midfield positioning/ownership and supports violation bonus handling.
- Candidate role permutations and locks; screening, refinement and independently seeded finalist validation against three plausible opponent policies. Quick 500, Standard 5,000, Deep 50,000 validation trials. Risk utility is explicitly an optimization preference, not an official ranking formula.
- Worker progress, cancellation by termination, timeout and failure handling. Four-result in-memory cache is scoped to the mounted authorized workspace and configuration.
- Comparison table, margin histogram, prediction interval, Monte Carlo sampling interval, one-trial field illustration, What-If overrides/reset, assumptions, versions and concise playbook with copy/print/private save.
- Sensitivity estimates from controlled paired reruns for five capability changes on each eligible alliance robot. They do not modify observations or promise practice improvements.
- Private observations and immutable aggregate prediction records use the existing server-scoped workspace store. Owner access is retained; public/chapter access denied; simulation feature permission checked. Save audit metadata contains identifiers only.
- Server records whether a prediction preceded a known match result. Post-match Brier, log-loss, score MAE, margin error and interval coverage utility excludes saves made after results. Unknown schedule entries cannot self-assert pre-result provenance.

## Architecture and files

| Area | Files |
| --- | --- |
| Random sampling, evidence models | `src/strategy/random.js`, `capabilities.js` |
| Versioned scorer adapter | `src/strategy/rules.js` |
| Event simulation, optimization, sensitivity | `src/strategy/engine.js`, `worker.js` |
| Match routing and briefing/evaluation | `src/strategy/links.js`, `playbook.js` |
| UI | `src/views/StrategyLab.jsx`, `strategy-lab.css`, `Simulation.jsx`, `Matches.jsx`, `MatchDay.jsx` |
| Lookup correction | `src/components/TeamNumberInput.jsx`, `TeamLookup.jsx`, `src/team/history-cache.js`, `data.js`, `src/views/MatchSim.jsx` |
| Private persistence and access | `server/workspace.js`, `server/routes-access.js` |
| Tests | `scripts/strategy-test.js`, `strategy-browser-test.js`, `security-test.js` |

The frontend remains React/JavaScript and Vite, matching the inspected repository rather than introducing a separate TypeScript build. The Render backend remains Node/SQLite. Supabase is the existing protected snapshot persistence layer, not a browser-accessible per-team SQL schema.

## Database and security

No new Supabase project, direct database mutation, or remote migration is required for this increment. Two allowed collection names (`strategies`, `strategy-observations`) extend existing `ws_records`. Existing indexes cover team/collection and team/event queries. Existing Supabase snapshot RLS denies browser roles; backend service-role persistence is reused unchanged. This is server authorization plus backend-only snapshot RLS, not a new per-team Supabase RLS schema.

Strategy reads/writes resolve team from the authenticated session. A request parameter cannot pivot a team session. Owner views require an explicit team. New strategy data is omitted from bulk workspace responses when simulation permission is disabled. Authorized workspace identity is part of the component key, clearing worker/cache/results on a switch. Saved results exclude individual trials and example traces. Predictions cannot be patched after creation; deletion remains recoverable through the existing store.

## Rules evidence and release blockers

Official sources inspected on December 5, 2026:

- https://manuals.vex.com/v5/override/v2.1/game/
- https://manuals.vex.com/v5/override/v2.2/game/
- https://manuals.vex.com/v5/override/v2.2/introduction/
- https://manuals.vex.com/v5/override/v2.2/prefix/
- https://events.vex.com/faqs/51/printable

The engine is pinned to v2.1; v2.2 becomes effective December 10. Event-specific effective dates, all official Q&A interactions and future manual changes require a completed rules/version audit before production. The existing interactive field simulator's legacy AWP display is unchanged and still requires a separate correction/regression audit.

The shared inventory has official object counts and five initial neutral-goal pins, but loose object positions are approximate zones, not a verified physical setup. Travel, congestion, stack-height feasibility, possession transitions, release/settling and midfield contacts are approximations. A three-pin construction budget is a conservative **model policy**, not an official goal capacity. No descoring or intentional contact policy is generated. Detailed route feasibility, legal expansion envelopes and all referee interactions are not certified. AWP perimeter clearance uses a coarse movement proxy. These limitations block a production claim.

Cascade offense and separately validated single-robot recovery are incomplete. Recovery prose explicitly says it has not been optimized. Qualifications/eliminations ranking objectives and official tiebreaks, skills, high-resolution field trajectories, opponent behavior learned from action-level observations, comprehensive scoring breakdown visualizations and robust broad model-uncertainty attribution remain incomplete. The current sampling interval is conditional on this research model; it does not measure prediction accuracy.

Historical chronological backtesting, real-match calibration, model rollback registry, empirical confidence calibration, automated actual-result ingestion for all saved event histories, long-term retention policies, fully validated rebuild UI workflows and private share links need further implementation. No measured competitive advantage or improved forecasting accuracy is claimed. Real scouting/capability data is needed to validate tactical discrimination.

## Verification and local execution

- `npm run build`
- `npm run test:strategy` (synthetic fixtures; seeded RNG, distributions, conservation, scoring fixtures, timing, AWP, feasibility, optimizer reproducibility, lookup lifecycle, prediction evaluation, context transfer)
- `npm run test:security` (throwaway database/server; includes new private/immutable strategy tests)
- `node scripts/event-workspace-test.js` (existing event regression suite)
- `node scripts/persistence-test.js` (existing storage regressions using a local mock cloud)
- `npm run test:strategy:browser` after build (headless installed Microsoft Edge; synthetic HTTP fixtures, actual bundled UI and worker)

There are no existing lint/type-check scripts in package.json. Build success is not reported as a lint or type-check pass. Browser fixtures verify behavior, not live RobotEvents access or actual backend authorization; the separate HTTP security tests cover authorization.

Local Quick optimization including sensitivity measured about 5.0 seconds per run over two reproducibility runs. This is hardware dependent, using synthetic prior-only fixtures. No backtesting results are available. Npm install reported two dependency advisories in the existing Vite toolchain; no unrelated forced major upgrade was performed.

## Deployment and rollback

Do not merge or deploy this experimental checkpoint as the completed feature. Complete release blockers and rerun critical checks first. Build and backend changes must ship together because saves depend on the new collection allowlist.

After verified review, Firebase Hosting configuration is project `vexx-ana`, target `app`, site `override-lab`, public directory `dist`. An eventual explicit hosting-only deploy must use `npx -y firebase-tools@latest deploy --only hosting:app --project vexx-ana` from the verified checkout. Do not use the Firebase plugin's unrelated active project. Backend release should follow the existing Render workflow; do not print or change deployment secrets.

Rollback is a revert of the feature commits plus redeployment of the previous verified frontend/backend revisions. The additive workspace records can remain stored; they do not require destructive deletion or snapshot schema rollback. Do not overwrite the live archive or change owner/team/chapter access codes.
