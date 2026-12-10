// Reviewed ranking adapters. A game name is never enough to reuse another game's rules.
const source = 'https://manuals.vex.com/v5/override/v2.2/event/'
export const OVERRIDE_TOURNAMENT = Object.freeze({
  id: 'override-tournament', version: 'override-tournament-2.2-1', program: 'V5RC',
  source, definitions: 'https://manuals.vex.com/v5/override/v2.2/definitions/', reviewedAt: '2026-12-10',
  win: 2, tie: 1, loss: 0, awp: 1, apWin: 10, apTie: 5, allowTie: true,
  ranking: ['wpAverage', 'apAverage', 'spAverage', 'highest', 'secondHighest', 'draw'],
  allianceSize: 2, bracket: 'v5rc-16', surrogate: 'exclude', dq: 'zero-ranking-points',
  roles: ['scoring', 'control', 'balanced'],
  objectives: ['Scoring', 'Field control', 'Endgame'],
  availableFrom: '2026-12-10', availableUntil: '2027-05-01'
})
export function validateTournamentRules(rules) {
  if (!rules || typeof rules.version !== 'string' || rules.program !== 'V5RC' || !/^https:\/\/manuals\.vex\.com\//.test(rules.source || '')) throw new Error('Reviewed tournament rules are unavailable')
  for (const key of ['win', 'tie', 'loss', 'awp', 'apWin', 'apTie']) if (!Number.isSafeInteger(rules[key]) || rules[key] < 0) throw new Error('Unsupported ranking points')
  if (rules.ranking?.join() !== 'wpAverage,apAverage,spAverage,highest,secondHighest,draw' || rules.surrogate !== 'exclude' || rules.dq !== 'zero-ranking-points') throw new Error('Ranking adapter requires review')
  if (rules.allianceSize !== 2 || rules.bracket !== 'v5rc-16') throw new Error('Tournament format requires an adapter')
  return rules
}
export function tournamentRules(season, date) {
  // Future registry definitions can explicitly opt into this declarative ranking adapter.
  const configured = season?.gameDefinition?.tournament
  if (configured && season.gameDefinition.seasonId === season.id && configured.reviewed === true) return validateTournamentRules(configured)
  const name = String(season?.name || '').replace(/^VEX V5 Robotics Competition\s+\d{4}[-–]\d{4}:\s*/i, '').replace(/^\d{4}[-–]\d{2,4}\s+/, '').trim().toLowerCase()
  const at = Date.parse(date || '')
  if (name !== 'override' || !Number.isFinite(at) || at < Date.parse(OVERRIDE_TOURNAMENT.availableFrom) || at >= Date.parse(OVERRIDE_TOURNAMENT.availableUntil)) return null
  return OVERRIDE_TOURNAMENT
}
export const allianceCount = n => n >= 32 ? 16 : n >= 24 ? 12 : n >= 16 ? 8 : Math.floor(n / 2)
export const BRACKET_SEEDS = [1, 16, 8, 9, 4, 13, 5, 12, 2, 15, 7, 10, 3, 14, 6, 11]
