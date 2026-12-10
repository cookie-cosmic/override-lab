import { random, seedOf } from '../../src/strategy/random.js'
import { validateTournamentRules } from './rules.js'
import { finite, emptyStanding, applyOutcome, rankStandings } from './standings.js'
import { selectAlliances, runBracket, validateDraft } from './draft.js'
export const MODEL_VERSION = 'dominion-opr-latent-1'
export const PARAMETER_VERSION = 1
const sum = xs => xs.reduce((a, b) => a + b, 0)
const quantile = (hist, p) => { let c = 0; for (let i = 0; i < hist.length; i++) { c += hist[i]; if (c >= p) return i + 1 } return hist.length }
export function validateConfig(c) {
  validateTournamentRules(c.rules)
  if (!Array.isArray(c.teams) || c.teams.length < 4 || c.teams.length > 256 || new Set(c.teams).size !== c.teams.length) throw new Error('Use 4–256 distinct teams in one division')
  if (!Array.isArray(c.matches) || !c.matches.length || c.matches.length > 3000) throw new Error('A complete published or explicitly hypothetical qualification schedule is required')
  if (!Number.isSafeInteger(c.seed) || !Number.isInteger(c.trials) || c.trials < 100 || c.trials > 50000) throw new Error('Use an integer seed and 100–50,000 trials')
  if (!Number.isInteger(c.target) || c.target < 1 || c.target > c.teams.length || !c.teams.includes(c.team)) throw new Error('Select a participating team and a valid target seed')
  const keys = new Set()
  for (const m of c.matches) {
    const participants = [...m.red, ...m.blue]
    if (!m.key || keys.has(m.key) || m.red.length !== 2 || m.blue.length !== 2 || new Set(participants).size !== 4 || participants.some(t => !c.teams.includes(t))) throw new Error('Invalid or duplicate qualification match')
    keys.add(m.key)
    if (m.completed && (!finite(m.redScore) || !finite(m.blueScore))) throw new Error('Completed match scores are missing')
  }
  if (!Array.isArray(c.base) || c.base.length !== c.teams.length || new Set(c.base.map(s => s.team)).size !== c.teams.length || c.base.some(s => !c.teams.includes(s.team) || ['played','wp','ap','sp','wins','losses','ties','highest','secondHighest'].some(k => !finite(s[k]) || s[k] < 0))) throw new Error('Reconciled official standings are required')
  for (const t of c.teams) {
    const p = c.profiles?.[t]
    if (!p || ['mean','uncertainty','variation'].some(k => !finite(p[k]) || p[k] < 0) || (p.awp != null && (!finite(p.awp) || p.awp < 0 || p.awp > 1))) throw new Error('Team strength priors are missing')
  }
  if (c.autoPrior && (!finite(c.autoPrior.red) || !finite(c.autoPrior.blue) || c.autoPrior.red < 0 || c.autoPrior.blue < 0 || c.autoPrior.red + c.autoPrior.blue > 1)) throw new Error('Invalid autonomous outcome prior')
  validateOverrides(c)
  validateDraft(c.draft?.locked || [], c.teams, Math.floor(c.teams.length / 2))
  return c
}
export function validateOverrides(c) {
  const used = new Set()
  for (const o of c.overrides || []) {
    const m = c.matches.find(m => m.key === o.key)
    if (!m || m.completed || used.has(o.key)) throw new Error('Overrides must address distinct remaining matches; official results are fixed')
    used.add(o.key)
    if (!['red','blue','tie','scores'].includes(o.outcome) || (o.outcome === 'tie' && !c.rules.allowTie)) throw new Error('Invalid forced result')
    if (o.outcome === 'scores' && [o.redScore, o.blueScore].some(s => !Number.isInteger(s) || s < 0 || s > 100000)) throw new Error('Invalid hypothetical scores')
    if (o.autoWinner != null && !['red','blue','tie','none'].includes(o.autoWinner)) throw new Error('Invalid autonomous result')
    if (o.awp != null && ['red','blue'].some(side => typeof o.awp[side] !== 'boolean')) throw new Error('Invalid AWP result')
  }
  for (const [t, a] of Object.entries(c.adjustments || {})) {
    if (!c.teams.includes(t) || (a.mean != null && (!finite(a.mean) || a.mean < 0 || a.mean > 100000)) || (a.consistency != null && (!finite(a.consistency) || a.consistency < 0 || a.consistency > 3)) || (a.awp != null && (!finite(a.awp) || a.awp < 0 || a.awp > 1)) || (a.unavailable != null && typeof a.unavailable !== 'boolean')) throw new Error('Invalid team strength assumption')
  }
}
function trialModel(c, trial) {
  const strengths = {}
  for (const t of c.teams) {
    const rng = random(seedOf(c.seed, 'team', trial, t)), p = c.profiles[t], a = c.adjustments?.[t] || {}
    strengths[t] = a.unavailable ? 0 : Math.max(0, (a.mean ?? p.mean) + rng.normal() * p.uncertainty)
  }
  const sample = m => {
    const rng = random(seedOf(c.seed, 'match', trial, m.key))
    const out = { autoWinner: ['red','blue','tie'][Math.floor(rng.uniform() * 3)], awp: {} }
    for (const side of ['red','blue']) {
      // OPR shares are additive statistical contributions, never robot mechanisms.
      const mean = sum(m[side].map(t => strengths[t]))
      const variance = sum(m[side].map(t => (c.profiles[t].variation * (c.adjustments?.[t]?.unavailable ? 0 : c.adjustments?.[t]?.consistency ?? 1)) ** 2))
      out[`${side}Score`] = Math.max(0, Math.round(mean + rng.normal() * Math.sqrt(variance)))
      const ps = m[side].map(t => c.adjustments?.[t]?.awp ?? c.profiles[t].awp ?? .5)
      out.awp[side] = rng.uniform() < sum(ps) / ps.length
    }
    // Event-level autonomous outcome prior; no route or success inference from final scores.
    if (c.autoPrior) {
      const u = rng.uniform(), p = c.autoPrior
      out.autoWinner = u < p.red ? 'red' : u < p.red + p.blue ? 'blue' : 'tie'
    }
    const o = (c.overrides || []).find(o => o.key === m.key)
    if (o) {
      if (o.outcome === 'scores') { out.redScore = o.redScore; out.blueScore = o.blueScore }
      if (o.outcome === 'tie') out.blueScore = out.redScore
      if (o.outcome === 'red' && out.redScore <= out.blueScore) [out.redScore, out.blueScore] = [Math.max(out.redScore, out.blueScore) + 1, Math.min(out.redScore, out.blueScore)]
      if (o.outcome === 'blue' && out.blueScore <= out.redScore) [out.blueScore, out.redScore] = [Math.max(out.redScore, out.blueScore) + 1, Math.min(out.redScore, out.blueScore)]
      if (o.autoWinner) out.autoWinner = o.autoWinner
      if (o.awp) out.awp = o.awp
    }
    return out
  }
  return { strengths, sample }
}
export function tournamentTrial(c, trial) {
  const model = trialModel(c, trial)
  const rows = new Map(c.base.map(s => [s.team, { ...emptyStanding(s.team), ...s, draw: random(seedOf(c.seed, 'draw', trial, s.team)).uniform() }]))
  const outcomes = []
  for (const m of c.matches) {
    if (m.completed) { outcomes.push({ key: m.key, redScore: m.redScore, blueScore: m.blueScore, official: true }); continue }
    const out = model.sample(m); applyOutcome(rows, m, out, c.rules); outcomes.push({ key: m.key, ...out })
  }
  const standings = rankStandings(rows)
  // If no qualifications remain, the published electronic draw is authoritative.
  if (c.matches.every(m => m.completed) && c.officialOrder?.length === c.teams.length) {
    standings.sort((a, b) => c.officialOrder.indexOf(a.team) - c.officialOrder.indexOf(b.team)); standings.forEach((s, i) => { s.seed = i + 1 })
  }
  const alliances = c.elimination ? selectAlliances(standings, model.strengths, { seed: c.seed, trial, ...c.draft }) : []
  const bracket = c.elimination ? runBracket(alliances, model.sample, { finalsBestOf: c.finalsBestOf, official: c.officialEliminations || [] }) : null
  return { standings, outcomes, alliances, bracket }
}
export async function simulateTournament(config, progress = () => {}, cancelled = () => false) {
  const c = validateConfig(config), started = Date.now()
  const totals = new Map(c.teams.map(t => [t, { team: t, distribution: new Array(c.teams.length).fill(0), wins: 0, losses: 0, ties: 0, wp: 0, ap: 0, sp: 0, captain: 0, partner: 0, advancement: { quarterfinal: 0, semifinal: 0, finalist: 0, champion: 0, matches: 0 }, partners: {} }]))
  const matchTotals = new Map(c.matches.filter(m => !m.completed).map(m => [m.key, { key: m.key, red: 0, blue: 0, tie: 0 }]))
  let representative = null
  for (let trial = 0; trial < c.trials; trial++) {
    if (trial % 100 === 0) {
      if (cancelled()) throw new Error('Simulation cancelled')
      if (Date.now() - started > (c.timeoutMs || 120000)) throw new Error('Tournament computation budget exceeded')
      progress({ completed: trial, total: c.trials }); await new Promise(resolve => setTimeout(resolve, 0))
    }
    const out = tournamentTrial(c, trial)
    if (!trial) representative = { alliances: out.alliances, rounds: out.bracket?.rounds || [] }
    for (const s of out.standings) {
      const t = totals.get(s.team); t.distribution[s.seed - 1]++
      for (const k of ['wins','losses','ties','wp','ap','sp']) t[k] += s[k]
    }
    for (const m of out.outcomes.filter(m => !m.official)) matchTotals.get(m.key)[m.redScore > m.blueScore ? 'red' : m.blueScore > m.redScore ? 'blue' : 'tie']++
    for (const a of out.alliances) {
      totals.get(a.teams[0]).captain++; totals.get(a.teams[1]).partner++
      for (const t of a.teams) { const other = a.teams.find(x => x !== t); totals.get(t).partners[other] = (totals.get(t).partners[other] || 0) + 1 }
    }
    if (out.bracket) for (const [team, a] of Object.entries(out.bracket.advancement)) for (const k of Object.keys(totals.get(team).advancement)) totals.get(team).advancement[k] += a[k]
  }
  const teams = [...totals.values()].map(t => {
    for (const k of ['wins','losses','ties','wp','ap','sp','captain','partner']) t[k] /= c.trials
    t.distribution = t.distribution.map(n => n / c.trials)
    for (const k of Object.keys(t.advancement)) t.advancement[k] /= c.trials
    t.partners = Object.entries(t.partners).map(([team, n]) => ({ team, probability: n / c.trials })).sort((a,b) => b.probability - a.probability)
    const targetProbability = sum(t.distribution.slice(0, c.target))
    return { ...t, expectedSeed: sum(t.distribution.map((p, i) => p * (i + 1))), medianSeed: quantile(t.distribution, .5), modalSeed: t.distribution.indexOf(Math.max(...t.distribution)) + 1,
      interval: [quantile(t.distribution, .05), quantile(t.distribution, .95)], targetProbability, monteCarloSE: Math.sqrt(targetProbability * (1-targetProbability) / c.trials), thresholds: [1,4,8,16].filter(n => n <= c.teams.length).map(seed => ({ seed, probability: sum(t.distribution.slice(0, seed)) })) }
  }).sort((a, b) => a.expectedSeed - b.expectedSeed)
  progress({ completed: c.trials, total: c.trials })
  return { modelVersion: MODEL_VERSION, parameterVersion: PARAMETER_VERSION, rulesVersion: c.rules.version, seed: c.seed, trials: c.trials, target: c.target, teams, matches: [...matchTotals.values()].map(m => ({ ...m, red: m.red/c.trials, blue: m.blue/c.trials, tie: m.tie/c.trials })), representative, elapsedMs: Date.now()-started, evidence: c.modelBasis==='user-assumptions' ? 'Hypothetical user-entered contribution priors and generated schedule, with shared latent strengths and independent match variation. No measured capability or real-world calibration claim.' : 'Experimental OPR contribution model with shared latent strengths, independent match variation and explicit autonomous priors. Not historically calibrated.' }
}
export async function matchImportance(c, keys, progress = () => {}) {
  if (keys.length > 24 || new Set(keys).size !== keys.length) throw new Error('Analyze at most 24 distinct matches per request')
  const out = []
  for (const key of keys) {
    const base = { ...c, trials: Math.min(c.trials, 1000), overrides: (c.overrides || []).filter(o => o.key !== key) }
    const red = await simulateTournament({ ...base, overrides: [...base.overrides, { key, outcome: 'red' }] })
    const blue = await simulateTournament({ ...base, overrides: [...base.overrides, { key, outcome: 'blue' }] })
    const a = red.teams.find(t => t.team === c.team), b = blue.teams.find(t => t.team === c.team)
    out.push({ key, redTarget: a.targetProbability, blueTarget: b.targetProbability, swing: (a.targetProbability-b.targetProbability)*100, seedSwing: a.expectedSeed-b.expectedSeed, captainSwing: (a.captain-b.captain)*100, championshipSwing: (a.advancement.champion-b.advancement.champion)*100,
      // Conservative unpaired bound; pairing would generally reduce Monte Carlo error.
      errorPP: 1.96 * Math.sqrt(a.monteCarloSE**2 + b.monteCarloSE**2)*100, trialsPerOutcome: base.trials })
    progress({ completed: out.length, total: keys.length })
  }
  return out.sort((a,b) => Math.abs(b.swing)-Math.abs(a.swing))
}
