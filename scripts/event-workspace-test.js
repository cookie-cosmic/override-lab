import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildEventIntelligence } from '../server/event-intelligence.js'

process.env.VEX_DATA_DIR = process.env.EVENT_TEST_DATA_DIR || mkdtempSync(join(tmpdir(), 'override-event-test-'))
const { requiredFeature } = await import('../server/access.js')
const db = await import('../server/db.js')
const { scheduleInsight } = await import('../server/workspace.js')
const roster = ['1A', '2A', '3A', '4A'].map(number => ({ number, name: number }))
const match = (key, redScore, blueScore, scheduled = '2099-01-01T12:00:00Z') => ({
  key, round: 2, roundLabel: 'Qualification', matchnum: Number(key),
  red: ['1A', '2A'], blue: ['3A', '4A'], redScore, blueScore,
  scored: redScore != null && blueScore != null, scheduled
})
const matches = [match('1', 40, 20), match('2', 20, 40), match('3', null, null)]
const result = buildEventIntelligence({ roster, matches, team: '1A' })
assert.equal(result.teams.find(row => row.team === '1A').matches, 2)
assert.equal(result.teams.find(row => row.team === '1A').winRate, 0.5)
assert.equal(result.teams.find(row => row.team === '1A').avgScore, 30)
assert.equal(result.reviews.length, 2)
assert.equal(result.upcoming.length, 1)
assert.equal(result.recommendations.some(row => row.team === '1A'), false)
assert.equal(result.recommendations.find(row => row.team === '2A').sharedMatches, 2)
assert.ok(result.recommendations.every(row => Number.isFinite(row.fit) && row.fit >= 0 && row.fit <= 100))
assert.ok(result.reviews[0].improvements.some(text => text.includes('20 point')))
const pending = buildEventIntelligence({ roster, matches: [], team: '1A', profiles: {
  '1A': { matches: 8, avgScore: 0, winRate: 0, sd: 0 },
  '2A': { matches: 8, avgScore: 20, winRate: 0.5, sd: 5 }
} })
assert.ok(Number.isFinite(pending.recommendations.find(row => row.team === '2A').fit))
assert.equal(pending.recommendations.find(row => row.team === '3A').fit, null)
assert.equal(pending.teams.find(row => row.team === '2A').source, 'season history')
assert.equal(requiredFeature('GET', ['events','TEST','intelligence']), 'scouting')
assert.equal(requiredFeature('POST', ['events','TEST','refresh']), 'matchDay')
db.upsertEventBundle({
  event: { sku: 'TEST', name: 'Test event' }, teams: roster,
  matches: matches.map(row => ({
    match_key: 'TEST::' + row.key, round: 2, matchnum: row.matchnum,
    red1: '1A', red2: '2A', blue1: '3A', blue2: '4A',
    red_score: row.redScore, blue_score: row.blueScore, scheduled: row.scheduled
  })), rankings: [], skills: [], awards: [], videos: []
})
const insight = scheduleInsight('1A','TEST')
assert.equal(insight.available, true)
assert.equal(insight.match.number, 3)
assert.equal(insight.pendingMatches, 1)
assert.equal(insight.projectedStart, '2099-01-01T12:00:00.000Z')
console.log('Event intelligence, no-score fallback, feature permissions and completed-match schedule regression checks passed.')

for (let rank = 1; rank <= 14; rank++) {
  db.run('INSERT INTO rankings(sku, division, team, rank) VALUES(?,?,?,?)', 'TEST', 'Main', rank + 'A', rank)
  db.run('INSERT INTO skills(sku, team, type, score) VALUES(?,?,?,?)', 'TEST', rank + 'A', 0, rank)
  db.run('INSERT INTO skills(sku, team, type, score) VALUES(?,?,?,?)', 'TEST', rank + 'A', 1, rank + 1)
}
db.db.close()
const { spawn } = await import('node:child_process')
const child = spawn(process.execPath, [fileURLToPath(new URL('../server/index.js', import.meta.url))], {
  env: { ...process.env, HOST: '127.0.0.1', PORT: '4597', OWNER_ENTRY_CODE: 'event-test-only', OWNER_TOTP_SECRET: '', KEEP_ALIVE_URL: '' },
  stdio: 'ignore'
})
try {
  let ready = false
  for (let attempt = 0; attempt < 60; attempt++) {
    try { ready = (await fetch('http://127.0.0.1:4597/api/health')).ok } catch {}
    if (ready) break
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.ok(ready, 'fixture HTTP server started')
  const base = 'http://127.0.0.1:4597'
  const publicResult = await fetch(base + '/api/events/TEST/intelligence?team=1A')
  assert.equal(publicResult.status, 403)
  const login = await fetch(base + '/api/access/owner/begin', { method: 'POST', headers: { 'content-type':'application/json' }, body: JSON.stringify({code:'event-test-only'}) })
  const session = await login.json()
  assert.ok(session.token)
  const headers = { 'x-ol-session': session.token }
  const response = await fetch(base + '/api/events/TEST/intelligence?team=1A', { headers })
  assert.equal(response.status, 200)
  const payload = await response.json()
  assert.equal(payload.reviews.length, 2)
  const tables = await (await fetch(base + '/api/events/TEST/tables')).json()
  assert.equal(tables.rankings.length, 14)
  assert.equal(tables.skills.length, 14)
  assert.equal(tables.skills.find(row => row.team === '14A').value, 29)
  console.log('HTTP authorization, automatic scouting, all 14 rankings, and all 14 skills rows passed.')
} finally {
  child.kill('SIGTERM')
}

