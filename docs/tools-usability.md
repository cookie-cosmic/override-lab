# Simulation and tool usability - December 9, 2026

## Requirements and implementation

| Requested outcome | Implemented behavior | Verification |
| --- | --- | --- |
| Run the field simulations and tools | Scoring, statistical match simulation, alliance prediction, Quick/Standard/Deep strategy search, replay, practice, scouting, tasks, event review and intelligence exercised | Existing suites plus `test:tools` against a temporary real API/database and `test:strategy:modes` |
| Easier pin simulator | Four visual one-tap pin choices; automatic cups; mobile quick placement; live score strip; goals and toggles remain interactive | Pin scores, stack contents, undo/redo, save/load, phone layout |
| Scoutly whiteboard inspiration | Draw, arrows, notes, erasing, color, zoom, pan, orientation, PNG export, saved drawings and share links, using the existing field model | Pointer gestures, note placement/removal, zoom, rotation, PNG download and round-trip links |
| Preserve detailed functionality | Stack flips/removal, cup orientation, toggles, midfield, autonomous inputs, perimeter checklist, score breakdown and saved plans remain available | Existing scoring fixtures and browser interactions; advanced controls grouped in expandable sections |
| Simpler tool controls | Strategy run settings and practice details grouped; simulations load entered records automatically; replay positions can be placed by tapping the field | Real API workflow checks for estimates, worker output, practice saves, replay save and observations |
| Responsive loading feedback | Shared animated loading component, skeleton sheen, existing real progress bar; OS and in-app reduced-motion support | Delayed real API response; animation checks before/after reduced-motion emulation |

References inspected: [Scoutly's public whiteboard](https://scoutlyrobotics.com/tools) and [UIDrop](https://uidrop.app/). Interactions inspired the work; no external component library, copied branding, or external field asset is required.

## Defects corrected

- Legacy field sharing dropped scenario query parameters. Both the legacy redirect and the new simulation link retain the plan.
- Team changes now remount the field workspace, preventing a previous draft from being written under the next team's local key.
- Match and alliance estimates resolve entered records when Run is pressed, reject duplicate teams and missing distributions, and discard obsolete async runs. Alliance prediction accepts a genuine zero average rather than treating it as absent.
- Editing alliance inputs clears old results rather than presenting a previous matchup's estimate.
- The testing route had been mapped to match analysis. Practice logging is restored, reachable in Simulation and the command palette.
- Replay placement preserves the current timeline position while observations are added. New imported/loaded documents reset the player intentionally.
- Shared field input normalizes goal stacks and drawing types/counts/coordinates, so malformed objects cannot crash the scorer or create unbounded drawings.

## Test boundaries

`test:tools` starts an isolated server with synthetic event/season/history records and a fixture session. All API reads and writes use the actual routes except official refresh, which is stubbed; external server fetches are disabled. Browser event and intelligence views are checked for render errors and server failures. Saves are verified through the actual workspace or team-local storage, according to the feature's existing persistence model. These tests do not mutate the production archive or use production credentials.

Existing browser checks separately cover strategy cancellation, cache isolation, season transitions, dossiers, comparisons, replay imports and reviewed evidence. Existing authorization tests cover public/chapter/team/owner boundaries. Provider, rules, recording and replay contracts retain their independent suites.

Quick, Standard and Deep each ran to completion with independent validation at 500, 5,000 and 50,000 trials per finalist. Recorded local timings were approximately 5.5 s, 13.2 s and 41.2 s while other checks were running; these are not device performance guarantees or measures of prediction accuracy.

Videos still require an available supported source; recordings are not guaranteed outside Worlds. Game-specific tactical simulation remains restricted to a supported adapter; the explicitly labeled Override field sandbox is available separately. Phone viewport tests do not replace physical-device touch testing. No universal accuracy, video availability or device compatibility claim is made.
