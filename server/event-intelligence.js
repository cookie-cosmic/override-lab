const mean = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
const finite = value => typeof value === 'number' && Number.isFinite(value)
const hasTeam = (match, team) => [...match.red, ...match.blue].includes(team)
const sideOf = (match, team) => match.red.includes(team) ? 'red' : 'blue'

export function buildEventIntelligence({ roster, matches, team, profiles = {} }) {
  const numbers = [...new Set([...roster.map(row => row.number), ...matches.flatMap(match => [...match.red, ...match.blue])])]
  const teams = numbers.map(number => {
    const played = matches.filter(match => match.scored && hasTeam(match, number))
    const scores = played.map(match => sideOf(match, number) === 'red' ? match.redScore : match.blueScore)
    const margins = played.map(match => sideOf(match, number) === 'red' ? match.redScore - match.blueScore : match.blueScore - match.redScore)
    const average = mean(scores)
    const history = profiles[number]
    return {
      team: number,
      name: roster.find(row => row.number === number)?.name || '',
      matches: played.length || history?.matches || 0,
      source: played.length ? 'this event' : history?.matches ? 'season history' : 'no scored results',
      avgScore: average ?? history?.avgScore ?? null,
      avgMargin: mean(margins) ?? history?.avgMargin ?? null,
      winRate: played.length ? margins.reduce((sum, margin) => sum + (margin > 0 ? 1 : margin === 0 ? 0.5 : 0), 0) / played.length : history?.winRate ?? null,
      spread: average == null ? history?.sd ?? null : Math.sqrt(mean(scores.map(score => (score - average) ** 2))),
      error: history?.error || null
    }
  })
  const own = teams.find(row => row.team === team)
  const maximum = Math.max(1, ...teams.map(row => row.avgScore).filter(finite))
  const recommendations = teams.filter(row => row.team !== team).map(row => {
    if (!own?.matches || !row.matches || !finite(own.avgScore) || !finite(row.avgScore)) return { ...row, fit: null, reasons: ['More scored results are needed for both teams.'] }
    const shared = matches.filter(match => match.scored && hasTeam(match, team) && match[sideOf(match, team)].includes(row.team))
    const sharedMargins = shared.map(match => sideOf(match, team) === 'red' ? match.redScore - match.blueScore : match.blueScore - match.redScore)
    const scoring = row.avgScore / maximum
    const consistency = finite(row.spread) ? Math.max(0, 1 - row.spread / Math.max(1, row.avgScore)) : null
    const evidence = Math.min(1, Math.min(own.matches, row.matches) / 8)
    const balance = Math.max(own.avgScore, row.avgScore) > 0 ? Math.min(own.avgScore, row.avgScore) / Math.max(own.avgScore, row.avgScore) : 0
    const sharedRecord = sharedMargins.length ? sharedMargins.reduce((sum, margin) => sum + (margin > 0 ? 1 : margin === 0 ? 0.5 : 0), 0) / sharedMargins.length : null
    const weighted = [{ value: scoring, weight: 0.3 }, { value: row.winRate, weight: 0.2 }, { value: consistency, weight: 0.15 }, { value: evidence, weight: 0.1 }, { value: balance, weight: 0.05 }, { value: sharedRecord, weight: 0.2 }].filter(item => finite(item.value))
    const fit = Math.round(100 * weighted.reduce((sum, item) => sum + item.value * item.weight, 0) / weighted.reduce((sum, item) => sum + item.weight, 0))
    return { ...row, fit, sharedMatches: shared.length, reasons: [
      row.avgScore.toFixed(1) + ' average alliance points across ' + row.matches + ' matches (' + row.source + ').',
      finite(row.spread) ? row.spread.toFixed(1) + ' point match-to-match spread.' : 'Consistency is not available.',
      shared.length ? shared.length + ' matches together, average alliance margin ' + mean(sharedMargins).toFixed(1) + '.' : 'No matches together at this event yet.'
    ] }
  }).sort((a, b) => (b.fit ?? -1) - (a.fit ?? -1) || b.matches - a.matches || a.team.localeCompare(b.team))
  const reviews = matches.filter(match => match.scored && hasTeam(match, team)).map(match => {
    const red = sideOf(match, team) === 'red'
    const score = red ? match.redScore : match.blueScore
    const opponent = red ? match.blueScore : match.redScore
    const margin = score - opponent
    const delta = finite(own?.avgScore) ? score - own.avgScore : null
    const positives = []
    const improvements = []
    if (margin > 0) positives.push('Your alliance finished ' + margin + ' points ahead.')
    if (delta > 0) positives.push('Alliance scoring was ' + delta.toFixed(1) + ' points above your event average.')
    if (margin < 0) improvements.push('Review how to close the ' + Math.abs(margin) + ' point alliance scoring gap before the next round.')
    if (delta < 0) improvements.push('Review scoring downtime and missed cycles on video. Alliance scoring was ' + Math.abs(delta).toFixed(1) + ' below your event average.')
    if (!improvements.length) improvements.push('Keep the successful alliance plan and compare the next opponents before queueing.')
    return { ...match, score, opponent, margin, positives, improvements }
  }).reverse()
  const upcoming = matches.filter(match => !match.scored && hasTeam(match, team))
  return { team, teams, recommendations, reviews, upcoming, matches, generatedAt: new Date().toISOString(),
    basis: 'Partner-fit heuristic uses alliance scoring (30%), record (20%), consistency (15%), sample size (10%), scoring balance with your team (5%), and record when paired together (20%). Unknown metrics are omitted. Alliance totals cannot identify individual robot contribution, autonomous routes, or role conflicts. Match reviews describe results and propose video checks.' }
}
