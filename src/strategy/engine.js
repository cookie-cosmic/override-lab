import { GOALS, emptyScenario, visibleHalves } from '../field/scoring.js'
import { RULES, evaluate } from './rules.js'
import { MODEL_VERSION, sampleCapabilities } from './capabilities.js'
import { random, seedOf } from './random.js'

export const ASSUMPTIONS = [
  'Research model: approximate field zones and travel times; no collision physics or referee judgement.',
  'Conservative construction policy: at most three pins per goal, no descoring, no intentional defensive contact.',
  'Only stack, toggle and midfield actions are modeled; cascade manipulation and detailed autonomous routes need validation.',
  'Robot capabilities without scouting remain broad priors. Alliance scores do not identify individual robot mechanisms.',
  'Predictions have not been calibrated or backtested. Use for comparing assumptions, not tournament forecasts.'
]
const other = side => side === 'red' ? 'blue' : 'red'
const ownZones = side => side === 'red' ? [2, 3] : [0, 1]
const totalTime = RULES.autoSeconds + RULES.driverSeconds
const countPins = stack => stack.filter(n => n.type === 'pin').length

export function initializeField(profiles) {
  const state = { ...emptyScenario(), objects: [], reservations: {}, trace: [], violations: { red: false, blue: false }, perimeterClear: { red: false, blue: false } }
  let id = 0
  const add = (type, colors, zone, availableAt = 0, owner = null, heldBy = null) => {
    const object = { id: `object-${id++}`, type, top: colors?.[0], bottom: colors?.[1], clearUp: true, zone, availableAt, owner, heldBy, placed: false }
    state.objects.push(object)
    return object
  }
  for (const goal of GOALS.filter(g => g.alliance === 'neutral')) {
    const pin = add('pin', ['yellow', 'yellow'], goal.midfield ? 4 : goal.quadrant)
    pin.placed = true
    state.goals[goal.id] = [pin]
  }
  for (const side of ['red', 'blue']) {
    const zones = ownZones(side)
    for (let i = 0; i < 8; i++) add('pin', [side, 'yellow'], zones[i % 2])
    for (let i = 0; i < 10; i++) add('pin', [side, 'yellow'], zones[i % 2], 15, side)
    for (let i = 0; i < 2; i++) add('pin', [side, 'yellow'], zones[i], 0, side, profiles[side === 'red' ? i : i + 2].team)
    add('pin', ['yellow', 'yellow'], zones[0], 15, side)
    for (let i = 0; i < 10; i++) add('cup', null, zones[i % 2], 15, side)
  }
  for (let i = 0; i < 12; i++) add('pin', ['yellow', 'yellow'], i % 4)
  for (let i = 0; i < 4; i++) add('pin', ['red', 'blue'], 4)
  for (let i = 0; i < 36; i++) add('cup', null, i % 4)
  return state
}

export function toggleValue(state, quadrant, side, success = 1, seconds = 1, retention = 1) {
  let halves = 0
  for (const goal of GOALS.filter(g => !g.midfield && g.quadrant === quadrant)) {
    for (const row of visibleHalves(state.goals[goal.id] || [])) for (const h of row.halves) if ((h === 0 ? row.pin.top : row.pin.bottom) === 'yellow') halves++
  }
  const current = state.toggles[quadrant]
  const swing = current === side ? 0 : halves * RULES.points.yellow * (current === other(side) ? 2 : 1)
  return { halves, marginGain: swing, expectedMarginPerSecond: swing * success * retention / Math.max(0.5, seconds) }
}

const families = [
  ['Maximum offense', ['stack', 'stack'], 0, 114],
  ['Balanced offense and control', ['stack', 'adaptive'], 0.8, 110],
  ['Stacking specialist', ['stack', 'toggle'], 1, 112],
  ['Toggle specialist', ['toggle', 'stack'], 1.4, 110],
  ['Quadrant specialization', ['adaptive', 'adaptive'], 0.7, 112],
  ['Early field control', ['toggle', 'adaptive'], 1.6, 112],
  ['Late toggle takeover', ['adaptive', 'toggle'], 1.2, 116],
  ['Midfield focus', ['stack', 'adaptive'], 0.8, 105],
  ['Conservative lead protection', ['adaptive', 'stack'], 0.6, 107],
  ['Aggressive underdog', ['adaptive', 'adaptive'], 1.3, 117],
  ['Adaptive role switching', ['adaptive', 'adaptive'], 1, 111]
]

export function generateCandidates(profiles, side, locks = {}) {
  const robots = profiles.filter((_, i) => (i < 2 ? 'red' : 'blue') === side)
  const candidates = []
  for (const [family, roles, toggleWeight, midfieldAt] of families) for (const swap of [false, true]) {
    const assignments = robots.map((p, i) => ({ team: p.team, role: locks[p.team] || roles[swap ? 1 - i : i], zone: ownZones(side)[i] }))
    if (assignments.some(a => !['stack', 'toggle', 'adaptive'].includes(a.role) || (a.role === 'toggle' && !robots.find(p => p.team === a.team).canToggle))) continue
    candidates.push({ id: `${candidates.length}`, family, assignments, toggleWeight, midfieldAt, yellow: family.includes('Aggressive') || family.includes('control') })
  }
  return candidates
}

export function validateMatchup(profiles) {
  if (!Array.isArray(profiles) || profiles.length !== 4 || new Set(profiles.map(p => p.team)).size !== 4) throw new Error('Select four distinct teams')
  for (const p of profiles) if (!/^[0-9]{1,5}[A-Z]?$/.test(p.team) || !p.metrics) throw new Error('Invalid team capability profile')
}

export function simulateTrial({ profiles, strategy, side = 'red', seed = 1, opponent = 'balanced', level = 'standard', trace = false }) {
  validateMatchup(profiles)
  const field = initializeField(profiles)
  const robots = profiles.map((p, i) => {
    const alliance = i < 2 ? 'red' : 'blue'
    const assigned = strategy.assignments.find(a => a.team === p.team)
    return { team: p.team, side: alliance, zone: ownZones(alliance)[i % 2], role: alliance === side ? assigned?.role || 'stack' : opponent === 'control' ? 'adaptive' : 'stack',
      canToggle: p.canToggle, capability: sampleCapabilities(p, random(seedOf(seed, p.team, 'model'))), next: 0, index: 0, disabled: false, parked: false, clear: false }
  })
  const queue = [], risks = { failures: 0, missedActions: 0, congestion: 0 }
  const available = (o, r, t) => !o.placed && !o.reserved && o.availableAt <= t && (!o.heldBy || o.heldBy === r.team) && (!o.owner || o.owner === r.side) && (t >= 15 || o.zone === 4 || ownZones(r.side).includes(o.zone))
  const schedule = (r, time) => {
    if (r.disabled || r.parked || time >= totalTime) return
    const c = r.capability, index = r.index++
    const rng = random(seedOf(seed, r.team, index, 'action'))
    const auto = time < 15
    const end = auto ? 15 : totalTime
    if (auto && index === 0 && rng.uniform() > c.autoReliability) { queue.push({ r, at: 15, kind: 'wait', index }); return }
    const mine = r.side === side
    const midfieldAt = mine ? strategy.midfieldAt : opponent === 'midfield' ? 105 : 112
    let action = null
    if (!auto && time >= midfieldAt) action = { kind: 'midfield', zone: 4, seconds: c.travelSeconds * 2, success: c.midfieldReliability }
    if (!action && r.canToggle && (r.role !== 'stack' || (!auto && time > 95))) {
      const choices = [0, 1, 2, 3].filter(q => !auto || ownZones(r.side).includes(q)).map(q => ({ q, ...toggleValue(field, q, r.side, c.toggleSuccess, c.toggleSeconds + c.travelSeconds) }))
      choices.sort((a, b) => b.expectedMarginPerSecond - a.expectedMarginPerSecond)
      const best = choices[0]
      const weight = mine ? strategy.toggleWeight : opponent === 'control' ? 1.5 : 0.7
      if (best && best.expectedMarginPerSecond * weight > 5 * c.scoringSuccess / c.cycleSeconds) action = { kind: 'toggle', zone: best.q, seconds: c.toggleSeconds + c.travelSeconds, success: c.toggleSuccess }
    }
    if (!action) {
      const goals = GOALS.filter(g => (g.alliance === 'neutral' || g.alliance === r.side) && !field.reservations[g.id] && countPins(field.goals[g.id] || []) < 3 && (!auto || g.awpSide === r.side) && (!g.midfield || time < 100))
      goals.sort((a, b) => (a.quadrant === r.zone ? 0 : 2) + countPins(field.goals[a.id] || []) - ((b.quadrant === r.zone ? 0 : 2) + countPins(field.goals[b.id] || [])))
      for (const goal of goals) {
        const pin = field.objects.filter(o => o.type === 'pin' && available(o, r, time)).sort((a, b) => Number(b.heldBy === r.team) - Number(a.heldBy === r.team) || Number(b.top === r.side) - Number(a.top === r.side))[0]
        if (!pin) break
        const stack = field.goals[goal.id] || []
        const cup = stack.length ? field.objects.find(o => o.type === 'cup' && available(o, r, time)) : null
        if (stack.length && !cup) continue
        action = { kind: 'stack', goal: goal.id, zone: goal.midfield ? 4 : goal.quadrant, pin, cup, seconds: c.cycleSeconds + c.travelSeconds * (r.zone === goal.quadrant ? 0.5 : 1.5), success: c.scoringSuccess }
        break
      }
    }
    if (!action) { queue.push({ r, at: Math.min(end, time + 2), kind: 'wait', index }); return }
    const congestion = robots.filter(o => o !== r && !o.disabled && o.zone === action.zone).length
    if (congestion) risks.congestion++
    const seconds = Math.max(0.5, action.seconds * Math.exp(0.16 * rng.normal()) * (1 + 0.15 * congestion))
    const at = time + seconds
    if (at > end || (action.goal === 8 && at >= 110)) {
      risks.missedActions++
      if (auto) queue.push({ r, at: 15, kind: 'wait', index })
      return
    }
    if (action.pin) { action.pin.reserved = r.team; if (action.cup) action.cup.reserved = r.team; field.reservations[action.goal] = r.team }
    queue.push({ ...action, r, at, index, start: time })
  }
  let auto = null, autoAwp = null
  const snapshotAuto = () => {
    if (auto) return
    auto = evaluate(field, { autonomous: true, level })
    autoAwp = auto.awp
  }
  for (const r of robots) schedule(r, 0)
  while (queue.length) {
    queue.sort((a, b) => a.at - b.at || a.r.team.localeCompare(b.r.team))
    const event = queue.shift(), r = event.r
    if (event.at > 15) snapshotAuto()
    const rng = random(seedOf(seed, r.team, event.index, 'completion'))
    let success = event.kind === 'wait' || rng.uniform() < event.success
    if (event.kind !== 'wait' && rng.uniform() < r.capability.failureProbability * (event.at - event.start) / 120) { r.disabled = true; success = false; risks.failures++ }
    if (event.kind === 'stack') {
      delete field.reservations[event.goal]
      delete event.pin.reserved
      if (event.cup) delete event.cup.reserved
      if (success) {
        const stack = field.goals[event.goal] ||= []
        if (event.cup) { event.cup.placed = true; stack.push(event.cup) }
        const pin = event.pin
        // Orient one half, without changing the object's two physical colors.
        if (pin.bottom === r.side && pin.top !== r.side) [pin.top, pin.bottom] = [pin.bottom, pin.top]
        if (r.side === side && strategy.yellow && pin.bottom === 'yellow') [pin.top, pin.bottom] = [pin.bottom, pin.top]
        pin.placed = true; pin.heldBy = null; stack.push(pin)
      }
    } else if (event.kind === 'toggle' && success) field.toggles[event.zone] = r.side
    else if (event.kind === 'midfield') { r.parked = success; if (success) field.robots[r.side]++ }
    if (success && event.kind !== 'wait') {
      r.zone = event.zone
      if (event.at <= 15) { r.clear = true; field.perimeterClear[r.side] = robots.filter(o => o.side === r.side).every(o => o.clear) }
    }
    if (trace) field.trace.push({ team: r.team, kind: event.kind, at: event.at, start: event.start, goal: event.goal, success })
    schedule(r, event.at + (success ? 0 : r.capability.recoverySeconds))
  }
  snapshotAuto()
  const scored = evaluate(field, { auto, level })
  return { red: scored.red, blue: scored.blue, margin: side === 'red' ? scored.margin : -scored.margin, awp: autoAwp[side].earned, auto: { red: auto.red, blue: auto.blue }, midfield: field.robots, toggles: field.toggles, risks, ...(trace ? { field } : {}) }
}

export const quantile = (values, p) => { const a = [...values].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(p * a.length))] }
export function summarize(trials) {
  const n = trials.length
  if (!n) throw new Error('No simulation trials')
  const avg = fn => trials.reduce((s, t) => s + fn(t), 0) / n
  const win = avg(t => Number(t.margin > 0)), tie = avg(t => Number(t.margin === 0))
  const margins = trials.map(t => t.margin)
  return { trials: n, win, tie, loss: 1 - win - tie, sampling95: [Math.max(0, win - 1.96 * Math.sqrt(win * (1 - win) / n)), Math.min(1, win + 1.96 * Math.sqrt(win * (1 - win) / n))],
    red: avg(t => t.red), blue: avg(t => t.blue), meanMargin: avg(t => t.margin), medianMargin: quantile(margins, 0.5), interval: [quantile(margins, 0.05), quantile(margins, 0.95)],
    downside: quantile(margins, 0.1), awp: avg(t => Number(t.awp)), failures: avg(t => t.risks.failures),
    histogram: Array.from({ length: 20 }, (_, i) => { const low = -400 + i * 40; return { low, count: margins.filter(m => m >= low && (i === 19 ? m <= low + 40 : m < low + 40)).length } }) }
}

export async function optimize(config, progress = () => {}) {
  const { profiles, side = 'red', seed = 424242, mode = 'quick', risk = 'balanced', level = 'standard', locks = {} } = config
  validateMatchup(profiles)
  const budgets = { quick: 500, standard: 5000, deep: 50000 }
  if (!budgets[mode]) throw new Error('Unknown simulation budget')
  let candidates = generateCandidates(profiles, side, locks)
  if (!candidates.length) throw new Error('No feasible strategies with these role locks')
  const policies = ['offense', 'control', 'midfield']
  const run = async (strategy, n, stage) => {
    const trials = [], groups = Object.fromEntries(policies.map(p => [p, []]))
    for (let i = 0; i < n; i++) {
      const policy = policies[i % policies.length]
      const result = simulateTrial({ profiles, strategy, side, seed: seedOf(seed, stage, i), opponent: policy, level })
      trials.push(result); groups[policy].push(result)
      if (i % 250 === 249) { progress({ stage, strategy: strategy.family, completed: i + 1, total: n }); await new Promise(resolve => setTimeout(resolve, 0)) }
    }
    const summary = summarize(trials)
    const robustness = Math.min(...Object.values(groups).map(g => summarize(g).win))
    // User risk preferences; these are not official ranking weights.
    const utility = risk === 'conservative' ? robustness + summary.downside / 1000 : risk === 'aggressive' ? summary.win + summary.meanMargin / 1000 : (summary.win + robustness) / 2
    return { strategy, ...summary, robustness, utility, policies: Object.fromEntries(Object.entries(groups).map(([key, g]) => [key, summarize(g).win])) }
  }
  const screened = []
  for (const strategy of candidates) screened.push(await run(strategy, 500, 'screen'))
  screened.sort((a, b) => b.utility - a.utility)
  const refined = screened.slice(0, 2).flatMap(row => [row.strategy, { ...row.strategy, id: row.strategy.id + '-refined', midfieldAt: Math.max(102, row.strategy.midfieldAt - 3), toggleWeight: row.strategy.toggleWeight * 1.15 }])
  const short = []
  for (const strategy of refined) short.push(await run(strategy, Math.min(budgets[mode], 5000), 'refine'))
  short.sort((a, b) => b.utility - a.utility)
  const finalists = []
  for (const row of short.slice(0, 2)) finalists.push(await run(row.strategy, budgets[mode], 'independent-validation'))
  const baseline = await run(candidates[0], budgets[mode], 'independent-validation')
  finalists.sort((a, b) => b.utility - a.utility)
  const best = finalists[0]
  const sensitivity = []
  // Controlled, paired perturbations. The changed profile is a practice scenario,
  // not an observation and never updates the team's stored evidence.
  const tests = [['cycleSeconds', 0.9], ['autoReliability', 0.1], ['toggleSuccess', 0.1], ['midfieldReliability', 0.1], ['failureProbability', -0.5]]
  for (const index of side === 'red' ? [0, 1] : [2, 3]) for (const [metric, delta] of tests) {
    if (metric === 'toggleSuccess' && !profiles[index].canToggle) continue
    const changed = structuredClone(profiles)
    const distribution = changed[index].metrics[metric].distribution
    let description
    if (distribution.family === 'lognormal') { distribution.median *= delta; description = '10% faster scoring cycle' }
    else {
      const old = distribution.alpha / (distribution.alpha + distribution.beta)
      const next = metric === 'failureProbability' ? old * 0.5 : Math.min(0.99, old + delta)
      const weight = distribution.alpha + distribution.beta
      distribution.alpha = Math.max(0.01, next * weight); distribution.beta = Math.max(0.01, (1 - next) * weight)
      description = metric === 'failureProbability' ? '50% lower failure probability' : '+10 percentage points reliability (capped at 99%)'
    }
    const paired = []
    let marginDelta = 0
    for (let i = 0; i < 500; i++) {
      const options = { strategy: best.strategy, side, seed: seedOf(seed, 'sensitivity', i), opponent: policies[i % policies.length], level }
      const before = simulateTrial({ ...options, profiles }), after = simulateTrial({ ...options, profiles: changed })
      paired.push(Number(after.margin > 0) - Number(before.margin > 0)); marginDelta += after.margin - before.margin
    }
    const winDelta = paired.reduce((a, b) => a + b, 0) / paired.length
    const variance = paired.reduce((s, x) => s + (x - winDelta) ** 2, 0) / (paired.length - 1)
    const halfWidth = 1.96 * Math.sqrt(variance / paired.length)
    sensitivity.push({ team: profiles[index].team, metric, description, winDelta, marginDelta: marginDelta / 500, pairedSampling95: [winDelta - halfWidth, winDelta + halfWidth], trials: 500 })
    progress({ stage: 'sensitivity', strategy: profiles[index].team + ' ' + metric, completed: 500, total: 500 })
    await new Promise(resolve => setTimeout(resolve, 0))
  }
  sensitivity.sort((a, b) => b.marginDelta - a.marginDelta)
  return { rulesVersion: RULES.version, modelVersion: MODEL_VERSION, seed, side, mode, risk, level, baseline, finalists, screened: screened.map(({ histogram, ...row }) => row),
    improvement: best.win - baseline.win, indistinguishable: finalists.length > 1 && best.sampling95[0] <= finalists[1].sampling95[1],
    confidence: profiles.every(p => p.confidence === 'moderate') ? 'moderate' : 'low', assumptions: ASSUMPTIONS,
    sensitivity, example: simulateTrial({ profiles, strategy: best.strategy, side, seed: seedOf(seed, 'example'), level, trace: true }), validationSeedNamespace: 'independent-validation' }
}
