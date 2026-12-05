// Season gate.
//
// Upstream discovery feeds the persistent registry. Explicit selected seasons support
// historical queries; authorization continues to use the independent active-season policy.
import { RobotEvents, robotEventsToken } from './ingest/robotevents.js'
import { getSeason, listSeasons, registerSeasons, seasonSummary } from './season-registry.js'

const CACHE_MS = 6 * 60 * 60 * 1000
let cache = { at: 0, season: null }

export async function discoverSeasons({ token = robotEventsToken(), refresh = false } = {}) {
  const existing = listSeasons()
  if (!token) return { seasons: existing, stale: true, status: 'credentials-required' }
  const latestSync = Math.max(0, ...existing.map(s => Date.parse(s.syncedAt) || 0))
  if (!refresh && existing.length && Date.now() - latestSync < CACHE_MS) return { seasons: existing, stale: false, status: 'cached' }
  // Request-specific credentials must not consume another caller's in-flight credential partition.
  const client = new RobotEvents(token)
  try {
    const rows = await client.paged('/seasons', {}, 20)
    return { seasons: registerSeasons(rows), stale: false, status: 'synchronized' }
  } catch (error) {
    return { seasons: existing, stale: true, status: error.code || 'upstream-unavailable', httpStatus: error.status || null }
  }
}

export async function selectedSeason(id, { token = robotEventsToken() } = {}) {
  if (!id) return currentSeason({ token })
  let season = getSeason(id)
  if (!season) { await discoverSeasons({ token }); season = getSeason(id) }
  if (!season) throw Object.assign(new Error('Selected season is unavailable or unverified. Refresh season discovery.'), { status: 404 })
  return season
}

/** VEX seasons turn over in the spring, so this fallback window is always the live one. */
export function derivedSeason(now = new Date()) {
  const y = now.getUTCMonth() >= 4 ? now.getUTCFullYear() : now.getUTCFullYear() - 1
  return {
    id: null,
    name: `${y}-${String(y + 1).slice(2)} season`,
    start: `${y}-05-01`,
    end: `${y + 1}-04-30`,
    source: 'derived from today'
  }
}

export async function currentSeason({ refresh = false, token: requestToken = null } = {}) {
  // A key supplied for this request must also resolve the season. Otherwise a stale deployment
  // key makes a valid browser key see an empty season-wide schedule.
  const token = requestToken || robotEventsToken()
  if (!token) return cache.season || seasonSummary().activeCompetition || derivedSeason()
  if (!requestToken && !refresh && cache.season && Date.now() - cache.at < CACHE_MS) return cache.season
  try {
    // Two facts about this payload, both learned the hard way: `program[]` takes numeric ids
    // (a code answers 422), and seasons carry no `current` flag. So V5 is matched by program
    // code and the live season is the latest one that has already started.
    const result = await discoverSeasons({ token, refresh })
    const pick = seasonSummary(result.seasons).activeCompetition
    const season = pick
      ? { ...pick, stale: result.stale, source: 'robotevents' }
      : derivedSeason()
    if (!requestToken) cache = { at: Date.now(), season }
    return season
  } catch {
    return cache.season || derivedSeason()
  }
}

/** True when a date falls inside the season window. Unknown dates are not rejected. */
export function inSeason(season, dateish) {
  const t = Date.parse(dateish || '')
  if (!season) return true
  const a = Date.parse(season.start || '')
  if (Number.isNaN(t) || Number.isNaN(a)) return true
  // The API's `end` closes the game launch window (late December), not the competitive one:
  // V5 events keep running into the following spring. Allow a year from the start so a
  // February regional is not called "last season".
  return t >= a - 7 * 86400000 && t <= a + 372 * 86400000
}

const V5_CODES = new Set(['V5RC', 'VRC'])

/** Reject a valid event from a different VEX program (IQ, U, AI), naming it. */
export function programMismatch(event) {
  const code = String(event?.program?.code || '').toUpperCase()
  if (!code || V5_CODES.has(code)) return null
  return `that is a ${event.program?.name || code} event; this build only analyses VEX V5 Robotics Competition High School`
}

/** Reject a cross-season result rather than blending it into the selected context. */
export function seasonMismatch(season, event) {
  if (!season || !event) return null
  if (event.seasonId != null && season.id != null) {
    return Number(event.seasonId) === Number(season.id)
      ? null
      : `that event is from ${event.seasonName || 'a different season'}; select its season instead of ${season.name}`
  }
  if (inSeason(season, event.start)) return null
  return `that event ran ${String(event.start || '').slice(0, 10) || 'in a different season'}; select its season instead of ${season.name}`
}

/** Small name scorer, so a half-typed competition name still finds the event. */
const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const STOPWORDS = new Set(['the', 'of', 'for', 'and', 'vex', 'robotics', 'competition', 'vrc', 'v5rc', 'high', 'school', 'hs'])

export function nameScore(query, name) {
  const q = norm(query)
  const n = norm(name)
  if (!q) return 60
  if (n === q) return 100
  const contains = n.includes(q)
  const tokens = q.split(' ').filter((t) => t.length > 1 && !STOPWORDS.has(t))
  if (!tokens.length) return contains ? 60 : 25
  let hit = 0
  for (const t of tokens) if (n.includes(t)) hit++
  return (hit / tokens.length) * 70 + (contains ? 25 : 0)
}
