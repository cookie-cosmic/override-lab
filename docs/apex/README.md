# Project Apex

Review branch: `feature/project-apex-ui-redesign`. Baseline: `927f05b5b093a60a8d549193bf68e8597b5f0a4c`.

The retained application now uses the Apex presentation layer: context-aware navigation, a command center, redesigned competition pages, analytical outlines, simulation studios, account screens and administrative surfaces. The user's follow-up authorizes deployment after completion and verification; the original attachment's earlier hold is superseded by that instruction.

Server code, shared statistical models, workers, authentication, database schemas, ingestion, API contracts and hosting configuration are unchanged. The existing React/Vite stack remains. The only added package is the development-only accessibility checker `@axe-core/playwright`.

## Navigation and preservation

See [the detailed preservation matrix](feature-matrix.md). Desktop has six competition destinations and Settings & Access; administration appears only for authorized sessions. Mobile uses four frequent destinations and More, with Search available in the context bar. Season and event remain accessible on phones.

Team Lab separates event performance, season/comparisons and match history. Scout Notes uses Coverage, Observations, Team profiles and Opponent evidence. Simulation separates controls from results. Tournament and alliance briefings provide outlines of their actual mounted sections; no copied statistics live in the navigation. Driver instructions precede detailed alliance evidence. Settings and administration use purpose-based rails.

Global Search supports Ctrl/Cmd+K, tools, verified team lookup, saved teams, archived tournaments, explicit season discovery, recent destinations, frequency ordering and pins. Pins synchronize between Search, Overview and Settings on this device. Tool visibility uses the existing resolved access descriptor. Remote discovery uses the original API; it does not create an alternate data source.

## Removed interface inventory

Removed navigation and mounts for Video Review, Match Replay, stream review/alignment, manual replay observation and video-specific management. Removed Team Operations, battery/task/judging/readiness management, robot practice/testing and robot-version UI entry points. Data administration retains imports/provenance but no video-management workflow. Related links, quick actions, search indexes and old tab mounts have been audited.

Excluded legacy routes show an unavailable-feature explanation. Existing official match details, historical checkpoints and factual alliance reviews remain: these are retained intelligence, not video playback or robot-testing interfaces. Historical records, backend endpoints and shared evidence utilities remain intact. Nothing is deleted from a production database.

## Design system

`src/styles-apex.css` and `src/styles-apex-layouts.css` load after the earlier style layers. Shared UI primitives retain their original handlers.

| Token | Dark appearance |
| --- | --- |
| Background | #080B11 |
| Panel / elevated surface | #111722 / #172131 |
| Border | #263244 |
| Text / secondary | #F1F5FB / #A3B0C2 |
| Accent / secondary blue | #3B82F6 / #83B4FF |
| Primary button | #2563EB, with white text |

Light appearance has its own tested semantic colors. Alliance identity and status colors remain distinct; text labels accompany statuses. System sans avoids another font download. Tabular numerals support comparison. The spacing scale is 4/8/12/16/24/32/48. Consistent Card, Stat, Table, Field, Note, Empty, search and confirmation surfaces share focus treatments. Important mobile controls have 44px targets; wide analytical tables scroll inside their surfaces.

## Motion system

No animation runtime dependency was added. CSS, native View Transitions and the Web Animations API provide micro feedback, a moving navigation indicator, restrained search entry, match-to-detail continuity, real chart-path updates, axis-position changes, probability bars and bracket-line reveals.

Timings: 120ms feedback, 180ms menus, approximately 260ms panels and 400ms chart updates. Pointer navigation preserves the shell; keyboard navigation stays immediate. Unsupported browsers use immediate route changes. Session/workspace changes skip pending transitions. The final SVG DOM always contains the exact computed values; different point counts crossfade instead of inventing intermediate samples.

Chart observers, event listeners, animation frames and running animations clean up on unmount. Both the operating-system reduced-motion preference and saved app preference are honored. Repetitive hero entrance animations and decorative looping field motion are disabled. No fabricated simulation progress, trajectories or probabilities are displayed.

## Research log

Public page text was inspected for Refero Styles, Mobbin, Cosmos, Framer, Linear and Raycast. Applied principles include restrained hierarchy, stable context, purpose-based groups and efficient tool search. Awwwards was inaccessible. No signed-in reference application, private library or frame-by-frame motion audit is claimed.

## Verification evidence

| Check | Result |
| --- | --- |
| Production build | Passed |
| Existing model/data unit suites | 94 passed |
| Security suite | 48 passed |
| Dominion HTTP integration/security | 18 passed |
| Dominion authenticated browser flows | 13 passed |
| Strategy Lab browser suite | Passed: lookup, worker, cancellation, saves, mobile, season isolation, dossier, awards, comparisons and transfer |
| Real API tools browser suite | Passed: field editing/export/save/share, match simulation, strategy worker/save, alliance estimates/save, scouting and event tabs |
| Responsive matrix | 126 route/width combinations; no document overflow or browser errors |
| Accessibility automation | 31 dark/light/team/owner/public view scans plus chapter scan; no detected WCAG A/AA violations in scanned states |
| Interaction checks | Team Lab, pins, discovery, match continuity, owner gate, mobile keyboard menu and light appearance passed |

Responsive widths: 360, 390, 430, 768, 1024, 1440 and 1920px. Reduced motion and 200% effective layout reflow (720×500 CSS pixels for a 1440×1000 screen) are checked. This is not a physical browser-toolbar zoom certification.

A local Chromium navigation sample recorded approximately 16.7ms median and 17ms p95 frame spacing, with no >50ms long tasks in that short run. This is measured local evidence, not a guarantee for every device.

[Before/after gallery](../../qa/apex/index.html), [responsive results](../../qa/apex/responsive-results.json), [accessibility results](../../qa/apex/accessibility-results.json), [interaction results](../../qa/apex/interaction-results.json) and [chapter results](../../qa/apex/administration-results.json) contain reproducible evidence. Screenshots use synthetic fixture data and the real app/API/workers. Missing upstream data remains visibly missing. Additional captures include Field, Monte Carlo results, analytics, rules, registry, preferences, public access, owner and populated chapter screens.

## Known verification boundaries

No physical-device or screen-reader certification is claimed. Automated accessibility checks cover rendered states and do not replace manual assistive-technology review. Upstream RobotEvents discovery is represented by bounded fixtures in local tests; no official results are fabricated. Authenticated production-positive workflows require a real authorized session; isolated positive workflows and public production-denial checks are separate evidence. Existing dependency advisories are inherited; this presentation release does not upgrade the application's runtime dependencies.

## Reproduce the review

Run `npm ci`, `npm run build`, the eight unit files listed in `.github/workflows/dominion-checks.yml`, `npm run test:security`, `npm run test:dominion`, `npm run test:dominion:browser`, `npm run test:strategy:browser` and `npm run test:tools`. Browser suites accept `BROWSER_EXECUTABLE` when using an installed browser.

Start `scripts/dominion-fixture-server.js` with PORT=4695, then run `node scripts/apex-responsive.mjs`, `node scripts/apex-accessibility.mjs` and `node scripts/apex-interactions.mjs`. These review scripts use installed Chrome. `node scripts/apex-review.mjs after` starts its own isolated server on 4694, captures screenshots and creates only throwaway local chapter records.

## Deployment and rollback

Keep the review branch. Once all local gates pass, publish that branch and fast-forward main without forcing history. The existing main workflow builds the frontend, waits for Render's exact matching healthy revision, and deploys Firebase project `vexx-ana`, hosting target `app`. Do not change Firebase/Render configuration or bypass the matching-release gate.

Verify the live backend revision and run `npm run test:dominion:production -- <full-sha> --compare-build` with a browser executable. This read-only smoke checks public schedules/standings, private endpoint denial, the exact tested frontend asset and sign-in gates.

Rollback is a reviewed Git revert of the two Apex commits, newest first, through the same release pipeline. Keep any subsequent unrelated commits. Do not reset the remote branch or restore/delete databases to roll back presentation.

## Files changed

See [the source manifest](files-changed.txt). It includes frontend views/components/styles, review scripts, updated selectors/retirement assertions in browser tests, the accessibility development dependency, documentation and synthetic screenshots. `git diff 927f05b -- server shared .github firebase.json .firebaserc` must remain empty.
