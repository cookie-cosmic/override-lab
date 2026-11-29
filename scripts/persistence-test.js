import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { restoreDurableState, persistDurableState, durableApiOperation } from '../server/persistence.js'

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'override-persistence-test-'))
process.env.VEX_DATA_DIR = directory
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-only-secret'
let snapshot = null
let rejectSave = false
const server = http.createServer(async (req, res) => {
  assert.equal(req.headers.apikey, 'test-only-secret')
  res.setHeader('content-type', 'application/json')
  if (req.method === 'GET') { res.end(JSON.stringify(snapshot ? [snapshot] : [])); return }
  let body = ''
  for await (const chunk of req) body += chunk
  const value = JSON.parse(body)
  if (rejectSave || value.expected_revision !== (snapshot?.revision || 0)) { res.writeHead(409); res.end('{}'); return }
  snapshot = { revision: (snapshot?.revision || 0) + 1, payload: value.snapshot_payload, checksum: value.snapshot_checksum }
  res.end(JSON.stringify(snapshot.revision))
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
process.env.SUPABASE_URL = 'http://127.0.0.1:' + server.address().port
try {
  await restoreDurableState()
  let db = new DatabaseSync(path.join(directory, 'vex.db'))
  db.exec("CREATE TABLE records(id INTEGER PRIMARY KEY, note TEXT); INSERT INTO records VALUES(1, 'restored correctly')")
  fs.mkdirSync(path.join(directory, 'archive'))
  fs.writeFileSync(path.join(directory, 'archive', 'event.json'), '{"source":"official"}')
  await persistDurableState(db)
  assert.equal(snapshot.revision, 1)
  await persistDurableState(db)
  assert.equal(snapshot.revision, 1, 'unchanged state does not create snapshots')
  db.close()
  process.env.VEX_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'override-restored-test-'))
  await restoreDurableState()
  db = new DatabaseSync(path.join(process.env.VEX_DATA_DIR, 'vex.db'))
  assert.equal(db.prepare('SELECT note FROM records WHERE id=1').get().note, 'restored correctly')
  assert.equal(fs.readFileSync(path.join(process.env.VEX_DATA_DIR,'archive','event.json'),'utf8'), '{"source":"official"}')
  const valid = snapshot.checksum
  snapshot.checksum = 'corrupt'
  await assert.rejects(restoreDurableState, /checksum/)
  snapshot.checksum = valid
  db.exec("INSERT INTO records VALUES(2, 'pending')")
  rejectSave = true
  await assert.rejects(persistDurableState(db), /409/)
  await assert.rejects(durableApiOperation(() => { throw Error('storage failed') }), /storage failed/)
  await assert.rejects(durableApiOperation(() => true), /storage failed/)
  db.close()
  console.log('Durable snapshot, unchanged-state deduplication, archive restoration, corruption rejection, revision conflicts, and fail-closed queue checks passed.')
} finally {
  await new Promise(resolve => server.close(resolve))
}
