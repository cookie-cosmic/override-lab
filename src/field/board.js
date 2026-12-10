const colors = new Set(['red', 'blue', 'yellow'])
export function boardMarks(input) {
  if (!Array.isArray(input)) return []
  return input.slice(-80).flatMap((mark, i) => {
    if (!mark || !['pen', 'arrow', 'text'].includes(mark.kind)) return []
    const points = Array.isArray(mark.points) ? mark.points.slice(0, 400).filter(p => Array.isArray(p) && p.length === 2 && p.every(n => Number.isFinite(n) && n >= 0 && n <= 600)) : []
    if (!points.length) return []
    return [{ id: String(mark.id || i).slice(0, 70), kind: mark.kind, color: colors.has(mark.color) ? mark.color : 'red', points, text: typeof mark.text === 'string' ? mark.text.slice(0, 60) : '' }]
  })
}
export function pinPlacement(stack, pin, cup) {
  return [...stack, ...(stack.at(-1)?.type === 'pin' ? [cup] : []), pin]
}
