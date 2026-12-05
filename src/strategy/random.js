// Each robot/action uses a named independent stream, retaining common random inputs
// when another candidate chooses a different action or changes the event order.
export function seedOf(...parts) {
  let h = 2166136261
  for (const c of parts.join(':')) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return h >>> 0
}
export function random(seed) {
  let s = seed >>> 0
  const uniform = () => {
    s += 0x6D2B79F5
    let t = Math.imul(s ^ s >>> 15, 1 | s)
    t ^= t + Math.imul(t ^ t >>> 7, 61 | t)
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
  const normal = () => Math.sqrt(-2 * Math.log(Math.max(1e-12, uniform()))) * Math.cos(2 * Math.PI * uniform())
  const gamma = shape => {
    if (shape < 1) return gamma(shape + 1) * Math.pow(Math.max(1e-12, uniform()), 1 / shape)
    const d = shape - 1 / 3, c = 1 / Math.sqrt(9 * d)
    for (;;) {
      const x = normal(), v = (1 + c * x) ** 3
      if (v <= 0) continue
      const u = uniform()
      if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < x * x / 2 + d * (1 - v + Math.log(v))) return d * v
    }
  }
  return { uniform, normal, beta: (a, b) => { const x = gamma(a), y = gamma(b); return x / (x + y) } }
}
