import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { capabilityProfile } from '../src/strategy/capabilities.js'
process.env.VEX_DB = ':memory:'
process.env.VEX_DATA_DIR = mkdtempSync(join(tmpdir(), 'replay-evidence-'))
const { db, all } = await import('../server/db.js')
const { registerSeasons } = await import('../server/season-registry.js')
const { handleWorkspace } = await import('../server/routes-access.js')
const { extractReplayEvidence, promoteReplayEvidence } = await import('../server/replay-evidence.js')
registerSeasons([{ id: 9101, name: 'Synthetic Override fixture', start: '2026-01-01', end: '2026-12-01', program: { code: 'V5RC' } }, { id: 9102, name: 'Synthetic unknown game', start: '2027-01-01', end: '2027-12-01', program: { code: 'V5RC' } }])
const access = { kind: 'team', team: '1A', features: ['streamAnalysis', 'simulation'] }
async function route(method, path = 'replays', payload = null, season = '9101', identity = access) {
  const url = new URL(`http://localhost/api/workspace/${path}?season=${season}`)
  const req = Readable.from(payload ? [Buffer.from(JSON.stringify(payload))] : []); req.headers = {}
  let result
  const res = { writeHead(status) { this.status = status }, end(value) { result = { status: this.status, body: JSON.parse(value) } } }
  await handleWorkspace(req, res, url, ['workspace', ...path.split('/')], url.searchParams, method, identity)
  return result
}
let counter = 0
const fixture = () => ({ formatVersion: 1, seasonId: '9101', durationSeconds: 20, source: { kind: 'manual', reviewed: true }, rulesVersion: 'synthetic-fixture', gameDefinitionVersion: 'synthetic-fixture', field: { width: 1, height: 1, units: 'normalized' }, robots: [{ id: 'r1', team: '1A', alliance: 'red', positions: [] }], events: [{ type: 'capability-observation', observationId: `synthetic-observation-${++counter}`, robotId: 'r1', t: 10, startSeconds: 0, endSeconds: 10, metric: 'cycleSeconds', value: 10, revision: 'current', observedAt: new Date(Date.now() - 60000).toISOString() }] })
const save = async (replay, correctionOf = null, season = '9101') => (await route('POST', 'replays', { replay, correctionOf }, season)).body.record
const active = async () => (await route('GET', 'strategy-observations')).body.records

test('reviewed real observations update private priors once and retain source provenance', async () => {
  const record = await save(fixture())
  const first = promoteReplayEvidence('1A', record.id)
  assert.equal(first.created, 1)
  assert.equal(promoteReplayEvidence('1A', record.id).created, 0)
  const rows = await active(), profile = capabilityProfile('1A', { observations: rows })
  assert.equal(profile.metrics.cycleSeconds.observations, 1)
  assert.equal(rows[0].source, 'team-reviewed-replay'); assert.equal(rows[0].sourceReplayId, record.id)
  assert.equal(rows[0].seasonId, '9101')
  assert.throws(() => promoteReplayEvidence('2B', record.id), error => error.status === 404)
})
test('corrected evidence supersedes earlier estimates without deleting raw records or double counting', async () => {
  const replay = fixture(), record = await save(replay)
  promoteReplayEvidence('1A', record.id)
  const modified = structuredClone(replay); Object.assign(modified.events[0], { value: 8, t: 8, endSeconds: 8 })
  const correction = await save(modified, record.id)
  const result = promoteReplayEvidence('1A', correction.id)
  assert.equal(result.created, 1); assert.equal(result.superseded, 1)
  const rows = (await active()).filter(row => row.observationId === replay.events[0].observationId)
  assert.equal(rows.length, 1); assert.equal(rows[0].value, 8)
  assert.equal(all('SELECT * FROM replay_evidence_links WHERE root_id=?', record.id).length, 2)
  assert.throws(() => promoteReplayEvidence('1A', record.id), error => error.status === 409)
  const sibling = await save(replay, record.id)
  assert.throws(() => promoteReplayEvidence('1A', sibling.id), error => error.status === 409)
  const duplicate = await save(replay)
  assert.throws(() => promoteReplayEvidence('1A', duplicate.id), error => error.status === 409)
  const bundle = await route('GET', 'all')
  assert.equal(bundle.body.collections['strategy-observations'].filter(row => row.observationId === replay.events[0].observationId).length, 1)
})
test('deleting a source retracts learning and restoration requires an explicit reviewed correction', async () => {
  const replay = fixture(), record = await save(replay); promoteReplayEvidence('1A', record.id)
  await route('DELETE', `replays/${record.id}`)
  assert.equal((await active()).some(row => row.sourceReplayId === record.id), false)
  assert.throws(() => promoteReplayEvidence('1A', record.id), error => error.status === 404)
  await route('POST', `replays/${record.id}/restore`, {})
  assert.throws(() => promoteReplayEvidence('1A', record.id), error => error.status === 409)
  const correction = await save(replay, record.id); assert.equal(promoteReplayEvidence('1A', correction.id).created, 1)
})
test('simulations, unreviewed sources and unsupported seasons cannot train real capability estimates', async () => {
  for (const kind of ['simulated', 'actual-video']) {
    const replay = fixture(); replay.source.kind = kind
    assert.throws(() => promoteReplayEvidence('1A', 'missing'), error => error.status === 404)
    const record = await save(replay); assert.throws(() => promoteReplayEvidence('1A', record.id), /Only reviewed real/)
  }
  const unreviewed = fixture(); unreviewed.source.reviewed = false
  const record = await save(unreviewed); assert.throws(() => promoteReplayEvidence('1A', record.id), /team-reviewed revision/)
  const unknown = fixture(); unknown.seasonId = '9102'
  const future = await save(unknown, null, '9102'); assert.throws(() => promoteReplayEvidence('1A', future.id), /game configuration is pending/)
  const noSimulation = { ...access, features: ['streamAnalysis'] }
  assert.equal((await route('POST', `replays/${record.id}/promote`, {}, '9101', noSimulation)).status, 403)
})
test('measured intervals, attempt outcomes, build revisions and observation dates are validated', () => {
  for (const mutate of [m => { m.value = 9 }, m => { m.endSeconds = 21 }, m => { m.revision = '' }, m => { m.observedAt = 'not-a-date' }, m => { m.observedAt = new Date(Date.now() + 3600000).toISOString() }, m => { m.metric = 'scoringSuccess'; m.value = 0.8 }]) {
    const replay = fixture(); mutate(replay.events[0]); assert.throws(() => extractReplayEvidence(replay))
  }
  const replay = fixture(); replay.events.push({ ...replay.events[0] }); assert.throws(() => extractReplayEvidence(replay), /distinct stable IDs/)
})
test.after(() => db.close())
