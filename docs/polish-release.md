# Workflow polish - December 7, 2026

- Match analysis requests `mode=reviews`, using posted event matches without fetching every unscored roster team's history. Partner history enrichment is bounded to 24 missing teams per request.
- The 2D field accepts an authorized team session even without a local profile. Unsupported seasons can explicitly open the built-in Override sandbox; scoring remains hypothetical.
- Kiosk renders through a body portal, sorts pending qualifications by schedule, uses the session team, reports sync/fullscreen failures and exits with Escape. It is a display, not a device lock.
- Video coverage, missing recordings, approximate timestamps and uploader restrictions are explained in Stream Finder. No automatic tracking or universal footage coverage is claimed.
- Seven-page illustrated team guide, with synthetic example screenshots, ships at `/guides/override-lab-team-guide.pdf` and is linked from Home. Rebuild illustrations with `node scripts/polish-browser-test.js`, then `node scripts/build-manual.js`; copy the resulting PDF into `public/guides/` before building.

## Security

Codex Security scan `cc01d28a-50cc-48d1-a605-785e5b2372b7` recorded a medium severity malformed-static-URI denial of service at the pre-change revision. This bounded, parent-only source review covered static routing, session/team checks and approved video hosts; it was not an exhaustive platform audit.

The patch catches decoding errors with HTTP 400 and constrains filesystem paths using a directory boundary. `scripts/polish-http-test.js` verifies malformed URI rejection, sibling traversal rejection, process survival, real scored review output without upstream lookups, and anonymous denial using an isolated database and synthetic session.

Firebase Hosting now carries CSP, nosniff, referrer and permissions policies, matching the protection previously applied only by Node. Local video blob playback is explicitly allowed. No credentials or production data are included in the manual.

## Validation

Build; 48 access-control checks; 23 Infinity checks; seven recording tests; dedicated HTTP regression; real bundled browser checks for field edit/undo/redo, fast reviews, portal placement, session team precedence, mobile kiosk fit, Escape and video coverage messages. Manual generated from HTML and rendered to PNG for visual review.
