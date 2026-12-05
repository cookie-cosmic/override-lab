import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { EventsProvider } from '../server/providers/events.js'
import { RobotEvents } from '../server/ingest/robotevents.js'
import { validateGameDefinition, scoreDeclarativeGame } from '../shared/game-definition.js'

process.env.VEX_DATA_DIR = process.env.INFINITY_TEST_DATA_DIR || mkdtempSync(join(tmpdir(), 'infinity-foundation-'))
const { db, run, get } = await import('../server/db.js')
const { registerSeasons, listSeasons, getSeason, seasonSummary, seasonCapabilities } = await import('../server/season-registry.js')
const { cachedHistory } = await import('../server/history.js')
const { enqueueDiscovery, claimJob, renewJob, finishJob, jobSummary, runNextDiscoveryJob, discoveryPauseStatus } = await import('../server/sync-jobs.js')
const { requestHistory } = await import('../src/team/history-cache.js')
const { percentile, performanceShape, deduplicateAwards, teamDossier } = await import('../server/team-dossier.js')
const { buildSeasonRatings } = await import('../server/season-ratings.js')
const fixture = (id, name, start) => ({ id, name, start, end: start, program: { code: 'V5RC' } })
const reply = (data = [], status = 200, headers = {}) => new Response(JSON.stringify({ data }), { status, headers })
let tokenCounter = 0
const provider = options => new EventsProvider(`synthetic-provider-${++tokenCounter}`, { sleep: async () => {}, random: () => 0, ...options })

test('future discovery is idempotent, independent and nondestructive', () => {
  run('INSERT OR REPLACE INTO meta(key,value) VALUES(?,?)', 'preserve-fixture', 'retained')
  registerSeasons([fixture(9001, 'Synthetic Orbital', '2028-05-01'), fixture(9002, 'Synthetic Bridge', '2029-05-01')])
  registerSeasons([fixture(9001, 'Synthetic Orbital', '2028-05-01'), fixture(9002, 'Synthetic Bridge', '2029-05-01')])
  assert.equal(listSeasons().length, 2)
  assert.equal(get('SELECT COUNT(*) n FROM season_registry_audit').n, 2)
  assert.equal(get('SELECT value FROM meta WHERE key=?', 'preserve-fixture').value, 'retained')
  const shape = seasonSummary(listSeasons(), Date.parse('2029-01-01'))
  assert.equal(shape.activeCompetition.id, 9001)
  assert.equal(shape.latestAnnounced.id, 9002)
  assert.equal(shape.upcoming.length, 1)
  assert.equal(seasonCapabilities(getSeason(9002)).statistics, 'available')
  assert.equal(seasonCapabilities(getSeason(9002)).tacticalSimulation, 'configuration pending')
  assert.equal(getSeason(9002).rulesVersions.length, 0)
})
test('invalid discovery rolls back without partially adding metadata', () => {
  assert.throws(() => registerSeasons([fixture(9003, 'Valid', '2030-01-01'), fixture(9004, '', 'invalid')]))
  assert.equal(getSeason(9003), null)
})
test('metadata corrections preserve reviewed rules', () => {
  const row = getSeason(9001); row.rulesVersions = ['reviewed-fixture']
  run('UPDATE season_registry SET data=? WHERE id=?', JSON.stringify(row), row.registryId)
  registerSeasons([fixture(9001, 'Corrected Orbital', '2028-05-01')])
  assert.deepEqual(getSeason(9001).rulesVersions, ['reviewed-fixture'])
})
test('team history never mixes seasons or returns an arbitrary default', () => {
  for (const id of [9001, 9002]) run('INSERT INTO team_history VALUES(?,?,?,?)', '1A', String(id), JSON.stringify({ seasonId: id, matches: id === 9001 ? 20 : 0 }), new Date().toISOString())
  assert.equal(cachedHistory('1A', 9001).matches, 20)
  assert.equal(cachedHistory('1A', 9002).matches, 0)
  assert.equal(cachedHistory('1A'), null)
  run('INSERT INTO team_history VALUES(?,?,?,?)', '2A', '9002', 'not-json', new Date().toISOString())
  assert.equal(cachedHistory('2A', 9002), null)
})
test('job leases, restart recovery and idempotency prevent duplicate execution', () => {
  const now = 1000
  const a = enqueueDiscovery('fixture-idempotency', now), b = enqueueDiscovery('fixture-idempotency', now)
  assert.equal(a.id, b.id)
  const job = claimJob(now, 100)
  assert.equal(claimJob(now + 20), null)
  const recovered = claimJob(now + 101)
  assert.equal(recovered.id, job.id)
  assert.equal(finishJob(job, { success: true, now: now + 102 }), 0, 'expired lease cannot complete a recovered job')
  assert.equal(finishJob(recovered, { success: true, now: now + 102 }), 1)
  assert.equal(jobSummary()[0].status, 'succeeded')
})
test('failed jobs enter bounded retry state', () => {
  enqueueDiscovery('failure-fixture', 2000)
  const job = claimJob(2000)
  finishJob(job, { success: false, errorCode: 'network_or_timeout', now: 2001 })
  const row = get('SELECT * FROM sync_jobs WHERE id=?', job.id)
  assert.equal(row.status, 'retry'); assert.ok(row.next_run > 2001)
})
test('provider deduplicates and caches requests without leaking credentials', async () => {
  let calls = 0
  const p = provider({ fetcher: async () => { calls++; await new Promise(resolve => setTimeout(resolve, 5)); return reply([{ id: 1 }]) } })
  const out = await Promise.all([p.get('/seasons'), p.get('/seasons')])
  assert.deepEqual(out[0], out[1]); await p.get('/seasons'); assert.equal(calls, 1)
  assert.equal(JSON.stringify(p.health()).includes('synthetic-provider'), false)
})

test('expired workers cannot renew or finish, and repeated crash recovery stops at five claims', () => {
  run('DELETE FROM sync_jobs')
  enqueueDiscovery('lease-renewal-fixture', 1000)
  const job = claimJob(1000, 100)
  assert.equal(renewJob(job, 1050, 100), 1)
  assert.equal(claimJob(1110), null)
  assert.equal(renewJob(job, 1151), 0)
  assert.equal(finishJob(job, { success: true, now: 1151 }), 0)
  for (let i = 0; i < 4; i++) assert.ok(claimJob(1200 + i * 10, 1))
  assert.equal(claimJob(1250), null)
  assert.equal(get('SELECT status FROM sync_jobs').status, 'failed')
  assert.equal(get('SELECT attempts FROM sync_jobs').attempts, 5)
})
test('a failed durable checkpoint prevents upstream work from starting', async () => {
  run('DELETE FROM sync_jobs')
  enqueueDiscovery('checkpoint-failure-fixture')
  let requested = false
  await assert.rejects(runNextDiscoveryJob({ checkpoint: async () => { throw new Error('synthetic unavailable recovery store') }, discover: async () => { requested = true } }), /synthetic unavailable recovery store/)
  assert.equal(requested, false)
  assert.equal(get('SELECT status FROM sync_jobs').status, 'running')
  run('DELETE FROM sync_jobs')
})
test('credential rejection pauses future automatic jobs until the server credential changes', async () => {
  const previous = process.env.ROBOTEVENTS_TOKEN
  run('DELETE FROM sync_jobs')
  run('DELETE FROM meta WHERE key=?', 'seasons:paused-credential')
  try {
    process.env.ROBOTEVENTS_TOKEN = 'synthetic-discovery-credential-a'
    assert.ok(enqueueDiscovery())
    let checkpointed = false, requests = 0
    const result = await runNextDiscoveryJob({ checkpoint: async () => { checkpointed = get("SELECT status FROM sync_jobs").status === 'running' }, discover: async () => { assert.equal(checkpointed, true); requests++; return { stale: true, httpStatus: 401, status: 'upstream_http' } } })
    assert.equal(result.status, 'failed'); assert.equal(requests, 1)
    assert.equal(discoveryPauseStatus().seasons, true); assert.equal(enqueueDiscovery(undefined, Date.now() + 86400000), null)
    process.env.ROBOTEVENTS_TOKEN = 'synthetic-discovery-credential-b'
    assert.equal(discoveryPauseStatus().seasons, false); assert.ok(enqueueDiscovery())
    assert.equal(JSON.stringify(jobSummary()).includes('synthetic-discovery-credential'), false)
  } finally {
    if (previous == null) delete process.env.ROBOTEVENTS_TOKEN; else process.env.ROBOTEVENTS_TOKEN = previous
    run('DELETE FROM meta WHERE key=?', 'seasons:paused-credential'); run('DELETE FROM sync_jobs')
  }
})
test('provider never retries authorization errors or malformed payloads', async () => {
  for (const status of [401, 403, 422]) {
    let calls = 0
    const p = provider({ fetcher: async () => { calls++; return reply([], status) } })
    await assert.rejects(p.get('/teams'), error => error.status === status)
    assert.equal(calls, 1)
  }
  let calls = 0
  const bad = provider({ fetcher: async () => { calls++; return new Response('{}') } })
  await assert.rejects(bad.get('/seasons'), error => error.code === 'invalid_payload'); assert.equal(calls, 1)
})
test('rate limiting honors Retry-After and then recovers', async () => {
  const delays = []; let calls = 0
  const p = provider({ sleep: async ms => delays.push(ms), fetcher: async () => ++calls === 1 ? reply([], 429, { 'retry-after': '2' }) : reply([{ id: 1 }]) })
  assert.equal((await p.get('/seasons')).data.length, 1)
  assert.ok(delays.some(ms => ms >= 2000)); assert.equal(calls, 2)
})
test('provider limits concurrency and opens its circuit after repeated outages', async () => {
  let running = 0, maximum = 0
  const p = provider({ fetcher: async () => { running++; maximum = Math.max(maximum, running); await new Promise(resolve => setTimeout(resolve, 5)); running--; return reply() } })
  await Promise.all(Array.from({ length: 10 }, (_, i) => p.get(`/teams/${i}`)))
  assert.ok(maximum <= 2)
  const failing = provider({ fetcher: async () => reply([], 503) })
  for (let i = 0; i < 3; i++) await assert.rejects(failing.get(`/events/${i}`))
  await assert.rejects(failing.get('/events/last'), error => error.code === 'circuit_open')
})
test('browser history cache partitions seasons', async () => {
  const old = await requestHistory('123A', async () => ({ matches: 30 }), { context: '9001' })
  const current = await requestHistory('123A', async () => ({ matches: 0 }), { context: '9002' })
  assert.equal(old.matches, 30); assert.equal(current.matches, 0)
})
test('numeric-only team numbers are not misread as upstream team IDs', async () => {
  const client = new RobotEvents('synthetic-numeric-team')
  client.get = async () => ({ data: [{ number: '1234', id: 9, program: { code: 'VIQRC' } }, { number: '1234', id: 7, program: { code: 'V5RC' } }] })
  client.paged = async pathname => [{ pathname }]
  assert.equal((await client.eventsForTeam('1234', 9001))[0].pathname, '/teams/7/events')
})
test('a structurally different future game validates without Override objects or scoring', () => {
  // Synthetic fixture; the URL is provenance-format testing, not a claim this game exists.
  const future = { id: 'synthetic-bridge', seasonId: 'V5RC:9002', version: 'fixture-1',
    sourceUrl: 'https://manuals.vex.com/synthetic-test-only/', field: { width: 8, height: 16, units: 'feet' },
    phases: [{ id: 'autonomous', seconds: 20 }, { id: 'driver', seconds: 100 }],
    objects: [{ type: 'sphere', quantity: 3 }], zones: [{ id: 'north-basket' }, { id: 'south-basket' }],
    scoring: [{ mechanic: 'object-in-zone', object: 'sphere', zone: 'north-basket', points: 3, beneficiary: 'red' }, { mechanic: 'object-in-zone', object: 'sphere', zone: 'south-basket', points: 7, beneficiary: 'blue' }] }
  validateGameDefinition(future)
  assert.deepEqual(scoreDeclarativeGame(future, { objects: [{ id: '1', type: 'sphere', zone: 'north-basket' }, { id: '2', type: 'sphere', zone: 'south-basket' }] }), { red: 3, blue: 7, margin: -4, gameVersion: 'fixture-1' })
  assert.throws(() => scoreDeclarativeGame(future, { objects: Array.from({ length: 4 }, (_, i) => ({ id: String(i), type: 'sphere' })) }), /conservation/)
  assert.throws(() => scoreDeclarativeGame(future, { objects: [{ id: '1', type: 'sphere' }, { id: '1', type: 'sphere' }] }), /Duplicate/)
  assert.throws(() => validateGameDefinition({ ...future, scoring: [{ mechanic: 'external-code' }] }), /reviewed adapter/)
})
test('registration end dates never become implicit access revocation dates', async () => {
  const start = new Date(Date.now() - 30 * 86400000).toISOString()
  registerSeasons([fixture(9010, 'Synthetic registration-closed competition', start)])
  const oldToken = process.env.ROBOTEVENTS_TOKEN
  process.env.ROBOTEVENTS_TOKEN = ''
  const { seasonWindow } = await import('../server/access.js')
  const window = await seasonWindow()
  assert.equal(window.end, null)
  assert.equal(window.registrationEnd, start)
  if (oldToken === undefined) delete process.env.ROBOTEVENTS_TOKEN; else process.env.ROBOTEVENTS_TOKEN = oldToken
})
test('performance shape never fills missing dimensions with cohort averages', () => {
  assert.equal(percentile(null, [1, 2, 3, 4, 5]), null)
  assert.equal(percentile(2, [1, 2, 3]), null)
  assert.equal(percentile(3, [1, 2, 3, 4, 5]), 50)
  const shape = performanceShape({ matches: 0, avgScore: null }, [])
  assert.ok(shape.every(axis => axis.percentile === null))
  assert.equal(shape.find(axis => axis.id === 'allianceScore').raw, null)
})
test('awards deduplicate by event, team, season and actual award name', () => {
  const row = { sku: 'FIXTURE', team: '1A', name: 'Synthetic award', season: 'Synthetic season', provider: 'synthetic' }
  const rows = deduplicateAwards([row, row, { ...row, sku: 'ANOTHER-FIXTURE' }])
  assert.equal(rows.length, 2)
  assert.equal(rows[0].verified, false)
})
test('team dossier isolates seasons and never reads private workspace intelligence', async () => {
  const { upsertEventBundle } = await import('../server/db.js')
  const { create } = await import('../server/workspace.js')
  const season = getSeason(9002)
  const event = { sku: 'DOSSIER-FIXTURE', name: 'Synthetic dossier event', program: 'V5RC', season: season.name, start_date: '2029-06-01' }
  const bundle = { event, teams: [{ number: '1A', name: 'Synthetic robot', region: 'Fixture Region' }], awards: [{ team: '1A', name: 'Synthetic award' }, { team: '1A', name: 'Synthetic award' }], skills: [{ team: '1A', type: 2, score: 42 }], matches: [], rankings: [], videos: [], source: { provider: 'synthetic' } }
  upsertEventBundle(bundle); upsertEventBundle(bundle)
  create('1A', 'strategy-observations', { note: 'private-sentinel-not-for-dossier' })
  const dossier = teamDossier('1A', season)
  assert.equal(dossier.skills.combined, 42)
  assert.equal(dossier.awards.length, 1)
  assert.equal(dossier.awards[0].seasonId, 9002)
  assert.equal(dossier.highlight, null, 'synthetic/unverified awards cannot become official achievement highlights')
  assert.equal(JSON.stringify(dossier).includes('private-sentinel-not-for-dossier'), false)
  assert.equal(teamDossier('1A', getSeason(9001)).skills.combined, null)
})
test('season Elo is chronological, reproducible and starts independently', () => {
  const match = (key, at, red, blue) => ({ match_key: key, scheduled: at, red_score: red, blue_score: blue, red1: '1A', red2: '2B', blue1: '3C', blue2: '4D' })
  const early = match('early', '2026-01-01T10:00:00Z', 10, 0)
  const later = match('later', '2026-01-02T10:00:00Z', 0, 10)
  const a = buildSeasonRatings([later, early], [], 9001), b = buildSeasonRatings([early, later], [], 9001)
  assert.deepEqual(a.teams, b.teams)
  assert.equal(a.acceptedMatches, 2)
  assert.equal(a.backtest.matches, 2)
  assert.equal(buildSeasonRatings([], [], 9002).teams.length, 0, 'a future season must not inherit ratings')
  const invalid = { ...early, match_key: 'undated', scheduled: null }
  assert.equal(buildSeasonRatings([early, early, invalid], [], 9001).acceptedMatches, 1)
  const ties = buildSeasonRatings([match('tie', '2026-01-03', 0, 0)], [], 9001)
  assert.ok(ties.teams.every(t => t.elo === 1500 && t.ties === 1))
  assert.equal(ties.backtest.matches, 0)
  assert.ok(a.teams.every(t => t.uncertainty === null), 'unimplemented uncertainty is never fabricated')
})
test('private replay persistence and corrections retain exact season context', async () => {
  const { handleWorkspace } = await import('../server/routes-access.js')
  const access = { kind: 'team', team: '91A', features: ['streamAnalysis'] }
  const call = async (method, season, payload) => {
    const url = new URL(`http://localhost/api/workspace/replays${season ? `?season=${season}` : ''}`)
    const req = Readable.from(payload ? [Buffer.from(JSON.stringify(payload))] : []); req.headers = {}
    let result
    const res = { writeHead(status, headers) { this.status = status; assert.equal(headers['cache-control'], 'no-store') }, end(text) { result = { status: this.status, body: JSON.parse(text) } } }
    await handleWorkspace(req, res, url, ['workspace', 'replays'], url.searchParams, method, access)
    return result
  }
  const replay = seasonId => ({ formatVersion: 1, seasonId, durationSeconds: 10, rulesVersion: 'fixture', gameDefinitionVersion: 'fixture', source: { kind: 'manual' }, field: { width: 1, height: 1, units: 'normalized' }, robots: [] })
  const earlier = await call('POST', '9001', { replay: replay('V5RC:9001') })
  const newer = await call('POST', '9002', { replay: replay('9002') })
  assert.equal(earlier.status, 200); assert.equal(newer.status, 200)
  assert.equal((await call('GET', '9001')).body.records[0].id, earlier.body.record.id)
  assert.equal((await call('GET', '9002')).body.records.length, 1)
  assert.equal((await call('GET', null)).body.records.length, 0)
  assert.equal((await call('POST', '9002', { replay: replay('9001') })).status, 400)
  assert.equal((await call('POST', '9002', { replay: replay('9002'), correctionOf: earlier.body.record.id })).status, 400)
})

test('recording index detects corrected sources while excluding private workspace data', async () => {
  const { upsertEventBundle, getMatches, addVideo } = await import('../server/db.js')
  const { eventRecordings } = await import('../server/recordings.js')
  const { create } = await import('../server/workspace.js')
  const sku = 'RECORDING-FIXTURE'
  upsertEventBundle({ event: { sku, name: 'Synthetic recording index', season: 'Synthetic Bridge', program: 'V5RC' }, source: { provider: 'robotevents', fetched_at: '2026-12-01' }, matches: [{ matchnum: 1, red1: '1A', blue1: '2B', video: 'https://youtu.be/abcdefghijk?t=30', red_score: 10, blue_score: 5 }] })
  addVideo(sku, { youtube_id: 'abcdefghijk', notes: 'submission-notes-not-in-index' })
  create('1A', 'replays', { eventSku: sku, privateNote: 'private-recording-sentinel' })
  const first = eventRecordings(sku)
  assert.equal(first.matches[0].references[0].source, 'upstream-match-link')
  assert.equal(first.candidates.length, 1)
  assert.equal(JSON.stringify(first).includes('private-recording-sentinel'), false)
  assert.equal(JSON.stringify(first).includes('submission-notes-not-in-index'), false)
  run('UPDATE matches SET video=? WHERE match_key=?', 'https://youtu.be/abcdefghijk?t=60', getMatches(sku)[0].match_key)
  const corrected = eventRecordings(sku)
  assert.notEqual(corrected.contentVersion, first.contentVersion)
  assert.equal(corrected.matches[0].references[0].timestampSeconds, 60)
})

test.after(() => db.close())
