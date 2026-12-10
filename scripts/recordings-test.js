import test from 'node:test'
import assert from 'node:assert/strict'
import { recordingReference, buildRecordingIndex, estimateScheduleAlignments } from '../shared/recordings.js'
const event = { sku: 'SYNTHETIC', name: 'Synthetic event', season: 'Synthetic season', upstreamVerified: true }
const match = (key, extra = {}) => ({ match_key: key, field: 'Field 1', division: 'Synthetic division', round: 2, matchnum: 1, red1: '1A', blue1: '2B', red_score: 10, blue_score: 5, ...extra })
const video = (id, extra = {}) => ({ id, youtube_id: 'abcdefghijk', field: 'Field 1', stream_start: '2026-12-01T10:00:00Z', ...extra })
test('supported recording references retain explicit timestamps and reject lookalike URLs', () => {
  assert.equal(recordingReference('https://youtu.be/abcdefghijk?t=1h2m3s').timestampSeconds, 3723)
  assert.equal(recordingReference('https://youtube.com/watch?v=abcdefghijk#t=40').timestampSeconds, 40)
  assert.equal(recordingReference('abcdefghijk').timestampSeconds, null)
  assert.equal(recordingReference('https://youtu.be/abcdefghijk?t=bad').timestampSeconds, null)
  for (const input of ['https://youtube.com.evil.test/watch?v=abcdefghijk', 'javascript:alert(1)', 'https://example.com/?v=abcdefghijk', {}, null]) assert.equal(recordingReference(input), null)
})
test('archive discovery deduplicates videos while retaining distinct match references', () => {
  const result = buildRecordingIndex({ event, matches: [match('one', { video: 'https://youtu.be/abcdefghijk?t=30' }), match('two', { video: 'https://youtube.com/watch?v=abcdefghijk&t=60' })], videos: [video(1)], media: [] })
  assert.equal(result.candidates.length, 1); assert.equal(result.candidates[0].matchReferences, 2)
  assert.equal(result.matches[0].references[0].timestampSeconds, 30)
  assert.equal(result.matches[1].references[0].timestampBasis, 'source-link')
  assert.equal(result.matches[0].references[0].verifiedTimestamp, false)
  assert.equal(result.coverage.availabilityChecked, false)
})
test('event streams and familiar titles never fabricate match association or start time', () => {
  const result = buildRecordingIndex({ event, matches: [match('one')], videos: [video(1, { label: 'Match 1 · 1A vs 2B', notes: 'not part of the public index' })] })
  assert.equal(result.candidates.length, 1); assert.equal(result.matches[0].state, 'unavailable')
  assert.equal(result.matches[0].references.length, 0); assert.equal(JSON.stringify(result).includes('not part of the public index'), false)
})
test('foreign video mappings and unsupported sources cannot enter an event index', () => {
  const result = buildRecordingIndex({ event, matches: [match('one', { video: 'https://evil.test' })], videos: [video(1)], media: [{ match_key: 'one', video_id: 99, seek_s: 20 }] })
  assert.equal(result.matches[0].references.length, 0)
  const unverified = buildRecordingIndex({ event: { ...event, upstreamVerified: false }, matches: [match('two', { video: 'abcdefghijk' })] })
  assert.equal(unverified.matches[0].references[0].source, 'archived-match-link')
})
test('schedule-derived and manually adjusted offsets remain estimates despite old confidence values', () => {
  const result = buildRecordingIndex({ event, matches: [match('one')], videos: [video(1)], media: [{ match_key: 'one', video_id: 1, seek_s: 40, confidence: 0.99, source: 'auto+manual' }] })
  const reference = result.matches[0].references[0]
  assert.equal(reference.timestampBasis, 'schedule-estimate'); assert.equal(reference.verifiedTimestamp, false)
  assert.equal(reference.confidence, undefined)
  const wrongField = buildRecordingIndex({ event, matches: [match('one', { field: 'Field 2' })], videos: [video(1)], media: [{ match_key: 'one', video_id: 1, seek_s: 40, source: 'auto' }] })
  assert.equal(wrongField.matches[0].references.length, 0, 'legacy cross-field auto guesses must not become match references')
})
test('schedule alignment skips wrong fields, unknown fields and overlapping multi-day streams', () => {
  const pending = match('one', { scheduled: '2026-12-01T10:01:00Z' })
  const aligned = estimateScheduleAlignments([pending], [video(1)], {})
  assert.equal(aligned.alignments[0].seek_s, 60); assert.equal(aligned.alignments[0].confidence, null)
  for (const [m, videos] of [[{ ...pending, field: 'Field 2' }, [video(1)]], [{ ...pending, field: null }, [video(1)]], [pending, [video(1), video(2)]], [pending, [video(1, { duration_s: 30 })]]]) assert.equal(estimateScheduleAlignments([m], videos).alignments.length, 0)
  const days = [video(1, { duration_s: 3600 }), video(2, { stream_start: '2026-12-02T10:00:00Z' })]
  assert.equal(estimateScheduleAlignments([{ ...pending, scheduled: '2026-12-02T10:01:00Z' }], days).alignments[0].video_id, 2)
})
test('match result presence and timestamp absence stay independent', () => {
  const result = buildRecordingIndex({ event, matches: [match('one', { video: 'abcdefghijk', red_score: null, blue_score: null })] })
  assert.equal(result.matches[0].completed, false); assert.equal(result.matches[0].references[0].timestampSeconds, null)
})
