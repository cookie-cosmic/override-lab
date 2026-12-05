import { GOALS, scoreScenario, visibleHalves, toggleOwner } from '../field/scoring.js'

export const RULES = Object.freeze({
  version: 'override-v5rc-2.1-strategy-1', manual: '2.1', effective: '2026-10-15',
  source: 'https://manuals.vex.com/v5/override/v2.1/game/',
  verifiedAt: '2026-12-05', autoSeconds: 15, driverSeconds: 105, endgameSeconds: 10,
  pins: 63, cups: 56, points: { half: 5, yellow: 10, midfield: 8, auto: 12 },
  awp: { standard: { halves: 6, goals: 2 }, worldsQualifier: { halves: 7, goals: 3 } },
  next: { manual: '2.2', effective: '2026-12-10' }
})

export function awpFor(state, side, level = 'standard') {
  const rule = RULES.awp[level]
  if (!rule) throw new Error('Unknown event AWP criteria')
  let halves = 0, goals = 0
  for (const goal of GOALS) {
    if (goal.midfield || goal.awpSide !== side) continue
    const owned = toggleOwner(state, goal.quadrant) === side
    let count = 0
    for (const row of visibleHalves(state.goals[goal.id] || [])) for (const half of row.halves) {
      const color = half === 0 ? row.pin.top : row.pin.bottom
      if (color === side || (color === 'yellow' && owned)) count++
    }
    halves += count
    if (count >= 2) goals++
  }
  return { earned: halves >= rule.halves && goals >= rule.goals && state.perimeterClear?.[side] === true && !state.violations?.[side], halves, goals }
}

export function evaluate(state, { autonomous = false, auto = null, level = 'standard' } = {}) {
  const input = { ...state, robots: autonomous ? { red: 0, blue: 0 } : state.robots, auto: { red: '', blue: '' } }
  const scored = scoreScenario(input)
  if (!autonomous && auto) {
    const bad = state.violations || {}
    const bonus = bad.red && bad.blue ? [0, 0] : bad.red ? [0, 12] : bad.blue ? [12, 0] : auto.red > auto.blue ? [12, 0] : auto.blue > auto.red ? [0, 12] : [6, 6]
    scored.red += bonus[0]; scored.blue += bonus[1]
    scored.bonus = { red: bonus[0], blue: bonus[1] }
  }
  scored.margin = scored.red - scored.blue
  scored.awp = { red: awpFor(input, 'red', level), blue: awpFor(input, 'blue', level) }
  return scored
}
