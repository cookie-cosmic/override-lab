import test from 'node:test'
import assert from 'node:assert/strict'
import { approvedVideo, positionAt, replayLabel, validateReplay } from '../shared/replay.js'
const fixture = () => ({ formatVersion: 1, seasonId: 'V5RC:9001', durationSeconds: 20, rulesVersion: 'synthetic-fixture', gameDefinitionVersion: 'synthetic-fixture', source: { kind: 'manual', reviewed: false }, field: { width: 1, height: 1, units: 'normalized' }, robots: [{ id: 'r1', team: '1A', alliance: 'red', positions: [{ t: 0, x: 0, y: 0, confidence: 0.8 }, { t: 1, x: 1, y: 1, confidence: 0.6 }, { t: 2, x: null, y: null }, { t: 3, x: 0.5, y: 0.5 }, { t: 10, x: 0, y: 0 }] }], events: [], phases: [] })
test('portable observed and simulated sources remain explicit and cannot certify scoring', () => {
  const replay = validateReplay(fixture()); assert.match(replayLabel(replay), /Unreviewed/)
  replay.source.reviewed = true; assert.match(replayLabel(replay), /Reviewed reconstruction — not official scoring/)
  replay.source.kind = 'simulated'; assert.match(replayLabel(replay), /Hypothetical/)
  replay.officialResult = { red: 10, blue: 20 }; assert.throws(() => validateReplay(replay), /simulation cannot claim official/)
  const original = fixture(), clone = validateReplay(original); clone.robots[0].positions[0].x = 1; assert.equal(original.robots[0].positions[0].x, 0)
})
test('only adjacent observed samples interpolate; unknown and uncovered intervals stay unknown', () => {
  const points = fixture().robots[0].positions
  assert.deepEqual(positionAt(points, 0.5), { t: 0.5, x: 0.5, y: 0.5, confidence: 0.6, interpolated: true })
  for (const t of [-1, 1.5, 2, 2.5, 4, 9, 11]) assert.equal(positionAt(points, t), null, `unknown at ${t}`)
  assert.equal(positionAt(points, 10).interpolated, false); assert.equal(positionAt([], 0), null)
})
test('replay validation rejects bounds, unordered samples, ambiguous IDs and oversized payloads', () => {
  for (const mutate of [r => { r.robots[0].positions[1].t = 0 }, r => { r.robots[0].positions[0].x = 2 }, r => { r.robots[0].positions[0].confidence = 2 }, r => { r.robots.push(r.robots[0]) }, r => { r.robots[0].id = '__proto__' }, r => { r.durationSeconds = 0 }, r => { r.source.reviewed = 'yes' }, r => { r.rulesVersion = '' }, r => { r.events = [{ t: 21, type: 'outside' }] }, r => { r.extra = 'x'.repeat(2 * 1024 * 1024) }]) { const replay = fixture(); mutate(replay); assert.throws(() => validateReplay(replay)) }
})
test('video references canonicalize supported IDs and reject unrelated or executable origins', () => {
  for (const url of ['https://youtu.be/abcdefghijk?t=2', 'https://www.youtube.com/live/abcdefghijk', 'https://youtube.com/watch?v=abcdefghijk']) assert.equal(approvedVideo(url).embed, 'https://www.youtube-nocookie.com/embed/abcdefghijk')
  for (const url of ['javascript:alert(1)', 'https://youtube.com.evil.test/watch?v=abcdefghijk', 'https://user:pass@youtube.com/watch?v=abcdefghijk', 'http://youtu.be/abcdefghijk', 'https://youtube.com:8443/watch?v=abcdefghijk', 'https://example.com/abcdefghijk']) assert.throws(() => approvedVideo(url))
})
test('high-density trajectories use bounded binary position lookup without changing gap semantics', () => {
  const points = Array.from({ length: 50000 }, (_, i) => ({ t: i / 1000, x: i / 50000, y: 0.5 }))
  const p = positionAt(points, 25.0005); assert.ok(Math.abs(p.x - 0.50001) < 1e-9); assert.equal(p.interpolated, true)
})
