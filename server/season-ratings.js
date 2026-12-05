import { createHash } from 'node:crypto'
import { all } from './db.js'
import { runElo, teamsOf } from './engine/ratings.js'

export const SEASON_RATING_VERSION = 'archive-elo-1'
const cache = new Map()
const mean = values => values.length ? values.reduce((s, x) => s + x, 0) / values.length : null
const quantile = (values, p) => { const a = [...values].sort((a, b) => a - b); return a.length ? a[Math.floor((a.length - 1) * p)] : null }

export function buildSeasonRatings(input, identities = [], seasonId = null) {
  const seen = new Set()
  const scored = input.filter(m => {
    if (!m.match_key || seen.has(m.match_key) || m.red_score == null || m.blue_score == null || !Number.isFinite(m.red_score) || !Number.isFinite(m.blue_score) || !Number.isFinite(Date.parse(m.scheduled))) return false
    const a = teamsOf(m)
    if (a.red.length !== 2 || a.blue.length !== 2 || new Set([...a.red, ...a.blue]).size !== 4) return false
    seen.add(m.match_key); return true
  })
  const numbers = [...new Set(scored.flatMap(m => { const a = teamsOf(m); return [...a.red, ...a.blue] }))].sort()
  // Reuse the established Elo implementation; each season begins from independent priors.
  const elo = runElo(scored, numbers)
  const records = new Map(numbers.map(t => [t, { margins: [], wins: 0, losses: 0, ties: 0 }]))
  for (const match of scored) {
    const alliance = teamsOf(match)
    for (const [side, teams] of Object.entries(alliance)) for (const team of teams) {
      const margin = side === 'red' ? match.red_score - match.blue_score : match.blue_score - match.red_score
      const record = records.get(team); record.margins.push(margin)
      if (margin > 0) record.wins++; else if (margin < 0) record.losses++; else record.ties++
    }
  }
  const identityByTeam = new Map()
  for (const identity of identities) if (!identityByTeam.has(identity.number)) identityByTeam.set(identity.number, identity)
  const teams = numbers.map(team => {
    const record = records.get(team), margins = record.margins
    const identity = identityByTeam.get(team)
    return { team, name: identity?.name || null, region: identity?.region || null, country: identity?.country || null, grade: identity?.grade || null,
      elo: Math.round(elo.ratings.get(team)), uncertainty: null, matches: margins.length, wins: record.wins, losses: record.losses, ties: record.ties,
      meanMargin: mean(margins), seasonId, modelVersion: SEASON_RATING_VERSION }
  }).sort((a, b) => b.elo - a.elo || a.team.localeCompare(b.team))
  const ranks = new Map()
  teams.forEach((team, i) => { if (!ranks.has(team.elo)) ranks.set(team.elo, i + 1); team.archiveRank = ranks.get(team.elo); team.percentile = teams.length ? 100 * (teams.length - team.archiveRank) / teams.length : null })
  const samples = scored.filter(m => m.red_score !== m.blue_score).map(m => ({ p: elo.pre.get(m.match_key)?.p, y: Number(m.red_score > m.blue_score) })).filter(s => s.p != null)
  const brier = mean(samples.map(s => (s.p - s.y) ** 2))
  const regions = [...new Set(teams.map(t => t.region).filter(Boolean))].map(region => {
    const rows = teams.filter(t => t.region === region)
    return { region, teams: rows.length, medianElo: rows.length >= 5 ? quantile(rows.map(t => t.elo), 0.5) : null, upperQuartileElo: rows.length >= 5 ? quantile(rows.map(t => t.elo), 0.75) : null, confidence: 'limited archive; interregional connectivity not established' }
  })
  return { teams, regions, seasonId, modelVersion: SEASON_RATING_VERSION, acceptedMatches: scored.length, excludedMatches: input.length - scored.length,
    backtest: { type: 'chronological pre-match replay on archived records', matches: samples.length, brier, baselineBrier: samples.length ? 0.25 : null, logLoss: mean(samples.map(s => -(s.y * Math.log(Math.max(1e-9, s.p)) + (1 - s.y) * Math.log(Math.max(1e-9, 1 - s.p))))),
      limitations: 'Binary validation excludes ties. Dataset coverage, corrected-result publication times, disqualifications and surrogates are not fully represented. Not an out-of-season generalization claim.' },
    coverage: 'Imported V5RC events only; not global rankings. Missing chronological timestamps are excluded. Elo uncertainty is unavailable; this is not TrueSkill.', generatedAt: new Date().toISOString() }
}

export function seasonRatings(season) {
  const rows = all('SELECT m.* FROM matches m JOIN events e ON e.sku=m.sku WHERE e.season=? AND e.program IN (?,?) ORDER BY m.scheduled,m.match_key', season.name, 'VRC', 'V5RC')
  const identities = all('SELECT t.*,e.start_date FROM teams t JOIN events e ON e.sku=t.sku WHERE e.season=? AND e.program IN (?,?) ORDER BY e.start_date DESC', season.name, 'VRC', 'V5RC')
  const hash = createHash('sha256').update(JSON.stringify([rows, identities])).digest('hex')
  const key = String(season.id), previous = cache.get(key)
  if (previous?.hash === hash) return previous.value
  const value = buildSeasonRatings(rows, identities, season.id)
  cache.set(key, { hash, value })
  if (cache.size > 8) cache.delete(cache.keys().next().value)
  return value
}
