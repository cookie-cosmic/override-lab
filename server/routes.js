import { tournamentSnapshot } from './dominion.js'
// HTTP API. Kept dependency-free: a plain dispatcher over a path segment list.
import * as db from './db.js'
import { buildEventIntelligence } from './event-intelligence.js'
import { analysis, invalidate } from './analytics.js'
import { summary, matchList, matchDetail, teamView, opponentView, onsiteView, metaView, simulateView } from './views.js'
import { eventReport, teamReport } from './engine/report.js'
import { loadRules, saveRules } from './engine/counters.js'
import { RobotEvents, robotEventsToken } from './ingest/robotevents.js'
import { currentSeason, selectedSeason, discoverSeasons, inSeason, seasonMismatch, nameScore, programMismatch } from './season.js'
import { seasonSummary, seasonCapabilities } from './season-registry.js'
import { handleSystem } from './system.js'
import { teamDossier } from './team-dossier.js'
import { seasonRatings } from './season-ratings.js'
import { eventRecordings } from './recordings.js'
import { estimateScheduleAlignments, recordingReference } from '../shared/recordings.js'
import { teamHistory } from './history.js'
import { parseMatchCsv, parseTeamCsv } from './ingest/csv.js'
import { sendJson, sendText, readBody, num } from './util.js'
import { hasFeature, requiredFeature, resolveAccess } from './access.js'
import { handleAccess, handleWorkspace, workspaceTeam } from './routes-access.js'
import { requestContext } from './request-context.js'

const TEAM_NUMBER = /^[0-9]{1,5}[A-Z]?$/;
const normalizeTeam = (v) => String(v || '').trim().replace(/^#/, '').replace(/\s+/g, '').toUpperCase();
const V5_PROGRAMS = new Set(['V5RC', 'VRC']);

function youtubeId(input) {
  return recordingReference(input)?.videoId || null
}

/** Accept an event SKU, a robotevents.com URL, or any text containing a SKU. */
function extractSku(input) {
  const s = String(input || '').trim()
  if (!s) return null
  const url = s.match(/robotevents\.com\/(?:tournaments|events)\/([A-Za-z0-9-]+)/i)
  if (url) return url[1].toUpperCase()
  // Program segments carry digits now (V5RC), and newer events also use a VE- prefix, so
  // letters alone would miss most current SKUs.
  const embedded = s.match(/\b(?:RE|VE|VEX)-[A-Z0-9]{1,6}-\d{2}-\d+\b/i)
  return embedded ? embedded[0].toUpperCase() : null
}

/** Auto-alignment: seek = match start - stream start + manual offset. */
function alignEvent(sku, offsets = {}) {
  const a = analysis(sku)
  if (!a) return { aligned: 0, reason: 'unknown event' }
  if (!a.videos.length) return { aligned: 0, reason: 'no videos registered' }
  const videos = a.videos
  const { alignments, skipped } = estimateScheduleAlignments(a.ratings.matches, videos, offsets)
  // Recompute only automatically derived rows; preserve manually recorded associations.
  db.run("DELETE FROM match_media WHERE source IN ('auto','auto+manual') AND match_key IN (SELECT match_key FROM matches WHERE sku=?)", sku)
  let aligned = 0
  for (const row of alignments) {
    const existing = db.get('SELECT source FROM match_media WHERE match_key=?', row.match_key)
    if (!existing) { db.setMatchMedia(row.match_key, row); aligned++ }
  }
  // Media rows changed underneath the cached analysis: drop it or every reader keeps
  // seeing the pre-alignment snapshot.
  invalidate(sku)
  return { aligned, skipped, videos: videos.length, timestampBasis: 'schedule-estimate' }
}

// Season schedule is large and does not change minute to minute, so it is cached briefly.
const SEASON_TTL = 10 * 60 * 1000
const seasonCache = new Map()

async function seasonEventList(client, season) {
  if (!season?.id) return []
  const key = String(season.id)
  const hit = seasonCache.get(key)
  if (hit && Date.now() - hit.at < SEASON_TTL) return hit.rows
  const rows = await client.seasonEvents(season.id)
  seasonCache.set(key, { at: Date.now(), rows })
  return rows
}

const eventCard = (e) => ({
  sku: e.sku,
  name: e.name,
  start: e.start,
  end: e.end,
  city: e.location?.city || null,
  region: e.location?.region || null,
  country: e.location?.country || null,
  divisions: (e.divisions || []).map((d) => d.name),
  url: e.url || null
})

/** Search inside the current season only. Never falls back to an older archive. */
async function findInSeason({ q = '', team = '', token = null, seasonId = null } = {}) {
  const bearer = token || robotEventsToken()
  const season = await selectedSeason(seasonId, { token: bearer })
  if (!bearer) {
    return {
      season,
      tokenRequired: true,
      competitions: [],
      notes: [`Reviews are limited to ${season.name}. That data comes from the RobotEvents API and needs a token.`]
    }
  }
  const client = new RobotEvents(bearer)
  const notes = []
  let rows = []
  if (team) {
    try {
      rows = await client.eventsForTeam(team, season.id)
    } catch (e) {
      notes.push(`team schedule unavailable: ${e.message}`)
    }
  }
  if (q) {
    try {
      rows = rows.concat(await seasonEventList(client, season))
    } catch (e) {
      notes.push(`season schedule unavailable: ${e.message}`)
    }
  }
  const now = Date.now()
  const seen = new Set()
  const out = []
  for (const e of rows) {
    if (!e?.sku || seen.has(e.sku)) continue
    seen.add(e.sku)
    if (seasonMismatch(season, { seasonId: e.season?.id, seasonName: e.season?.name, start: e.start })) continue
    const score = nameScore(q, e.name)
    if (q && score < 25) continue
    out.push({
      ...eventCard(e),
      season: e.season?.name || season.name,
      upcoming: Date.parse(e.start || 0) > now,
      score: Math.round(score)
    })
  }
  out.sort((a, b) => b.score - a.score || Date.parse(b.start || 0) - Date.parse(a.start || 0))
  return { season, competitions: out.slice(0, 25), notes }
}

async function body(req) {
  const raw = await readBody(req)
  if (!raw) return {}
  try {
    return JSON.parse(raw)
  } catch {
    throw Object.assign(new Error('invalid JSON body'), { status: 400 })
  }
}

export async function handleApi(req, res, url) {
  return requestContext.run({ workspaceTeam: null }, () => dispatchApi(req, res, url))
}
async function dispatchApi(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean).slice(1)
  const q = url.searchParams
  const method = req.method
  // A key pasted in the UI arrives as a header. It is used for this request only and never
  // stored server-side, so a deployment whose own token is missing or rejected still works.
  const clientToken = String(req.headers['x-robotevents-token'] || '').trim()
  const authToken = clientToken || robotEventsToken()

  try {
    const access = await resolveAccess(req)
    const contextFeature = requiredFeature(method, parts)
    if (contextFeature && hasFeature(access, contextFeature) && hasFeature(access, 'scouting')) {
      const target = access.kind === 'team' ? workspaceTeam(access, q.get('workspaceTeam')) : access.owner && q.get('workspaceTeam') ? workspaceTeam(access, q.get('workspaceTeam')) : null
      requestContext.getStore().workspaceTeam = target
      if (target) res.setHeader('cache-control', 'private, no-store')
    }
    const requestSeason = () => selectedSeason(q.get('season'), { token: authToken })
    if (parts[0] === 'system') return await handleSystem(req, res, parts, access)
    if (parts[0] === 'seasons' && method === 'GET') {
      const result = await discoverSeasons({ token: authToken })
      return sendJson(res, 200, { ...result, ...seasonSummary(result.seasons), capabilities: result.seasons.map(s => ({ id: s.id, ...seasonCapabilities(s) })) })
    }
    if (parts[0] === 'teams' && parts[1] === 'dossier' && method === 'GET') {
      const team = normalizeTeam(q.get('team'))
      if (!TEAM_NUMBER.test(team)) return sendJson(res, 400, { error: 'Valid team number required' })
      return sendJson(res, 200, teamDossier(team, await requestSeason()))
    }
    if (parts[0] === 'rankings' && method === 'GET') {
      const season = await requestSeason()
      return sendJson(res, 200, { ...seasonRatings(season), season })
    }

    // The access hierarchy and the private workspace own their own routes.
    if (parts[0] === 'access') return await handleAccess(req, res, url, parts, q, method, access)
    if (parts[0] === 'workspace') return await handleWorkspace(req, res, url, parts, q, method, access)

    // Public statistics stay public. Strategic endpoints require an approved team workspace
    // with the permission enabled — enforced here, not by hiding a navigation link. The owner
    // bypasses the check; a chapter code never does.
    const feature = requiredFeature(method, parts)
    if (feature && !hasFeature(access, feature)) {
      return sendJson(res, 403, {
        error: 'this tool belongs to an approved team workspace',
        code: 'feature_locked',
        feature,
        kind: access.kind,
        hint: 'Enter your team access PIN, or ask the platform owner to enable this feature.'
      })
    }

    if (parts[0] === 'health') {
      return sendJson(res, 200, { ok: true, events: db.listEvents().length, version: 1, release: process.env.RENDER_GIT_COMMIT || null, wokeAt: new Date().toISOString() })
    }

    // Team onboarding. This resolves a team number to the official record(s) behind it and
    // reports whether that team has played this season. It grants no access to anything: it is
    // a public lookup, and private team work is never keyed by a typed-in number.
    if (parts[0] === 'teams' && parts[1] === 'lookup' && method === 'GET') {
      const number = normalizeTeam(q.get('number'))
      const season = await requestSeason()
      if (!number) return sendJson(res, 400, { error: 'team number required', number: null, season })
      if (!TEAM_NUMBER.test(number)) {
        return sendJson(res, 400, {
          error: 'that is not a V5RC team number',
          hint: 'Use the number on the robot, for example 75019D or 37S: up to five digits and an optional letter.',
          number,
          season
        })
      }
      if (!authToken) {
        return sendJson(res, 200, {
          number,
          season,
          tokenRequired: true,
          candidates: [],
          notes: ['Official team details come from the RobotEvents API and need a token. You can still add the team number and use the strategy tools.']
        })
      }
      let rows = []
      // A key pasted into this browser is only ever a supplement to the deployment's own key.
      // Once it goes stale it must not hide a team the server can see: that is exactly how a
      // real team number ends up reported as "RobotEvents has no team".
      const serverKey = robotEventsToken()
      const reachNotes = []
      let tokenUsed = clientToken ? 'client' : 'server'
      const readTeams = async (token) => {
        const json = await new RobotEvents(token).get('/teams', { 'number[]': [number], per_page: 50 })
        return (json.data || []).filter((t) => normalizeTeam(t.number) === number)
      }
      try {
        rows = await readTeams(authToken)
      } catch (e) {
        if (!clientToken || !serverKey) {
          return sendJson(res, 502, {
            error: `RobotEvents could not be reached: ${e.message}`,
            hint: 'Check the token, then retry. You can also add the team without official details.',
            number,
            season,
            retryable: true
          })
        }
        rows = []
      }
      if (!rows.length && clientToken && serverKey && clientToken !== serverKey) {
        try {
          const serverRows = await readTeams(serverKey)
          if (serverRows.length) {
            rows = serverRows
            tokenUsed = 'server'
            reachNotes.push('the RobotEvents key saved in this browser found nothing, so the deployment’s own key was used instead')
          }
        } catch {
          /* the client result stands; the 404 below is then honest about it */
        }
      }
      const readToken = tokenUsed === 'server' ? serverKey || authToken : authToken
      if (!rows.length) {
        return sendJson(res, 404, {
          error: `RobotEvents has no team ${number}`,
          hint: 'Check the number and letter suffix. A team that has not registered for this season can still exist — that is different from an unknown number. If a key was pasted into this browser, check it in Settings.',
          number,
          season
        })
      }
      // Numbers are reused across programs and seasons; newest id first, with V5 records ahead
      // of any other program that happens to share the number.
      rows.sort((a, b) => Number(b.id) - Number(a.id))
      rows.sort((a, b) => Number(V5_PROGRAMS.has(String(b.program?.code || '').toUpperCase())) - Number(V5_PROGRAMS.has(String(a.program?.code || '').toUpperCase())))
      const candidates = rows.slice(0, 6).map((t) => ({
        id: t.id ?? null,
        number: normalizeTeam(t.number),
        name: t.team_name || t.name || null,
        org: t.organization || null,
        city: t.location?.city || null,
        region: t.location?.region || null,
        country: t.location?.country || null,
        grade: t.grade || null,
        program: t.program?.name || null,
        programCode: t.program?.code || null,
        v5: V5_PROGRAMS.has(String(t.program?.code || '').toUpperCase())
      }))
      const primary = candidates[0]
      let schedule = null
      try {
        const events = await new RobotEvents(readToken).eventsForTeam(primary.id ?? number, season.id)
        const now = Date.now()
        const inScope = events.filter((e) => !seasonMismatch(season, { seasonId: e.season?.id, seasonName: e.season?.name, start: e.start }))
        const upcoming = inScope
          .filter((e) => Date.parse(e.start || 0) > now)
          .sort((a, b) => Date.parse(a.start || 0) - Date.parse(b.start || 0))
        const completed = inScope
          .filter((e) => Date.parse(e.start || 0) <= now)
          .sort((a, b) => Date.parse(b.start || 0) - Date.parse(a.start || 0))
        schedule = {
          total: inScope.length,
          upcoming: upcoming.slice(0, 3).map(eventCard),
          completed: completed.slice(0, 3).map(eventCard),
          next: upcoming[0] ? eventCard(upcoming[0]) : null,
          latest: completed[0] ? eventCard(completed[0]) : null
        }
      } catch (e) {
        schedule = { error: e.message, total: 0, upcoming: [], completed: [], next: null, latest: null }
      }
      return sendJson(res, 200, {
        number,
        season,
        tokenSource: tokenUsed,
        candidates: candidates.map((c, i) => (i === 0 ? { ...c, schedule } : c)),
        seasonStatus: schedule?.total ? 'active' : 'none',
        notes: [...reachNotes, ...(schedule?.error ? [`the season schedule could not be read: ${schedule.error}`] : [])]
      })
    }

    // Checks a key the user pasted, without revealing either key anywhere.
    if (parts[0] === 'token' && parts[1] === 'check' && method === 'POST') {
      if (!clientToken) return sendJson(res, 200, { ok: false, error: 'no key was sent' })
      try {
        const probe = new RobotEvents(clientToken)
        await probe.get('/seasons', { per_page: 5 })
        return sendJson(res, 200, { ok: true, source: 'client' })
      } catch (e) {
        return sendJson(res, 200, { ok: false, error: e.message })
      }
    }

    // Unsaved sessions: an event resolved for review lives in the archive only until the
    // user saves it, discards it, or leaves the tab.
    if (parts[0] === 'session') {
      if (method === 'GET') {
        const t = db.transientEvent()
        if (!t) return sendJson(res, 200, { session: null })
        const row = db.all('SELECT COUNT(*) AS c FROM matches WHERE sku = ?', t.sku)[0]
        return sendJson(res, 200, {
          session: { sku: t.sku, name: t.name, ingested_at: t.ingested_at, matches: Number(row?.c || 0) }
        })
      }
      if (method === 'POST') {
        const b = await body(req)
        const sku = extractSku(b.sku) || String(b.sku || '').trim()
        if (!sku) return sendJson(res, 400, { error: 'sku required' })
        if (parts[1] === 'save') {
          db.setTransient(sku, false)
          invalidate(sku)
          return sendJson(res, 200, { saved: true, sku })
        }
        if (parts[1] === 'discard') {
          db.deleteEvent(sku)
          invalidate(sku)
          return sendJson(res, 200, { discarded: true, sku })
        }
        return sendJson(res, 404, { error: 'not found' })
      }
    }

    // A post-tournament review starts from two facts, not from a pre-built archive:
    // which competition, and which team number. These two routes resolve them.
    // The season is the scope of the whole app: which game is being played right now, and
    // which events in it are still ahead of the team.
    if (parts[0] === 'season') {
      const token = authToken
      if (parts[1] === 'events') {
        const b = method === 'POST' ? await body(req) : {}
        const team = String(b.team || q.get('team') || '').trim().toUpperCase()
        const bearer = token
        const season = await selectedSeason(b.season || q.get('season'), { token: authToken })
        const wanted = String(b.scope || q.get('scope') || (team ? 'team' : 'season')).toLowerCase()
        const scope = wanted === 'team' ? 'team' : 'season'
        const text = String(b.q || q.get('q') || '').trim()
        if (scope === 'team' && !team) {
          return sendJson(res, 400, { error: 'team ID required for a team schedule', season, scope, team: null })
        }
        if (!bearer) {
          return sendJson(res, 200, {
            season,
            team: team || null,
            scope,
            tokenRequired: true,
            upcoming: [],
            completed: [],
            counts: { upcoming: 0, completed: 0, total: 0 },
            notes: [
              scope === 'team'
                ? `A team's ${season.name} schedule needs a RobotEvents token.`
                : `The ${season.name} schedule needs a RobotEvents token.`
            ]
          })
        }
        if (scope === 'season' && !season.id) {
          return sendJson(res, 502, {
            season, scope, error: 'The current V5RC season could not be verified with the events API. Check the API key and retry.'
          })
        }
        const client = new RobotEvents(bearer)
        const notes = []
        let rows = []
        try {
          rows = scope === 'team' ? await client.eventsForTeam(team, season.id) : await seasonEventList(client, season)
        } catch (e) {
          return sendJson(res, 502, { season, team: team || null, scope, error: `RobotEvents: ${e.message}` })
        }
        if (scope === 'season' && !season.id) {
          notes.push('The season id came from the calendar window rather than the API, so the season-wide list is empty.')
        }
        const now = Date.now()
        const seen = new Set()
        const inScope = []
        for (const e of rows) {
          if (!e?.sku || seen.has(e.sku)) continue
          seen.add(e.sku)
          if (seasonMismatch(season, { seasonId: e.season?.id, seasonName: e.season?.name, start: e.start })) continue
          if (text && nameScore(text, e.name) < 25 && ![e.sku, e.location?.city, e.location?.region].filter(Boolean).join(' ').toLowerCase().includes(text.toLowerCase())) continue
          inScope.push(e)
        }
        const upcoming = inScope
          .filter((e) => Date.parse(e.start || 0) > now)
          .sort((a, b) => Date.parse(a.start || 0) - Date.parse(b.start || 0))
          .map((e) => ({ ...eventCard(e), status: 'upcoming' }))
        const completed = inScope
          .filter((e) => Date.parse(e.start || 0) <= now)
          .sort((a, b) => Date.parse(b.start || 0) - Date.parse(a.start || 0))
          .map((e) => ({ ...eventCard(e), status: 'completed' }))
        return sendJson(res, 200, {
          season,
          team: team || null,
          scope,
          query: text,
          // Every event in the season is counted; the payload is capped so the page stays usable.
          upcoming: upcoming.slice(0, 40),
          completed: completed.slice(0, 60),
          counts: { upcoming: upcoming.length, completed: completed.length, total: inScope.length },
          notes
        })
      }
      const season = await requestSeason()
      return sendJson(res, 200, {
        season,
        token: Boolean(token),
        tokenSource: clientToken ? 'client' : token ? 'server' : null
      })
    }

    if (parts[0] === 'find' && (method === 'GET' || method === 'POST')) {
      const b = method === 'POST' ? await body(req) : {}
      const out = await findInSeason({
        q: String(b.q ?? q.get('q') ?? '').trim(),
        team: String(b.team ?? q.get('team') ?? '').trim().toUpperCase(),
        token: clientToken, seasonId: b.season || q.get('season')
      })
      return sendJson(res, 200, out)
    }

    if (parts[0] === 'resolve' && method === 'POST') {
      const b = await body(req)
      // The event is the only required fact. A team number narrows the review to that team,
      // but the overview, meta, team lab and simulation all work from the event alone.
      const team = String(b.team || '').trim().toUpperCase()
      const competition = String(b.competition || '').trim()
      if (!competition) return sendJson(res, 400, { error: 'competition name or event SKU is required' })

      const token = authToken
      const season = await requestSeason()
      if (!token) {
        return sendJson(res, 400, {
          error: `reviewing ${season.name} needs a RobotEvents API token`,
          hint: 'Add your own key in the sidebar (it stays in your browser), or put ROBOTEVENTS_TOKEN in .env on the server. Public archives stop at 2020, so they cannot answer a current-season question.',
          season,
          tokenRequired: true
        })
      }
      const client = new RobotEvents(token)

      let candidates = []
      // An explicit pick, a pasted SKU, or a robotevents.com URL always wins.
      let sku = extractSku(b.pick) || extractSku(competition)
      if (!sku) {
        const found = await findInSeason({ q: competition, team, token: clientToken, seasonId: q.get('season') })
        candidates = found.competitions
        if (!candidates.length) {
          return sendJson(res, 404, {
            error: `no ${season.name} event matched "${competition}"`,
            hint: 'Try fewer words, or paste the event SKU (RE-VRC-…) or its robotevents.com URL.',
            season,
            notes: found.notes
          })
        }
        if (!b.pick && candidates.length > 1 && candidates[0].score === candidates[1].score) {
          return sendJson(res, 200, { ambiguous: true, season, candidates: candidates.slice(0, 8) })
        }
        sku = b.pick || candidates[0].sku
      }

      let ev
      try {
        ev = await client.resolveEventId(sku)
      } catch (e) {
        // An expired or bogus token is not the same thing as an unknown event.
        if (/HTTP 40[13]/.test(e.message)) {
          return sendJson(res, 401, {
            error: 'the RobotEvents token was rejected',
            hint: 'Generate a fresh token at events.vex.com → Account → API, then put it in .env as ROBOTEVENTS_TOKEN.',
            season,
            tokenRequired: true
          })
        }
        return sendJson(res, 404, { error: `RobotEvents does not know ${sku}`, hint: e.message, season })
      }

      // A VEX IQ, VURC or VAIRC event is a different program entirely: name it instead of
      // letting the ratings code trip over a shape it was never built for.
      const programIssue = programMismatch(ev)
      if (programIssue) {
        return sendJson(res, 400, { error: programIssue, season, event: { sku, name: ev.name, start: ev.start } })
      }

      // Nothing outside this season is reviewable, even when the SKU itself is valid.
      const mismatch = seasonMismatch(season, {
        seasonId: ev.season?.id,
        seasonName: ev.season?.name,
        start: ev.start
      })
      if (mismatch) {
        return sendJson(res, 400, { error: mismatch, season, event: { sku, name: ev.name, start: ev.start } })
      }

      // An event still ahead of the team is planning, not review: load the event and its
      // roster only. Matches, rankings and awards cannot exist yet, so they are not requested,
      // and the team lab reads the team's history from events already played.
      const startT = Date.parse(ev.start || '')
      if (!Number.isNaN(startT) && startT > Date.now() + 86400000) {
        const bundle = await client.fetchEventBundle(sku, { rosterOnly: true })
          db.upsertEventBundle(bundle)
        db.setTransient(sku, false)
        invalidate(sku)
        const roster = db.getTeams(sku)
        const teamFound = roster.some((r) => String(r.number || '').toUpperCase() === team)
        return sendJson(res, 200, {
          sku,
          name: bundle.event.name,
          season: bundle.event.season || season.name,
          seasonWindow: { start: season.start, end: season.end },
          start: ev.start,
          upcoming: true,
          rosterOnly: true,
          team,
          teamFound,
          teams: roster.length,
          matches: 0,
          scored: 0,
          transient: true,
          intake: bundle.intake,
          notes: [
            `${bundle.event.name} starts ${String(ev.start).slice(0, 10)}. Nothing has been played yet, so only the ${roster.length}-team roster was loaded.`,
            teamFound
              ? `${team} is registered — its team lab and onsite tab use its previous tournaments.`
              : team
                ? `${team} is not on this roster yet. Pick a registered team in the team lab.`
                : 'No team number was given, so the event opened on its roster — the team lab, counters and simulation are one click away.'
          ]
        })
      }

      const tried = []
      let bundle = null
      let directBundle = null
      let division = b.division || null
      let scored = 0
      try {
        // The bundle picks the division off the matches, so no separate lookup is needed.
        const candidateBundle = await client.fetchEventBundle(sku, { team, division: b.division || null })
        directBundle = candidateBundle
        const candidateScored = candidateBundle.matches.filter((m) => (m.red_score ?? m.redscore) != null && (m.blue_score ?? m.bluescore) != null).length
        tried.push({ sku, name: candidateBundle.event.name, matches: candidateBundle.matches.length, scored: candidateScored })
        if (candidateScored > 0) {
          bundle = candidateBundle
          division = candidateBundle.teamDivision || division
          scored = candidateScored
        }
      } catch (e) {
        tried.push({ sku, name: sku, error: e.message })
      }

      // Registered but unplayed: try the other in-season candidates before giving up.
      if (!bundle) {
        for (const cand of candidates.filter((c) => c.sku !== sku).slice(0, 3)) {
          try {
            const cb = await client.fetchEventBundle(cand.sku, { team, division: b.division || null })
            const cs = cb.matches.filter((m) => m.redscore != null && m.bluescore != null).length
            tried.push({ sku: cand.sku, name: cb.event.name, matches: cb.matches.length, scored: cs })
            if (cs > 0) {
              bundle = cb
              sku = cand.sku
              scored = cs
              division = cb.teamDivision || division
              break
            }
          } catch (e) {
            tried.push({ sku: cand.sku, error: e.message })
          }
        }
      }
      // A tournament that is running has a schedule before it has scores. Opening it is more
      // useful than refusing: the match list, the roster and every season-based tool work.
      if (!bundle && directBundle) {
        bundle = directBundle
        division = directBundle.teamDivision || division
        scored = 0
      }
      if (!bundle) {
        return sendJson(res, 422, {
          error: team ? `no played ${season.name} matches for ${team} at that event` : `no played ${season.name} matches at that event yet`,
          hint: 'If the event is still running, results appear as matches are scored. Leave the team number blank to open the event overview while it runs.',
          tried,
          noResults: true,
          season
        })
      }

      // Loaded for review only. A new resolve replaces the previous unsaved one, so the
      // archive never holds more than one temporary event and nothing is kept silently.
      db.upsertEventBundle(bundle)
      db.setTransient(sku, false)
      invalidate(sku)

      let video = null
      let align = null
      if (b.video_url) {
        const id = youtubeId(b.video_url)
        if (!id) return sendJson(res, 400, { error: 'could not read a YouTube video id from video_url' })
        const videoId = db.addVideo(sku, {
          youtube_id: id,
          label: b.video_label || `${team} stream`,
          stream_start: b.stream_start || null,
          duration_s: num(b.duration_s),
          field: b.video_field || null,
          notes: 'added while resolving the competition'
        })
        video = { id: videoId, youtube_id: id }
        if (b.stream_start) {
          invalidate(sku)
          align = alignEvent(sku, {})
        }
      }

      const a = analysis(sku)
      const teamKnown = Boolean(a && a.ratings.teams.has(team))
      return sendJson(res, 200, {
        sku,
        name: bundle.event.name,
        season: bundle.event.season || season.name,
        seasonWindow: { start: season.start, end: season.end },
        division,
        team,
        teamFound: teamKnown,
        teams: bundle.teams.length,
        matches: bundle.matches.length,
        scored,
        // Scores pending: the schedule is real, the ratings are not there yet.
        noScores: scored === 0,
        transient: true,
        intake: bundle.intake || null,
        video,
        align,
        tried,
        nearestTeams: teamKnown ? [] : [...(a?.ratings.teams.keys() || [])].slice(0, 8),
        candidates: candidates.slice(0, 5)
      })
    }

    // A team's season, read from the events it already played. This is what makes a future
    // event useful: the roster has no matches, but the teams on it do have a season.
    if (parts[0] === 'history' && method === 'GET') {
      const team = String(q.get('team') || '').trim().toUpperCase()
      if (!team) return sendJson(res, 400, { error: 'team required' })
      const profile = await teamHistory(team, { fresh: q.get('fresh') === '1', token: clientToken, seasonId: q.get('season') })
      return sendJson(res, 200, profile)
    }

    if (parts[0] === 'events' && parts.length === 1 && method === 'GET') {
      const season = q.get('season') ? await requestSeason() : null
      return sendJson(res, 200, { events: db.listEvents().filter(e => !season || e.season === season.name), season })
    }

    if (parts[0] === 'ingest' && parts[1] === 'csv' && method === 'POST') {
      const b = await body(req)
      const sku = String(b.sku || '').trim()
      const csv = String(b.csv || '')
      if (!sku || !csv) return sendJson(res, 400, { error: 'sku and csv are required' })
      const parsed = parseMatchCsv(csv, sku)
      const teamRows = b.teamsCsv ? parseTeamCsv(b.teamsCsv) : []
      const participants = [
        ...new Set(
          parsed.matches.flatMap((m) => [m.red1, m.red2, m.red3, m.blue1, m.blue2, m.blue3].filter(Boolean))
        )
      ]
      const existing = db.getEvent(sku)
      const bundle = {
        event: existing || { sku, name: b.name || sku, program: b.program || 'VRC', season: b.season || null, start_date: b.start_date || null },
        matches: parsed.matches,
        teams: teamRows.length ? teamRows : participants.map((number) => ({ number })),
        rankings: [],
        skills: [],
        awards: [],
        videos: []
      }
      db.upsertEventBundle(bundle)
      invalidate(sku)
      return sendJson(res, 200, {
        sku,
        matches: parsed.matches.length,
        teams: bundle.teams.length,
        headers: parsed.headers,
        note: existing ? 'Event replaced from CSV: previous rankings, skills and videos were dropped.' : 'Event created from CSV.'
      })
    }

    if (parts[0] === 'ingest' && parts.length === 1 && method === 'POST') {
      const b = await body(req)
      const sku = String(b.sku || '').trim()
      const provider = 'robotevents'
      if (!sku) return sendJson(res, 400, { error: 'sku is required' })
      const token = authToken
      const season = await requestSeason()
      if (!token) {
        return sendJson(res, 400, {
          error: `ingesting a ${season.name} event needs a RobotEvents token`,
          hint: 'Add your own key in the sidebar, or put ROBOTEVENTS_TOKEN in .env on the server. Never commit it.',
          season,
          tokenRequired: true
        })
      }
      const client = new RobotEvents(token)
      const ev = await client.resolveEventId(sku)
      const programIssue = programMismatch(ev)
      if (programIssue) return sendJson(res, 400, { error: programIssue, season })
      const mismatch = seasonMismatch(season, { seasonId: ev.season?.id, seasonName: ev.season?.name, start: ev.start })
      if (mismatch) return sendJson(res, 400, { error: mismatch, season })
      const startT = Date.parse(ev.start || '')
      if (!Number.isNaN(startT) && startT > Date.now() + 86400000) {
        const rosterBundle = await client.fetchEventBundle(sku, { rosterOnly: true })
        db.upsertEventBundle(rosterBundle)
        invalidate(sku)
        return sendJson(res, 200, {
          sku,
          provider,
          rosterOnly: true,
          teams: rosterBundle.teams.length,
          matches: 0,
          scored: 0,
          skills: 0,
          note: 'Upcoming event: roster only. Team analysis comes from previous tournaments.'
        })
      }
      const bundle = await client.fetchEventBundle(sku, {
        team: String(b.team || '').trim().toUpperCase() || null
      })
      db.upsertEventBundle(bundle)
      invalidate(sku)
      return sendJson(res, 200, {
        sku,
        provider,
        teams: bundle.teams.length,
        matches: bundle.matches.length,
        scored: bundle.matches.filter((m) => m.redscore != null || m.red_score != null).length,
        skills: bundle.skills.length
      })
    }

    if (parts[0] === 'rules') {
      if (method === 'GET') return sendJson(res, 200, loadRules({ fresh: true }))
      if (method === 'PUT' || method === 'POST') {
        const b = await body(req)
        if (!Array.isArray(b.rules)) return sendJson(res, 400, { error: 'rules array required' })
        return sendJson(res, 200, saveRules(b))
      }
    }

    if (parts[0] === 'scouting') {
      const ownerTeam = workspaceTeam(access, q.get('workspaceTeam'))
      if (method === 'GET') {
        if (!q.get('sku')) return sendJson(res, 400, { error: 'Event SKU required' })
        return sendJson(res, 200, { records: db.listWorkspaceScouting(ownerTeam, q.get('sku')) })
      }
      if (method === 'POST') {
        const b = await body(req), opponent = normalizeTeam(b.team)
        if (!b.sku || !TEAM_NUMBER.test(opponent) || !b.data || typeof b.data !== 'object' || Array.isArray(b.data)) return sendJson(res, 400, { error: 'Event SKU, valid opponent and scouting object required' })
        db.setWorkspaceScouting(ownerTeam, b.sku, opponent, b.data)
        invalidate(b.sku)
        return sendJson(res, 200, { ok: true })
      }
    }

    if (parts[0] === 'score-events') {
      if (method === 'GET') {
        const key = q.get('key')
        if (!key) return sendJson(res, 400, { error: 'key required' })
        return sendJson(res, 200, { events: db.listScoreEvents(key) })
      }
      if (method === 'POST') {
        const b = await body(req)
        if (!b.key) return sendJson(res, 400, { error: 'key required' })
        const id = db.addScoreEvent(b.key, {
          t_s: num(b.t_s) ?? 0,
          alliance: b.alliance,
          points: num(b.points) ?? 1,
          note: b.note,
          source: b.source || 'manual'
        })
        return sendJson(res, 200, { id })
      }
      if (method === 'DELETE' && parts[1]) {
        db.removeScoreEvent(Number(parts[1]))
        return sendJson(res, 200, { ok: true })
      }
    }

    if (parts[0] === 'match' && method === 'POST') {
      const b = await body(req)
      if (!b.key) return sendJson(res, 400, { error: 'key required' })
      db.setMatchMedia(b.key, { video_id: b.video_id ?? null, offset_s: b.offset_s ?? 0, seek_s: b.seek_s ?? null, confidence: 1, source: 'manual' })
      invalidate(String(b.key).split('::')[0])
      return sendJson(res, 200, { ok: true })
    }

    if (parts[0] === 'video' && method === 'DELETE' && parts[1]) {
      db.removeVideo(Number(parts[1]))
      invalidate()
      return sendJson(res, 200, { ok: true })
    }

    if (parts[0] !== 'events' || !parts[1]) return sendJson(res, 404, { error: 'not found' })

    const sku = decodeURIComponent(parts[1])
    const sub = parts[2]

    if (!sub) {
      if (method === 'DELETE') {
        db.deleteEvent(sku)
        invalidate(sku)
        return sendJson(res, 200, { ok: true })
      }
      const ev = db.getEvent(sku)
      if (!ev) return sendJson(res, 404, { error: 'unknown event' })
      return sendJson(res, 200, { event: ev })
    }

    if ((sub === 'scenarios' || sub === 'alliance-context') && method === 'GET') {
      const ownerTeam = workspaceTeam(access, q.get('workspaceTeam') || q.get('team'))
      res.setHeader('cache-control', 'private, no-store')
      return sendJson(res, 200, tournamentSnapshot(sku, ownerTeam, q.get('division')))
    }
    if (sub === 'intelligence' && method === 'GET') {
      if (!db.getEvent(sku)) return sendJson(res, 404, { error: 'Open this event from Events first.' })
      const selectedTeam = access.kind === 'team' ? access.team : normalizeTeam(q.get('team'))
      const roster = db.getTeams(sku)
      const matches = matchList(sku) || []
      const profiles = {}
      // Reviewing posted matches needs no roster-wide upstream history requests.
      const missing = q.get('mode') === 'reviews' ? [] : roster.filter(t => !matches.some(m => m.scored && [...m.red, ...m.blue].includes(t.number))).slice(0, 24)
      let cursor = 0
      await Promise.all(Array.from({ length: Math.min(4, missing.length) }, async () => {
        while (cursor < missing.length) {
          const row = missing[cursor++]
          try { profiles[row.number] = await teamHistory(row.number, { token: authToken, seasonId: q.get('season') }) }
          catch (error) { profiles[row.number] = { error: error.message } }
        }
      }))
      return sendJson(res, 200, buildEventIntelligence({ roster, matches, team: selectedTeam, profiles }))
    }
    if (sub === 'tables' && method === 'GET') {
      if (!db.getEvent(sku)) return sendJson(res, 404, { error: 'Open this event from Events first.' })
      const ratings = analysis(sku)?.ratings.list || []
      const rankings = db.getRankings(sku).map(row => ({ ...ratings.find(t => t.team === row.team), ...row }))
      const skillTeams = new Map()
      for (const row of db.getSkills(sku)) {
        const item = skillTeams.get(row.team) || { team: row.team, driver: null, prog: null, value: null }
        if (Number(row.type) === 0) item.driver = row.score
        else if (Number(row.type) === 1) item.prog = row.score
        else item.value = row.score
        skillTeams.set(row.team, item)
      }
      const skills = [...skillTeams.values()].map(row => ({ ...row, value: row.value ?? ((row.driver ?? 0) + (row.prog ?? 0)) }))
      return sendJson(res, 200, { rankings, skills })
    }
    if (sub === 'summary' && method === 'GET') {
      const s = summary(sku)
      if (!s) return sendJson(res, 404, { error: 'unknown event' })
      return sendJson(res, 200, s)
    }
    if (sub === 'matches' && method === 'GET') {
      const list = matchList(sku)
      if (!list) return sendJson(res, 404, { error: 'unknown event' })
      return sendJson(res, 200, { matches: list })
    }
    if (sub === 'match' && method === 'GET') {
      const d = matchDetail(sku, q.get('key'))
      if (!d) return sendJson(res, 404, { error: 'unknown match' })
      return sendJson(res, 200, d)
    }
    if (sub === 'team' && method === 'GET') {
      const v = teamView(sku, q.get('team'), q.get('vs'))
      if (!v) return sendJson(res, 404, { error: 'unknown team' })
      return sendJson(res, 200, v)
    }
    if (sub === 'opponent' && method === 'GET') {
      // Deep opponent sheet: event results when they exist, the team's season when they do not.
      const v = await opponentView(
        sku,
        String(q.get('team') || '').trim().toUpperCase(),
        q.get('own') ? String(q.get('own')).trim().toUpperCase() : null,
        { token: clientToken }
      )
      if (!v) return sendJson(res, 404, { error: 'unknown team' })
      return sendJson(res, 200, v)
    }
    if (sub === 'refresh' && method === 'POST') {
      // Pull the tournament again as it runs, without losing video links or alignments.
      const existing = db.getEvent(sku)
      if (!existing) return sendJson(res, 404, { error: 'unknown event' })
      if (!authToken) {
        return sendJson(res, 400, {
          error: `syncing ${sku} needs a RobotEvents token`,
          hint: 'Add your own key in the sidebar (it stays in your browser), or set ROBOTEVENTS_TOKEN on the server.',
          tokenRequired: true
        })
      }
      const b = await body(req)
      const team = String(b.team || q.get('team') || '').trim().toUpperCase() || null
      const startT = Date.parse(existing.start_date || '')
      const ahead = !Number.isNaN(startT) && startT > Date.now() + 86400000
      let bundle
      try {
        bundle = await new RobotEvents(authToken).fetchEventBundle(sku, ahead ? { rosterOnly: true } : { team })
      } catch (e) {
        return sendJson(res, 502, { error: e.message })
      }
      const kept = db.refreshEventBundle(bundle)
      invalidate(sku)
      const scored = bundle.matches.filter((m) => (m.red_score ?? m.redscore) != null && (m.blue_score ?? m.bluescore) != null).length
      return sendJson(res, 200, {
        ok: true,
        sku,
        teams: bundle.teams.length,
        matches: bundle.matches.length,
        scored,
        upcoming: ahead,
        videos: kept.videos,
        aligned: kept.aligned,
        fetchedAt: new Date().toISOString()
      })
    }
    if (sub === 'onsite' && method === 'GET') {
      const v = onsiteView(sku, String(q.get('team') || '').trim().toUpperCase())
      if (!v) return sendJson(res, 404, { error: 'unknown team at this event' })
      return sendJson(res, 200, v)
    }
    if (sub === 'sim' && method === 'GET') {
      // Conceptual mode reads each team's season history, which needs the request's key.
      const v = await simulateView(sku, String(q.get('team') || '').trim().toUpperCase(), { token: clientToken })
      if (!v) return sendJson(res, 404, { error: 'unknown team at this event' })
      return sendJson(res, 200, v)
    }
    if (sub === 'meta' && method === 'GET') {
      const v = metaView(sku)
      if (!v) return sendJson(res, 404, { error: 'unknown event' })
      return sendJson(res, 200, v)
    }
    if (sub === 'recordings' && method === 'GET') return sendJson(res, 200, eventRecordings(sku))
    if (sub === 'videos') {
      if (method === 'GET') return sendJson(res, 200, { videos: db.listVideos(sku) })
      if (method === 'POST') {
        const b = await body(req)
        const id = youtubeId(b.youtube_id || b.url)
        if (!id) return sendJson(res, 400, { error: 'could not read a YouTube video id from that value' })
        if (b.duration_s != null && (!Number.isFinite(Number(b.duration_s)) || Number(b.duration_s) <= 0 || Number(b.duration_s) > 7 * 86400)) return sendJson(res, 400, { error: 'Video duration must be between zero and seven days' })
        const videoId = db.addVideo(sku, {
          youtube_id: id,
          label: b.label || null,
          stream_start: b.stream_start || null,
          duration_s: num(b.duration_s),
          field: b.field || null,
          notes: b.notes || null
        })
        invalidate(sku)
        return sendJson(res, 200, { id: videoId, youtube_id: id })
      }
    }
    if (sub === 'align' && method === 'POST') {
      const b = await body(req)
      const result = alignEvent(sku, b.offsets || {})
      return sendJson(res, 200, result)
    }
    if (sub === 'report' && method === 'GET') {
      const ev = db.getEvent(sku)
      if (!ev) return sendJson(res, 404, { error: 'unknown event' })
      const team = q.get('team')
      if (team) {
        const tv = teamView(sku, team)
        if (!tv) return sendJson(res, 404, { error: 'unknown team' })
        return sendText(res, 200, teamReport({ teamView: tv, event: ev }), 'text/markdown; charset=utf-8')
      }
      const s = summary(sku)
      if (!s) return sendJson(res, 404, { error: 'unknown event' })
      const meta = metaView(sku)
      return sendText(res, 200, eventReport({ event: ev, summary: s, meta }), 'text/markdown; charset=utf-8')
    }

    return sendJson(res, 404, { error: 'not found' })
  } catch (err) {
    const status = err.status || 500
    if (status >= 500) console.error(`[api] ${req.method} ${url.pathname} → ${err.message}`)
    // Machine-readable codes and hints let the UI explain a refusal without guessing, while
    // never exposing whether a credential exists or was close.
    return sendJson(res, status, { error: err.message, ...(err.code ? { code: err.code } : {}), ...(err.hint ? { hint: err.hint } : {}) })
  }
}
