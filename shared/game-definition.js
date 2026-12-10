// Deliberately small declarative core. Novel mechanics require a reviewed adapter,
// never eval(), generated source or a silent Override fallback.
export function validateGameDefinition(game) {
  const fail = message => { throw new Error(`Invalid game definition: ${message}`) }
  if (!game || typeof game.id !== 'string' || typeof game.version !== 'string' || !game.seasonId) fail('identity')
  if (!game.field || !Number.isFinite(game.field.width) || !Number.isFinite(game.field.height) || game.field.width <= 0 || game.field.height <= 0) fail('field dimensions')
  if (!Array.isArray(game.phases) || !game.phases.length || game.phases.some(p => typeof p.id !== 'string' || !Number.isFinite(p.seconds) || p.seconds <= 0)) fail('phases')
  if (!Array.isArray(game.objects) || !game.objects.length || game.objects.some(o => typeof o.type !== 'string' || !Number.isSafeInteger(o.quantity) || o.quantity < 0)) fail('object inventory')
  if (new Set(game.objects.map(o => o.type)).size !== game.objects.length) fail('duplicate object types')
  if (!Array.isArray(game.zones) || new Set(game.zones.map(z => z.id)).size !== game.zones.length) fail('zones')
  if (!Array.isArray(game.scoring)) fail('scoring')
  for (const rule of game.scoring) {
    if (rule.mechanic !== 'object-in-zone') fail('mechanic requires reviewed adapter')
    if (!game.objects.some(o => o.type === rule.object) || !game.zones.some(z => z.id === rule.zone) || !Number.isFinite(rule.points) || rule.points < 0 || !['red', 'blue', 'zone-owner'].includes(rule.beneficiary)) fail('scoring rule')
  }
  if (typeof game.sourceUrl !== 'string' || !/^https:\/\/(?:manuals\.vex\.com|events\.vex\.com|www\.vexrobotics\.com)\//.test(game.sourceUrl)) fail('authoritative source')
  return structuredClone(game)
}

export function scoreDeclarativeGame(input, state) {
  const game = validateGameDefinition(input)
  if (!state || !Array.isArray(state.objects)) throw new Error('Invalid field state')
  const ids = new Set(), counts = new Map(), score = { red: 0, blue: 0 }
  for (const object of state.objects) {
    if (typeof object.id !== 'string' || ids.has(object.id)) throw new Error('Duplicate or missing object identity')
    ids.add(object.id)
    const type = game.objects.find(t => t.type === object.type)
    if (!type) throw new Error('Unknown object type')
    const count = (counts.get(type.type) || 0) + 1
    counts.set(type.type, count)
    if (count > type.quantity) throw new Error('Object conservation violated')
    if (object.zone == null) continue
    if (!game.zones.some(z => z.id === object.zone)) throw new Error('Unknown scoring zone')
    const rules = game.scoring.filter(r => r.object === object.type && r.zone === object.zone)
    if (rules.length > 1) throw new Error('Ambiguous duplicate scoring rule')
    for (const rule of rules) {
      const owner = rule.beneficiary === 'zone-owner' ? state.owners?.[object.zone] : rule.beneficiary
      if (owner != null && !['red', 'blue', 'none'].includes(owner)) throw new Error('Invalid zone ownership')
      if (owner === 'red' || owner === 'blue') score[owner] += rule.points
    }
  }
  return { ...score, margin: score.red - score.blue, gameVersion: game.version }
}
