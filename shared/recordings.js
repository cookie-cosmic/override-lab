import { approvedVideo } from './replay.js'

function seconds(value) {
  if (value == null || value === '') return null
  if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value)
  const match = String(value).match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?$/)
  return match && match.slice(1).some(Boolean) ? Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0) : null
}
export function recordingReference(input) {
  if (typeof input !== 'string' || input.length > 2000) return null
  const value = input.trim()
  const url = /^[A-Za-z0-9_-]{11}$/.test(value) ? `https://www.youtube.com/watch?v=${value}` : value
  try {
    const parsed = new URL(url), video = approvedVideo(url)
    const start = seconds(parsed.searchParams.get('t') ?? parsed.searchParams.get('start') ?? new URLSearchParams(parsed.hash.slice(1)).get('t'))
    return { videoId: video.id, url: video.url, timestampSeconds: Number.isFinite(start) && start >= 0 && start <= 7 * 86400 ? start : null }
  } catch { return null }
}

// Only explicit archived associations become match references. Event streams are never
// attached to a match merely because their title, time, field or team resembles it.
export function buildRecordingIndex({ event, matches = [], videos = [], media = [] }) {
  const candidates = new Map(), associations = new Map()
  const sku = event.sku
  const add = (reference, source, metadata = {}) => {
    const id = `${sku}:${reference.videoId}`
    let candidate = candidates.get(id)
    if (!candidate) {
      candidate = { id: `${sku}:${reference.videoId}`, videoId: reference.videoId, url: reference.url, label: String(metadata.label || 'Linked competition video').slice(0, 180), field: metadata.field || null, availability: 'unchecked', sources: [], matchReferences: 0 }
      candidates.set(id, candidate)
    }
    if (!candidate.sources.includes(source)) candidate.sources.push(source)
    return candidate
  }
  const videoRows = new Map()
  for (const row of videos.slice(0, 2000)) {
    const reference = recordingReference(row.youtube_id)
    if (!reference) continue
    add(reference, 'user-submitted-event-link', row)
    videoRows.set(row.id, { ...row, reference })
  }
  const alignment = new Map(media.map(row => [row.match_key, row]))
  for (const match of matches.slice(0, 10000)) {
    const choices = []
    const direct = recordingReference(match.video)
    if (direct) {
      const source = event.upstreamVerified ? 'upstream-match-link' : 'archived-match-link'
      const candidate = add(direct, source)
      choices.push({ candidateId: candidate.id, url: direct.url, timestampSeconds: direct.timestampSeconds, timestampBasis: direct.timestampSeconds == null ? 'unknown' : 'source-link', source, verifiedTimestamp: false })
    }
    const mapped = alignment.get(match.match_key), row = mapped && videoRows.get(mapped.video_id)
    const automatic = mapped && ['auto', 'auto+manual'].includes(mapped.source)
    const fieldCompatible = row && (!row.field || (match.field && row.field === match.field))
    if (row && (!automatic || fieldCompatible)) {
      const seek = Number.isFinite(mapped.seek_s) && mapped.seek_s >= 0 && (!row.duration_s || mapped.seek_s <= row.duration_s) ? mapped.seek_s : null
      const source = ['auto', 'auto+manual'].includes(mapped.source) ? 'schedule-alignment' : 'user-alignment'
      const candidate = add(row.reference, 'user-submitted-event-link', row)
      if (!choices.some(choice => choice.candidateId === candidate.id && choice.timestampSeconds === seek)) choices.push({ candidateId: candidate.id, url: row.reference.url, timestampSeconds: seek, timestampBasis: seek == null ? 'unknown' : source === 'schedule-alignment' ? 'schedule-estimate' : 'user-alignment', source, verifiedTimestamp: false })
    }
    for (const id of new Set(choices.map(choice => choice.candidateId))) candidates.get(id).matchReferences++
    associations.set(match.match_key, { matchKey: match.match_key, matchNumber: match.matchnum, round: match.round, division: match.division || null, field: match.field || null, teams: [match.red1, match.red2, match.red3, match.blue1, match.blue2, match.blue3].filter(Boolean), completed: match.red_score != null && match.blue_score != null, state: choices.length ? 'linked' : 'unavailable', references: choices })
  }
  return { event: { sku, name: event.name, season: event.season }, candidates: [...candidates.values()], matches: [...associations.values()], coverage: { matches: associations.size, linked: [...associations.values()].filter(row => row.references.length).length, truncated: matches.length > 10000 || videos.length > 2000, availabilityChecked: false, note: 'Links come from archived match references and submitted event streams. No title search, match-start inference, remote availability verification or video download was performed.' } }
}

export function estimateScheduleAlignments(matches, videos, offsets = {}) {
  const alignments = []; let skipped = 0
  const supported = videos.filter(video => recordingReference(video.youtube_id))
  for (const match of matches) {
    const at = Date.parse(match.scheduled || '')
    if (!Number.isFinite(at)) { skipped++; continue }
    const exact = match.field ? supported.filter(video => video.field && video.field === match.field) : []
    const scoped = exact.length ? exact : supported.filter(video => !video.field)
    const eligible = scoped.flatMap(video => {
      const start = Date.parse(video.stream_start || ''), offset = Number(offsets[video.id] ?? 0)
      if (!Number.isFinite(start) || !Number.isFinite(offset) || Math.abs(offset) > 86400) return []
      const seek = Math.round((at - start) / 1000 + offset)
      if (seek < 0 || (Number.isFinite(video.duration_s) && seek > video.duration_s)) return []
      return [{ match_key: match.match_key, video_id: video.id, offset_s: offset, seek_s: seek, confidence: null, source: offset ? 'auto+manual' : 'auto' }]
    })
    if (eligible.length === 1) alignments.push(eligible[0]); else skipped++
  }
  return { alignments, skipped }
}
