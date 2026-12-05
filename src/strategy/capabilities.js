export const MODEL_VERSION = 'strategy-research-1'
// These are deliberately broad engineering priors, NOT measurements or estimates
// inferred from alliance scores. Scout observations supersede them by robot revision.
export const PRIORS = Object.freeze({
  cycleSeconds: { family: 'lognormal', median: 12, logSd: 0.55 },
  toggleSeconds: { family: 'lognormal', median: 6, logSd: 0.5 },
  travelSeconds: { family: 'lognormal', median: 3, logSd: 0.45 },
  recoverySeconds: { family: 'lognormal', median: 4, logSd: 0.55 },
  scoringSuccess: { family: 'beta', alpha: 3, beta: 2 },
  toggleSuccess: { family: 'beta', alpha: 2, beta: 2 },
  autoReliability: { family: 'beta', alpha: 2, beta: 2 },
  midfieldReliability: { family: 'beta', alpha: 2, beta: 2 },
  failureProbability: { family: 'beta', alpha: 1, beta: 19 }
})

export function capabilityProfile(team, { history = null, observations = [], revision = 'current', now = new Date().toISOString(), assumptions = {} } = {}) {
  const metrics = {}
  for (const [key, prior] of Object.entries(PRIORS)) {
    const rows = observations.filter(o => o.team === team && o.revision === revision && o.metric === key && Number.isFinite(o.value) && (prior.family === 'beta' ? o.value >= 0 && o.value <= 1 : o.value > 0 && o.value <= 120) && Date.parse(o.at) <= Date.parse(now))
    const weights = rows.map(o => Math.exp(-Math.max(0, Date.parse(now) - Date.parse(o.at)) / (30 * 86400000)))
    const distribution = { ...prior }
    if (prior.family === 'beta') rows.forEach((o, i) => { if (o.value >= 0 && o.value <= 1) { distribution.alpha += o.value * weights[i]; distribution.beta += (1 - o.value) * weights[i] } })
    else {
      const valid = rows.map((o, i) => ({ v: o.value, w: weights[i] })).filter(o => o.v > 0)
      const weight = valid.reduce((s, o) => s + o.w, 0)
      distribution.median = Math.exp((2 * Math.log(prior.median) + valid.reduce((s, o) => s + o.w * Math.log(o.v), 0)) / (2 + weight))
      // Retain prior spread until dispersion is supported by several observations.
      distribution.logSd = Math.max(0.2, Math.sqrt((2 * prior.logSd ** 2 + valid.reduce((s, o) => s + o.w * (Math.log(o.v) - Math.log(distribution.median)) ** 2, 0)) / (2 + weight)))
    }
    let source = rows.length ? 'observed with Bayesian shrinkage' : 'default prior'
    if (assumptions[key] != null) {
      const v = Number(assumptions[key])
      if (!Number.isFinite(v) || (prior.family === 'beta' ? v < 0 || v > 1 : v < 0.5 || v > 120)) throw new Error(`Invalid ${key} assumption`)
      if (prior.family === 'beta') { distribution.alpha = Math.max(0.01, v * 20); distribution.beta = Math.max(0.01, (1 - v) * 20) }
      else distribution.median = v
      source = 'user assumption'
    }
    metrics[key] = { distribution, central: distribution.family === 'beta' ? distribution.alpha / (distribution.alpha + distribution.beta) : distribution.median,
      source, observations: rows.length, updatedAt: rows.length ? rows.map(o => o.at).sort().at(-1) : null, confidence: rows.length >= 10 ? 'moderate' : 'low' }
  }
  return { team, revision, modelVersion: MODEL_VERSION, metrics, canToggle: assumptions.canToggle !== false,
    confidence: Object.values(metrics).every(m => m.observations >= 10) ? 'moderate' : 'low',
    publicHistory: history ? { matches: history.matches, avgAllianceScore: history.avgScore, winRate: history.winRate } : null }
}

export function sampleCapabilities(profile, rng) {
  return Object.fromEntries(Object.entries(profile.metrics).map(([key, m]) => {
    const d = m.distribution
    return [key, d.family === 'beta' ? rng.beta(d.alpha, d.beta) : Math.min(120, Math.max(0.5, d.median * Math.exp(d.logSd * rng.normal())))]
  }))
}
