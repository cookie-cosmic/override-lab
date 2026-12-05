import { all } from './db.js'
import { cachedHistory } from './history.js'
import { listSeasons } from './season-registry.js'

const finite = value => typeof value === 'number' && Number.isFinite(value)
export function percentile(value, population, { reverse = false } = {}) {
  const values = population.filter(finite)
  if (!finite(value) || values.length < 5) return null
  const below = values.filter(x => reverse ? x > value : x < value).length
  const tied = values.filter(x => x === value).length
  return Math.round(100 * (below + tied / 2) / values.length)
}
const recentForm = p => p?.form?.length >= 3 ? p.form.reduce((s, g) => s + (g.won ? 1 : g.tied ? 0.5 : 0), 0) / p.form.length : null
export function performanceShape(profile, cohort) {
  const specs = [
    ['allianceScore', 'Alliance scoring', p => p?.matches >= 5 ? p.avgScore : null, false, 'Mean published alliance score; not individual offensive contribution.'],
    ['record', 'Match record', p => p?.matches >= 5 ? p.winRate : null, false, 'Wins plus half ties divided by recorded matches; not schedule-adjusted.'],
    ['skills', 'Robot skills', p => p?.bestSkills ?? null, false, 'Best combined skills score in the selected season archive.'],
    ['consistency', 'Consistency', p => p?.matches >= 5 ? p.cv : null, true, 'Lower alliance-score coefficient of variation receives a higher percentile.'],
    ['margin', 'Alliance margin', p => p?.matches >= 5 ? p.avgMargin : null, false, 'Mean alliance score differential; not individual robot attribution.'],
    ['form', 'Recent form', recentForm, false, 'Wins plus half ties over the most recent recorded matches (at least three).']
  ]
  return specs.map(([id, label, read, reverse, definition]) => {
    const raw = read(profile), population = cohort.map(read).filter(finite)
    return { id, label, raw: finite(raw) ? raw : null, percentile: percentile(raw, population, { reverse }), cohortSize: population.length,
      confidence: population.length >= 30 && (profile?.matches || 0) >= 10 ? 'moderate' : 'low', definition,
      status: finite(raw) && population.length >= 5 ? 'available' : 'insufficient data' }
  })
}

export function deduplicateAwards(rows) {
  const awards = new Map()
  for (const row of rows) {
    if (typeof row.name !== 'string' || !row.name.trim()) continue
    const key = `${row.season}:${row.sku}:${row.team}:${row.name}`
    if (!awards.has(key)) awards.set(key, { key, name: row.name, team: row.team, event: row.event_name, sku: row.sku, season: row.season, date: row.start_date, source: row.provider || 'archive-unverified', verified: ['robotevents', 'vex-events'].includes(row.provider) })
  }
  return [...awards.values()].sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))
}

export function teamDossier(team, season) {
  const identities = all('SELECT t.*,e.start_date,e.season FROM teams t JOIN events e ON e.sku=t.sku WHERE t.number=? AND e.program IN (?,?) ORDER BY e.start_date DESC', team, 'VRC', 'V5RC')
  const identity = identities.find(row => row.season === season.name) || identities[0] || null
  const skillRows = all('SELECT s.*,e.start_date,e.name AS event_name FROM skills s JOIN events e ON e.sku=s.sku WHERE e.season=? AND e.program IN (?,?) AND s.score IS NOT NULL', season.name, 'VRC', 'V5RC')
  const skillsByTeam = new Map()
  for (const row of skillRows) { const key = `${row.team}:${row.type}`; skillsByTeam.set(key, Math.max(skillsByTeam.get(key) ?? -Infinity, row.score)) }
  const best = (number, type) => skillsByTeam.get(`${number}:${type}`) ?? null
  const profile = cachedHistory(team, season.id)
  const knownGrades = new Map()
  for (const row of all('SELECT t.number,t.grade FROM teams t JOIN events e ON e.sku=t.sku WHERE e.season=? AND e.program IN (?,?) ORDER BY e.start_date DESC', season.name, 'VRC', 'V5RC')) if (!knownGrades.has(row.number)) knownGrades.set(row.number, row.grade)
  const cohortGrade = identity?.season === season.name ? identity.grade : null
  const cohort = all('SELECT team,data,fetched_at FROM team_history WHERE season=? ORDER BY team LIMIT 1000', String(season.id)).flatMap(row => {
    if (!cohortGrade || knownGrades.get(row.team) !== cohortGrade) return []
    try {
      const p = JSON.parse(row.data)
      return p && String(p.seasonId) === String(season.id) && finite(p.matches) ? [{ ...p, bestSkills: best(row.team, 2) }] : []
    } catch { return [] }
  })
  const awardRows = all('SELECT a.name,a.team,a.sku,e.name AS event_name,e.season,e.start_date,CASE WHEN json_valid(e.raw) THEN json_extract(e.raw,\'$._provenance.provider\') END AS provider FROM awards a JOIN events e ON e.sku=a.sku WHERE a.team=? AND e.program IN (?,?)', team, 'VRC', 'V5RC')
  const seasons = listSeasons()
  const awards = deduplicateAwards(awardRows).map(a => ({ ...a, seasonId: seasons.find(s => s.name === a.season)?.id ?? null })), currentAwards = awards.filter(a => a.season === season.name)
  const verified = currentAwards.filter(a => a.verified)
  // Transparent highlight policy: most recent verified selected-season award only.
  const highlight = verified[0] ? { type: 'official-award', text: verified[0].name, event: verified[0].event, date: verified[0].date, policy: 'latest verified award in selected season' } : null
  return { team, season, identity: identity ? { number: team, name: identity.name, organization: identity.org, region: identity.region, country: identity.country, grade: identity.grade, sourceSeason: identity.season, registrationStatus: 'unknown' } : null,
    snapshot: profile ? { ...profile, registrationStatus: 'unknown' } : null,
    skills: { combined: best(team, 2), driver: best(team, 0), autonomous: best(team, 1), worldRank: null, source: 'selected-season archived events only' },
    shape: performanceShape(profile ? { ...profile, bestSkills: best(team, 2) } : { bestSkills: best(team, 2) }, cohort),
    cohort: { label: cohortGrade ? `Locally cached ${cohortGrade} V5RC team histories in the selected season; not a global ranking population` : 'Grade context unavailable; normalized cohort metrics are withheld', grade: cohortGrade, teams: cohort.length, limit: 1000 },
    awards, highlight, coverage: { complete: false, note: 'Awards, skills and identity cover imported event archives only. Missing records do not establish that a team has no awards or skills.' },
    updatedAt: profile?.fetchedAt || null, stale: !profile || Date.now() - Date.parse(profile.fetchedAt) > 6 * 3600000 }
}
