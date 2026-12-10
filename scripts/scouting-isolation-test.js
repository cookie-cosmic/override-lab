import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
process.env.VEX_DATA_DIR = process.env.SECURITY_TEST_DATA_DIR || mkdtempSync(join(tmpdir(), 'scouting-isolation-'))
process.env.VEX_DB = ':memory:'
process.env.ROBOTEVENTS_TOKEN = ''
const db = await import('../server/db.js')
const { handleApi } = await import('../server/routes.js')
const { analysis, invalidate } = await import('../server/analytics.js')
const { requestContext } = await import('../server/request-context.js')
const event = { sku: 'SCOUTING-FIXTURE', name: 'Synthetic public fixture', program: 'V5RC' }
db.upsertEventBundle({ event, teams: ['1A', '2A', '3A', '4A'].map(number => ({ number })),
  matches: Array.from({ length: 8 }, (_, i) => ({ match_key: `scouting-fixture-${i}`, round: 2, matchnum: i + 1, scheduled: `2026-01-01T10:0${i}:00Z`, red1: '1A', red2: '2A', blue1: '3A', blue2: '4A', red_score: 30 + i, blue_score: 20 })), skills: [], awards: [], videos: [], rankings: [] })
db.setScouting(event.sku, '1A', { archetype: 'private-legacy-scouting-sentinel' })

test('legitimate public event statistics remain accessible', async () => {
  let status, payload
  const response = { writeHead: code => { status = code }, end: text => { payload = JSON.parse(text) }, setHeader() {} }
  await handleApi({ method: 'GET', headers: {} }, response, new URL(`http://localhost/api/events/${event.sku}/summary`))
  assert.equal(status, 200)
  assert.ok(JSON.stringify(payload).includes(event.name))
})
test('public analytics never serialize unowned legacy private scouting', async () => {
  let payload
  const response = { writeHead() {}, end: text => { payload = JSON.parse(text) }, setHeader() {} }
  await handleApi({ method: 'GET', headers: {} }, response, new URL(`http://localhost/api/events/${event.sku}/summary`))
  assert.equal(JSON.stringify(payload).includes('private-legacy-scouting-sentinel'), false)
  assert.equal(db.listScouting(event.sku).length, 1, 'legacy data must be preserved for owner review')
})
test('private analysis caches are tenant scoped and public aliases cannot select a tenant', async () => {
  db.setWorkspaceScouting('75019D', event.sku, '1A', { archetype: 'private-workspace-A-sentinel' })
  invalidate(event.sku)
  const own = requestContext.run({ workspaceTeam: '75019D' }, () => analysis(event.sku))
  assert.equal(JSON.stringify(own.scouting).includes('private-workspace-A-sentinel'), true)
  const foreign = requestContext.run({ workspaceTeam: '1234A' }, () => analysis(event.sku))
  assert.equal(JSON.stringify(foreign).includes('private-workspace-A-sentinel'), false)
  let payload
  const response = { writeHead() {}, end: text => { payload = JSON.parse(text) }, setHeader() {} }
  await handleApi({ method: 'GET', headers: {} }, response, new URL(`http://localhost/api/events/${event.sku}/summary?workspaceTeam=75019D&team=75019D`))
  assert.equal(JSON.stringify(payload).includes('private-workspace-A-sentinel'), false)
  assert.equal(db.listWorkspaceScouting('75019D', event.sku).length, 1)
  assert.equal(db.listWorkspaceScouting('1234A', event.sku).length, 0)
})
test.after(() => db.db.close())
