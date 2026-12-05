export function strategyLink({ sku, match, side = 'red' }) {
  const q = new URLSearchParams({ tab: 'strategy', side })
  if (sku) q.set('event', sku)
  if (match.key) q.set('match', match.key)
  q.set('red', (match.red || []).join(','))
  q.set('blue', (match.blue || []).join(','))
  return `simulation?${q}`
}
