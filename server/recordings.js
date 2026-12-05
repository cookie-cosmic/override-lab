import { createHash } from 'node:crypto'
import { getEvent, getMatches, listVideos, listMatchMedia } from './db.js'
import { buildRecordingIndex } from '../shared/recordings.js'
export function eventRecordings(sku) {
  const event = getEvent(sku)
  if (!event) throw Object.assign(new Error('Open this event from Events first.'), { status: 404 })
  let provenance = null
  try { provenance = JSON.parse(event.raw)?._provenance } catch { /* Unidentified archive source. */ }
  const result = buildRecordingIndex({ event: { ...event, upstreamVerified: provenance?.provider === 'robotevents' }, matches: getMatches(sku), videos: listVideos(sku), media: listMatchMedia(sku) })
  return { ...result, sourceUpdatedAt: event.ingested_at, contentVersion: createHash('sha256').update(JSON.stringify(result)).digest('hex') }
}
