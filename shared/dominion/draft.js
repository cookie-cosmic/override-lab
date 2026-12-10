import { allianceCount, BRACKET_SEEDS } from './rules.js'
import { random, seedOf } from '../../src/strategy/random.js'
export function validateDraft(draft, teams, max) {
  if (!Array.isArray(draft) || draft.length > max) throw new Error('Invalid alliance selection')
  const seen = new Set()
  for (const a of draft) {
    if (!Number.isInteger(a.seed) || a.seed !== seen.size / 2 + 1 || !Array.isArray(a.teams) || a.teams.length !== 2 || a.teams.some(t => !teams.includes(t) || seen.has(t)) || a.teams[0] === a.teams[1]) throw new Error('Alliances must have unique eligible teams in consecutive seed order')
    a.teams.forEach(t => seen.add(t))
  }
  return draft
}
export function selectAlliances(standings, strengths, { seed, trial, unavailable = [], declined = [], locked = [], policy = 'strength', declineProbability = 0 } = {}) {
  const teams = standings.map(s => s.team), count = allianceCount(teams.length)
  validateDraft(locked, teams, count)
  if (!['strength', 'balanced', 'rank'].includes(policy) || !Number.isFinite(declineProbability) || declineProbability < 0 || declineProbability > 1) throw new Error('Invalid selection policy')
  const excluded = new Set(unavailable), invited = new Set(declined), used = new Set(), out = []
  for (const team of [...unavailable, ...declined]) if (!teams.includes(team)) throw new Error('Draft availability references an unknown team')
  for (let i = 0; i < count; i++) {
    const captain = teams.find(t => !used.has(t) && !excluded.has(t))
    if (!captain) break
    const fixed = locked[i]
    if (fixed && (fixed.teams[0] !== captain || fixed.teams.some(t => used.has(t) || excluded.has(t)) || invited.has(fixed.teams[1]))) throw new Error('Locked selection conflicts with captain order or availability')
    used.add(captain)
    const rng = random(seedOf(seed, 'draft', trial, i))
    const pool = teams.filter(t => !used.has(t) && !excluded.has(t) && !invited.has(t))
    const ranked = pool.map(t => {
      const strength = strengths[t] || 0
      const preference = policy === 'rank' ? -teams.indexOf(t) : policy === 'balanced' ? strength / 2 - Math.abs(strength - (strengths[captain] || 0)) / 4 : strength
      return { team: t, utility: preference + 8 * (-Math.log(-Math.log(Math.max(1e-10, rng.uniform())))) }
    }).sort((a, b) => b.utility - a.utility)
    let partner = fixed?.teams[1]
    if (!partner) for (const candidate of ranked) {
      if (rng.uniform() < declineProbability) { invited.add(candidate.team); continue }
      partner = candidate.team; break
    }
    if (!partner) { used.delete(captain); continue }
    used.add(partner); out.push({ seed: out.length + 1, teams: [captain, partner] })
  }
  return out
}
export function bracketRoundOne(alliances) {
  const bySeed = new Map(alliances.map(a => [a.seed, a]))
  return Array.from({ length: 8 }, (_, i) => ({ red: bySeed.get(BRACKET_SEEDS[2 * i]) || null, blue: bySeed.get(BRACKET_SEEDS[2 * i + 1]) || null }))
}
// All randomness belongs to named trial/match streams; comparisons retain common inputs.
export function runBracket(alliances, sample, { finalsBestOf = 1, official = [] } = {}) {
  if (![1, 3].includes(finalsBestOf)) throw new Error('Verified finals format is required')
  const rounds = [], advancement = {}, initialize = a => a?.teams.forEach(t => { advancement[t] ||= { roundOf16: 1, quarterfinal: 0, semifinal: 0, finalist: 0, champion: 0, matches: 0 } })
  alliances.forEach(initialize)
  let pairs = bracketRoundOne(alliances)
  for (let stage = 0; stage < 4; stage++) {
    const winners = [], round = []
    for (let slot = 0; slot < pairs.length; slot++) {
      let { red, blue } = pairs[slot]
      if(red && blue && red.seed > blue.seed) [red,blue]=[blue,red]
      if (!red && !blue) { winners.push(null); round.push({ stage, slot, red, blue, winner: null, bye: true }); continue }
      let winner = red || blue, played = 0
      if (red && blue) {
        const wins = [0, 0], bestOf = stage === 3 ? finalsBestOf : 1, needed = bestOf === 3 ? 2 : 1
        let ties = 0
        for (let game = 0; game < 20 && Math.max(...wins) < needed; game++) {
          const fixed = official.find(m => m.stage === stage && m.slot === slot && m.game === game)
          if (fixed && (fixed.red.join() !== red.teams.join() || fixed.blue.join() !== blue.teams.join())) throw new Error('Official bracket conflicts with alliance composition')
          const out = fixed || sample({ key: `elim:${stage}:${slot}:${game}`, red: red.teams, blue: blue.teams })
          played++
          if (out.redScore === out.blueScore) {
            ties++
            const limit = bestOf === 1 ? (stage === 3 ? 3 : 2) : wins[0] + wins[1] === 0 ? 3 : 2
            if (ties >= limit) { winner = wins[0] !== wins[1] ? (wins[0] > wins[1] ? red : blue) : red.seed < blue.seed ? red : blue; break }
          } else { wins[out.redScore > out.blueScore ? 0 : 1]++; ties = 0; winner = wins[0] > wins[1] ? red : blue }
        }
        for (const a of [red, blue]) a.teams.forEach(t => { advancement[t].matches += played })
      }
      winners.push(winner)
      const metric = ['quarterfinal', 'semifinal', 'finalist', 'champion'][stage]
      winner?.teams.forEach(t => { advancement[t][metric] = 1 })
      round.push({ stage, slot, red, blue, winner, bye: !red || !blue, games: played })
    }
    rounds.push(round)
    pairs = Array.from({ length: winners.length / 2 }, (_, i) => ({ red: winners[2 * i], blue: winners[2 * i + 1] }))
  }
  return { rounds, advancement, champion: rounds[3]?.[0]?.winner || null }
}
