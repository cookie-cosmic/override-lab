import { validateTournamentRules } from './rules.js'
export const finite = n => typeof n === 'number' && Number.isFinite(n)
export const emptyStanding = team => ({ team, played: 0, wins: 0, losses: 0, ties: 0, wp: 0, ap: 0, sp: 0, highest: 0, secondHighest: 0 })
const validScore = n => finite(n) && Number.isInteger(n) && n >= 0 && n <= 100000
export function validateOutcome(out, rules) {
  if (!out || !validScore(out.redScore) || !validScore(out.blueScore)) throw new Error('Scores must be nonnegative whole numbers within the computational limit')
  if (out.redScore === out.blueScore && !rules.allowTie) throw new Error('Ties are not permitted')
  if (!['red', 'blue', 'tie', 'none'].includes(out.autoWinner)) throw new Error('Autonomous bonus result is unknown')
  for (const side of ['red', 'blue']) if (typeof out.awp?.[side] !== 'boolean') throw new Error('Autonomous win point result is unknown')
  return out
}
export function applyOutcome(rows, match, out, rules) {
  validateOutcome(out, rules)
  const dq = new Set(match.disqualified || []), surrogate = new Set(match.surrogates || [])
  for (const side of ['red', 'blue']) {
    const other = side === 'red' ? 'blue' : 'red'
    const score = out[`${side}Score`], opponent = out[`${other}Score`]
    const allDq = match[other].every(t => dq.has(t))
    const sp = allDq ? score : Math.min(score, opponent)
    for (const team of match[side]) {
      if (surrogate.has(team)) continue
      const s = rows.get(team)
      if (!s) throw new Error('Match references an unknown team')
      s.played++
      if (dq.has(team)) { s.losses++; continue }
      const winner = score > opponent
      const tied = score === opponent
      s.wins += Number(winner); s.ties += Number(tied); s.losses += Number(!winner && !tied)
      s.wp += (winner ? rules.win : tied ? rules.tie : rules.loss) + (out.awp[side] ? rules.awp : 0)
      s.ap += out.autoWinner === side ? rules.apWin : out.autoWinner === 'tie' ? rules.apTie : 0
      s.sp += sp
      if (score >= s.highest) { s.secondHighest = s.highest; s.highest = score }
      else if (score > s.secondHighest) s.secondHighest = score
    }
  }
}
export function compareStanding(a, b) {
  const na = a.played || 1, nb = b.played || 1
  return b.wp / nb - a.wp / na || b.ap / nb - a.ap / na || b.sp / nb - a.sp / na || b.highest - a.highest || b.secondHighest - a.secondHighest || (a.draw || 0) - (b.draw || 0)
}
export function rankStandings(rows) { return [...rows.values()].sort(compareStanding).map((s, i) => ({ ...s, seed: i + 1 })) }
export function reconstructStandings(teams, matches, rules) {
  validateTournamentRules(rules)
  const rows = new Map(teams.map(t => [t, emptyStanding(t)]))
  for (const m of matches.filter(m => m.completed)) {
    if (!m.participationKnown) throw new Error('Completed match participation metadata is missing; sync official results')
    applyOutcome(rows, m, m, rules)
  }
  return rows
}
// RobotEvents has supplied both aggregate and average ranking columns in archives.
// Accept a basis only if the official match record and ranking order reconcile uniquely.
export function reconcileOfficial(teams, matches, rankings, rules, basis = null) {
  validateTournamentRules(rules)
  const rows = new Map(teams.map(t => [t, emptyStanding(t)])), unknown = new Map(teams.map(t => [t, { awp: 0, auto: 0 }]))
  for (const m of matches.filter(m => m.completed)) {
    if (!m.participationKnown) throw new Error('Completed match participation metadata is missing; sync official results')
    const missingAwp = ['red','blue'].some(side => typeof m.awp?.[side] !== 'boolean'), missingAuto = !['red','blue','tie','none'].includes(m.autoWinner)
    applyOutcome(rows, m, { ...m, awp: missingAwp ? { red: false, blue: false } : m.awp, autoWinner: missingAuto ? 'none' : m.autoWinner }, rules)
    for (const t of [...m.red,...m.blue].filter(t => !(m.surrogates || []).includes(t) && !(m.disqualified || []).includes(t))) {
      unknown.get(t).awp += Number(missingAwp); unknown.get(t).auto += Number(missingAuto)
    }
  }
  if (!rankings.length && matches.some(m => m.completed)) throw new Error('Official qualification standings are missing')
  if (!matches.some(m => m.completed) && !rankings.length) return { rows: [...rows.values()], basis: 'no completed matches' }
  if (rankings.length !== teams.length || new Set(rankings.map(r => r.team)).size !== teams.length) throw new Error('Official standings do not cover this division')
  const close = (a, b, tolerance = .011) => finite(a) && Math.abs(a - b) <= tolerance
  const gcd = (a,b) => b ? gcd(b,a%b) : a
  const apStep = gcd(rules.apWin,rules.apTie) || 1
  const wpStep = [rules.win,rules.tie,rules.loss,rules.awp].reduce(gcd,0) || 1
  const rounded = (value,step) => Math.round(value/step)*step
  const candidates = (basis ? [basis] : ['total', 'average']).filter(kind => [...rows.values()].every(s => {
    const official = rankings.find(r => r.team === s.team), u = unknown.get(s.team)
    const multiplier = kind === 'average' ? s.played || 1 : 1
    return official && ['wins', 'losses', 'ties'].every(k => official[k] === s[k]) && close(official.sp * multiplier, s.sp, .011 * multiplier) &&
      ['wp','ap'].every(k => { const value=official[k]*multiplier, step=k==='wp'?wpStep:apStep, nearest=rounded(value,step); return finite(official[k]) && close(value,nearest,.011*multiplier) && nearest >= s[k] && nearest <= s[k] + u[k === 'wp' ? 'awp' : 'auto'] * (k === 'wp' ? rules.awp : rules.apWin) })
  }))
  if (!candidates.length) throw new Error('Official standings and completed results disagree or lack ranking statistics; sync again')
  if (candidates.length > 1 && [...rows.values()].some(s => s.played > 1 && rankings.some(r => r.team === s.team && (r.wp || r.ap || r.sp)))) throw new Error('Official ranking column units are ambiguous; provider review required')
  const kind = candidates[0]
  for (const s of rows.values()) {
    const official = rankings.find(r => r.team === s.team), multiplier = kind === 'average' ? s.played || 1 : 1
    s.wp = rounded(official.wp * multiplier,wpStep); s.ap = rounded(official.ap * multiplier,apStep) // SP remains exactly reconstructed from fixed official scores
  }
  const ranked = rankStandings(rows), ordered = [...rankings].sort((a, b) => a.rank - b.rank)
  if (new Set(ordered.map(r => r.rank)).size !== teams.length) throw new Error('Official seeds are invalid')
  for (let i = 0; i < ranked.length; i++) {
    if (ordered[i].rank !== i + 1 || compareStanding(ranked[i], rows.get(ordered[i].team)) !== 0) throw new Error('Official seed order does not reconcile with the supported ranking rules')
  }
  return { rows: [...rows.values()], basis: kind, autonomousBasis: 'Official ranking aggregates; missing match breakdowns were not imputed' }
}
