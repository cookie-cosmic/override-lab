import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
process.env.VEX_DATA_DIR = mkdtempSync(join(tmpdir(), 'override-polish-'))
const { upsertEventBundle, db } = await import('../server/db.js')
await import('../server/access.js')
const { createHash } = await import('node:crypto')
const token = 'isolated-regression-session'
upsertEventBundle({ event: { sku: 'FIXTURE', name: 'Synthetic review fixture' }, teams: [{ number: '1A' }, { number: '2B' }, { number: '3C' }], matches: [{ round: 2, matchnum: 1, red1: '1A', blue1: '2B', red_score: 38, blue_score: 26 }], skills: [], awards: [], rankings: [] })
// Owner fixture uses the real session resolver without any production credentials.
db.prepare('INSERT INTO device_sessions(id,kind,created_at,last_seen_at,expires_at) VALUES(?,?,?,?,?)').run(createHash('sha256').update(token).digest('hex'), 'owner', new Date().toISOString(), new Date().toISOString(), '2099-01-01T00:00:00Z')
const port = 4679, base = `http://127.0.0.1:${port}`
const child = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', ROBOTEVENTS_TOKEN: '', KEEP_ALIVE_URL: '' }, stdio: ['ignore', 'pipe', 'pipe'] })
try {
  await new Promise((resolve, reject) => { const t = setTimeout(() => reject(Error('startup timed out')), 10000); child.stdout.on('data', data => { if (String(data).includes('listening')) { clearTimeout(t); resolve() } }); child.once('exit', code => reject(Error(`server exited ${code}`))) })
  assert.equal((await fetch(base + '/%E0%A4%A')).status, 400)
  assert.equal((await fetch(base + '/%2e%2e%2fdist-private%2fsecret.txt')).status, 403)
  assert.equal((await fetch(base + '/api/health')).status, 200, 'server survives malformed and traversal requests')
  const start = Date.now()
  const res = await fetch(base + '/api/events/FIXTURE/intelligence?team=1A&mode=reviews', { headers: { 'x-ol-session': token }, signal: AbortSignal.timeout(3000) })
  assert.equal(res.status, 200)
  const data = await res.json()
  assert.equal(data.reviews.length, 1)
  assert.equal(data.reviews[0].score, 38)
  assert.ok(Date.now() - start < 3000, 'unscored roster members must not hold up match reviews')
  assert.equal((await fetch(base + '/api/events/FIXTURE/intelligence?team=1A&mode=reviews')).status, 403)
  console.log('PASS: malformed URI 400, sibling traversal 403, process remains healthy; real match review route returns scored data without upstream lookup; anonymous caller denied.')
} finally { child.kill(); db.close() }
