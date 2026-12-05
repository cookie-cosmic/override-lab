export function playbook(result) {
  const best = result.finalists[0]
  return [
    `Hypothetical pre-match briefing: ${best.strategy.family}`,
    ...best.strategy.assignments.map(a => `${a.team}: ${a.role}; start in a distinct alliance-side quadrant; prefer quadrant ${a.zone + 1}.`),
    'Autonomous (0–15 s): agree on separate routes on your own side; verify each route in practice. No route collision model is available.',
    'Driver control (15–120 s): build legal stacks; communicate before approaching a shared goal or toggle.',
    `Midfield transition: model target ${best.strategy.midfieldAt} seconds after match start. Do not place objects on the midfield goal during the final 10 seconds.`,
    'Toggle decisions: compare owned visible yellow halves and the time cost; release the toggle fully for scoring.',
    'If autonomous fails: reassess ownership and available objects before resuming assigned roles; recovery has not been separately optimized.',
    'If a partner becomes disabled: prioritize safe reachable scoring and midfield; a validated single-robot contingency is not yet available.',
    'If leading or trailing: use the compared risk profiles to plan alternatives before the match.',
    `Evidence: ${best.trials} validation trials; ${result.confidence} data confidence. Opponent policies are plausible assumptions.`,
    ...(result.indistinguishable ? ['Finalists overlap within sampling uncertainty; no definitive winner.'] : []),
    'Use for pre-match planning and post-match review. Check event rules on electronic assistance.',
    ...result.assumptions
  ].join('\n')
}

export function evaluatePrediction(prediction, actual) {
  if (!prediction.predictionRecordedBeforeResult || !actual || actual.redScore == null || actual.blueScore == null) return null
  const row = prediction.result.finalists[0], side = prediction.result.side
  const margin = (actual.redScore - actual.blueScore) * (side === 'red' ? 1 : -1)
  const probability = margin > 0 ? row.win : margin < 0 ? row.loss : row.tie
  return { brier: (row.win - Number(margin > 0)) ** 2 + (row.loss - Number(margin < 0)) ** 2 + (row.tie - Number(margin === 0)) ** 2,
    logLoss: -Math.log(Math.max(1e-12, probability)), scoreMae: (Math.abs(row.red - actual.redScore) + Math.abs(row.blue - actual.blueScore)) / 2,
    marginError: Math.abs(row.meanMargin - margin), covered: margin >= row.interval[0] && margin <= row.interval[1] }
}
