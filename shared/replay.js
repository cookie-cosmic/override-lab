// Portable replay v1. Observed and simulated evidence are never interchangeable.
const kinds = new Set(['actual-video', 'observed', 'manual', 'telemetry', 'simulated'])
const finite = value => typeof value === 'number' && Number.isFinite(value)
const fail = message => { throw new Error(`Invalid replay: ${message}`) }
export function approvedVideo(input) {
  if (!input) return null
  let url
  try { url = new URL(input) } catch { fail('video URL') }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) fail('video origin')
  let id = null
  if (['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname)) id = url.searchParams.get('v') || url.pathname.match(/^\/(?:live|embed|shorts)\/([A-Za-z0-9_-]+)/)?.[1]
  else if (url.hostname === 'youtu.be') id = url.pathname.slice(1)
  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) fail('only approved YouTube links are supported')
  return { id, url: `https://www.youtube.com/watch?v=${id}`, embed: `https://www.youtube-nocookie.com/embed/${id}` }
}
export function validateReplay(input) {
  if (!input || input.formatVersion !== 1 || !kinds.has(input.source?.kind)) fail('format or provenance')
  if (input.source.reviewed != null && typeof input.source.reviewed !== 'boolean') fail('review status')
  for (const key of ['eventSku', 'matchKey']) if (input[key] != null && (typeof input[key] !== 'string' || input[key].length > 200)) fail('event context')
  if (!finite(input.durationSeconds) || input.durationSeconds <= 0 || input.durationSeconds > 3600) fail('duration')
  if (!input.field || !finite(input.field.width) || !finite(input.field.height) || input.field.width <= 0 || input.field.height <= 0 || input.field.width > 1000 || input.field.height > 1000 || !['normalized', 'feet', 'meters', 'inches'].includes(input.field.units)) fail('coordinate frame')
  if (input.seasonId != null && !/^(?:V5RC:)?[0-9]+$/.test(String(input.seasonId))) fail('season context')
  if (input.source.kind === 'simulated' && input.officialResult != null) fail('simulation cannot claim official results')
  if (typeof input.rulesVersion !== 'string' || !input.rulesVersion || input.rulesVersion.length > 160 || typeof input.gameDefinitionVersion !== 'string' || !input.gameDefinitionVersion || input.gameDefinitionVersion.length > 160) fail('version metadata')
  if (!Array.isArray(input.robots) || input.robots.length > 16 || !Array.isArray(input.events || []) || (input.events || []).length > 5000) fail('robot or event budget')
  const ids = new Set(); let positions = 0
  for (const robot of input.robots) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(robot.id || '') || ['__proto__', 'constructor', 'prototype'].includes(robot.id) || ids.has(robot.id) || !['red', 'blue'].includes(robot.alliance)) fail('robot identity')
    if (robot.team != null && !/^[0-9]{1,5}[A-Z]?$/.test(robot.team)) fail('team number')
    ids.add(robot.id)
    if (!Array.isArray(robot.positions)) fail('position series')
    let previous = -1
    for (const point of robot.positions) {
      positions++
      if (!finite(point.t) || point.t < 0 || point.t > input.durationSeconds || point.t <= previous) fail('ordered timestamps')
      previous = point.t
      const unknown = point.x === null && point.y === null
      if (!unknown && (!finite(point.x) || !finite(point.y) || point.x < 0 || point.y < 0 || point.x > input.field.width || point.y > input.field.height)) fail('position bounds')
      if (point.confidence != null && (!finite(point.confidence) || point.confidence < 0 || point.confidence > 1)) fail('confidence')
      if (point.heading != null && !finite(point.heading)) fail('heading')
    }
  }
  if (positions > 50000) fail('position budget')
  for (const event of input.events || []) if (!finite(event.t) || event.t < 0 || event.t > input.durationSeconds || typeof event.type !== 'string' || event.type.length > 80 || (event.robotId != null && !ids.has(event.robotId))) fail('event marker')
  if (!Array.isArray(input.phases || []) || (input.phases || []).length > 20) fail('phase markers')
  for (const phase of input.phases || []) if (!finite(phase.start) || phase.start < 0 || phase.start > input.durationSeconds || typeof phase.label !== 'string' || phase.label.length > 80) fail('phase marker')
  if (input.source.videoUrl) approvedVideo(input.source.videoUrl)
  if (input.source.videoOffsetSeconds != null && (!finite(input.source.videoOffsetSeconds) || Math.abs(input.source.videoOffsetSeconds) > 86400)) fail('video synchronization')
  if (JSON.stringify(input).length > 2 * 1024 * 1024) fail('file budget')
  return structuredClone(input)
}
export function positionAt(positions, time, maxGap = 1) {
  let low = 0, high = positions.length
  while (low < high) { const middle = (low + high) >>> 1; if (positions[middle].t < time) low = middle + 1; else high = middle }
  const index = low
  if (index >= positions.length) return null
  const next = positions[index]
  if (next.t === time) return next.x == null ? null : { ...next, interpolated: false }
  const previous = positions[index - 1]
  if (!previous || previous.x == null || next.x == null || next.t - previous.t > maxGap) return null
  const fraction = (time - previous.t) / (next.t - previous.t)
  return { t: time, x: previous.x + fraction * (next.x - previous.x), y: previous.y + fraction * (next.y - previous.y), confidence: previous.confidence == null || next.confidence == null ? null : Math.min(previous.confidence, next.confidence), interpolated: true }
}
export function replayLabel(replay) {
  return replay.source.kind === 'simulated' ? 'Hypothetical simulated replay' : replay.source.kind === 'actual-video' ? 'Source video — reconstruction unavailable unless supplied' : replay.source.reviewed ? 'Reviewed reconstruction — not official scoring' : 'Unreviewed reconstruction — observations require review'
}
