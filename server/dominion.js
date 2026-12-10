import { createHash } from 'node:crypto'
import * as db from './db.js'
import { buildRatings, teamsOf, isScored } from './engine/ratings.js'
import { getSeason, listSeasons } from './season-registry.js'
import { tournamentRules } from '../shared/dominion/rules.js'
import { importOfficialEliminations } from '../shared/dominion/official.js'
import { reconcileOfficial } from '../shared/dominion/standings.js'
export function normalizeTournamentMatch(m) {
  const sides = teamsOf(m), details = m.score_details || {}, participants = Object.values(details).flatMap(s => s?._participation || [])
  const all = [...sides.red,...sides.blue]
  const participationKnown = all.length === participants.length && all.every(t => participants.some(p => p.team === t && typeof p.surrogate === 'boolean' && typeof p.disqualified === 'boolean'))
  const awp = Object.fromEntries(['red','blue'].map(side => [side, typeof details[side]?.autonomous_win_point === 'boolean' ? details[side].autonomous_win_point : null]))
  let autoWinner = null
  if (typeof details.red?.autonomous_bonus === 'boolean' && typeof details.blue?.autonomous_bonus === 'boolean') autoWinner = details.red.autonomous_bonus && details.blue.autonomous_bonus ? 'tie' : details.red.autonomous_bonus ? 'red' : details.blue.autonomous_bonus ? 'blue' : 'none'
  return { key: m.match_key, division: m.division, round: m.round, instance: m.instance, matchnum: m.matchnum, scheduled: m.scheduled, field: m.field, ...sides, redScore: m.red_score, blueScore: m.blue_score, completed: isScored(m), participationKnown,
    surrogates: participants.filter(p => p.surrogate).map(p => p.team), disqualified: participants.filter(p => p.disqualified).map(p => p.team), awp, autoWinner }
}
export function tournamentSnapshot(sku, team, division = null) {
  const event = db.getEvent(sku)
  if (!event) throw Object.assign(new Error('Open this event from Events first'), { status: 404 })
  let raw = {}; try { raw = JSON.parse(event.raw || '{}') } catch {}
  const season = getSeason(raw.seasonId) || listSeasons().find(s => s.name === event.season) || null
  const all = db.getMatches(sku), qualificationDivisions = [...new Set(all.filter(m => m.round === 2).map(m => m.division))]
  const divisions = qualificationDivisions.length ? qualificationDivisions : [...new Set(all.map(m => m.division))]
  const mine = divisions.filter(d => all.some(m => m.division === d && [...teamsOf(m).red,...teamsOf(m).blue].includes(team)))
  const selected = division || (mine.length === 1 ? mine[0] : divisions.length === 1 ? divisions[0] : null)
  const matches = all.filter(m => m.round === 2 && m.division === selected).map(normalizeTournamentMatch)
  const teams = [...new Set(matches.flatMap(m => [...m.red,...m.blue]))].sort()
  const rankings = db.getRankings(sku).filter(r => r.division === selected)
  const rules = tournamentRules(season, event.start_date)
  const blockers = []
  if (!season) blockers.push('This event has no registered season identity. Synchronize season metadata.')
  if (!rules) blockers.push('No reviewed tournament ranking adapter covers this season and event date. Official standings and schedules remain available.')
  if (!selected && divisions.length > 1) blockers.push('Select a division. Forecasts cannot combine independent divisions.')
  if (raw._intake?.truncated) blockers.push('The upstream schedule was truncated. Import a complete division before forecasting.')
  if (matches.some(m => !m.participationKnown)) blockers.push('Surrogate and disqualification metadata is incomplete. Synchronize the official schedule.')
  if (!matches.length) blockers.push('No published qualification schedule is available. No schedule has been fabricated.')
  if (!raw.eventType || !/^tournament$/i.test(raw.eventType)) blockers.push(/league/i.test(raw.eventType || '') ? 'League participation thresholds require a reviewed league adapter.' : 'The official tournament event format is unverified; no league or special-event rules have been assumed.')
  if (teams.length < 4 || teams.length > 256) blockers.push('The forecast supports 4–256 teams per division.')
  let base = null
  if (rules && matches.length) try { base = reconcileOfficial(teams, matches, rankings, rules) } catch (e) { blockers.push(e.message) }
  const completed = all.filter(m => m.round === 2 && m.division === selected && isScored(m))
  const ratings = buildRatings({ sku, matches: completed, teams: teams.map(number => ({ number })) })
  if (!completed.length) blockers.push('No completed qualification scores support an event strength model yet. Pre-tournament priors need reviewed historical input.')
  const awpCounts = base?.rows.reduce((a,s) => ({ success: a.success + Math.max(0,s.wp - rules.win*s.wins-rules.tie*s.ties), n: a.n+s.played }), {success:0,n:0})
  const eventAwp = awpCounts ? (1+awpCounts.success)/(2+awpCounts.n) : .5
  const profiles = Object.fromEntries(teams.map(t => {
    const p = ratings.teams.get(t), n = p?.matches || 0, spread = Math.max(ratings.sigmaMargin / 2, p?.sdPoints || 0, 1)
    return [t, { mean: p?.mu ?? ratings.eventMean, uncertainty: spread / Math.sqrt(n+2.5), variation: spread, observations: n, awp: eventAwp, source: n ? 'Regularized event OPR contribution model' : 'Event population prior; no individual matches', confidence: n >= 10 ? 'limited' : 'low' }]
  }))
  const syncedAt = raw._provenance?.fetched_at || null
  const snapshot = { sku, team, event: { name: event.name, season: event.season, seasonId: season?.id || null }, division: selected, divisions, teams, matches, allMatches: all.map(normalizeTournamentMatch), roster: db.getTeams(sku).map(t => ({number:t.number,name:t.name})), skills: db.getSkills(sku), rankings, rules, base: base?.rows || null, rankingBasis: base?.basis || null, profiles,
    syncedAt, stale: !syncedAt || Date.now()-Date.parse(syncedAt) > 120000, blockers, ready: !blockers.length, officialOrder: [...rankings].sort((a,b) => a.rank-b.rank).map(r => r.team),
    publishedEliminations: importOfficialEliminations(all.filter(m => m.division === selected).map(normalizeTournamentMatch)),
    eliminationBlocker: all.some(m => m.round > 2 && m.division === selected) ? 'Published elimination matches replace hypothetical drafting below. Alliance seeds, acceptance order and complete bracket constraints are not supplied by the current upstream match schema; championship forecasts remain unavailable.' : null,
    confidence: 'experimental; historical calibration unavailable', autoPrior: { red: 1/3, blue: 1/3, tie: 1/3 } }
  // Hash contains only public event state. Private assumptions are cached only in session-scoped UI memory.
  const {syncedAt: _syncedAt, stale: _stale, ...analyticalState} = snapshot
  snapshot.stateHash = createHash('sha256').update(JSON.stringify(analyticalState)).digest('hex')
  return snapshot
}
