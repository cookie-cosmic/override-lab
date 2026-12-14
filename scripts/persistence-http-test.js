import assert from 'node:assert/strict'
import http from 'node:http'
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let snapshot = null
let rejectWrites = false
const cloud = http.createServer(async (req, res) => {
  let raw = ''
  for await (const chunk of req) raw += chunk
  const body = JSON.parse(raw)
  res.setHeader('content-type','application/json')
  if (req.headers['x-recovery-key'] !== 'fixture-only') { res.writeHead(401); res.end('{}'); return }
  if (body.action === 'read') { res.end(JSON.stringify(snapshot ? [snapshot] : [])); return }
  if (rejectWrites || body.expected_revision !== (snapshot?.revision || 0)) { res.writeHead(409); res.end('{}'); return }
  snapshot = { revision: (snapshot?.revision || 0) + 1, payload: body.snapshot_payload, checksum: body.snapshot_checksum }
  res.end(JSON.stringify(snapshot.revision))
})
await new Promise(resolve => cloud.listen(0,'127.0.0.1',resolve))
const base = 'http://127.0.0.1:4596'
let child
let logs = ''
async function start() {
  logs = ''
  child = spawn(process.execPath,['server/start.js'],{
    env:{...process.env,PORT:'4596',HOST:'127.0.0.1',VEX_DATA_DIR:mkdtempSync(join(tmpdir(),'override-http-restore-')),OWNER_ENTRY_CODE:'fixture-only',OWNER_TOTP_SECRET:'',KEEP_ALIVE_URL:'',RECOVERY_URL:'http://127.0.0.1:'+cloud.address().port,RECOVERY_KEY:'fixture-only',SUPABASE_URL:'',SUPABASE_SERVICE_ROLE_KEY:''},
    stdio:['ignore','pipe','pipe']
  })
  child.stdout.on('data',chunk=>{logs+=chunk})
  child.stderr.on('data',chunk=>{logs+=chunk})
  for(let attempt=0;attempt<100;attempt++){
    try { if((await fetch(base+'/api/health')).ok) return } catch {}
    await new Promise(resolve=>setTimeout(resolve,100))
  }
  throw Error('Fixture server did not start: '+logs)
}
async function stop() {
  if(!child || child.exitCode != null) return
  const exited = new Promise(resolve=>child.once('exit',resolve))
  child.kill('SIGTERM')
  await exited
}
async function request(path,token,body) {
  return fetch(base+path,{
    method:body?'POST':'GET',
    headers:{'content-type':'application/json',...(token?{'x-ol-session':token}:{})},
    body:body?JSON.stringify(body):undefined
  })
}
try {
  await start()
  const login = await request('/api/access/owner/begin',null,{code:'fixture-only'})
  const {token} = await login.json()
  assert.ok(token)
  const scoped = await request('/api/scouting?workspaceTeam=75019D',token)
  assert.notEqual(scoped.status,503,'scoped API response supports setHeader during durable capture')
  assert.equal(scoped.headers.get('cache-control'),'no-store')
  const create = await request('/api/access/chapters',token,{name:'Recovered chapter'})
  assert.equal(create.status,200)
  assert.ok(snapshot?.revision>0)
  await stop()
  await start()
  const list = await request('/api/access/chapters',token)
  assert.equal(list.status,200,'owner session survives fresh disk restart')
  assert.equal((await list.json()).chapters[0].name,'Recovered chapter')
  rejectWrites=true
  const failed = await request('/api/access/chapters',token,{name:'Unconfirmed chapter'})
  assert.equal(failed.status,503,'unconfirmed storage write is not acknowledged')
  assert.equal((await request('/api/access/chapters',token)).status,503,'further API work is paused')
  await stop()
  rejectWrites=false
  await start()
  const restored=await (await request('/api/access/chapters',token)).json()
  assert.deepEqual(restored.chapters.map(row=>row.name),['Recovered chapter'])
  console.log('Full HTTP recovery passed: owner session and chapter survived fresh disks; failed saves returned 503 and were absent after recovery.')
} finally {
  await stop()
  await new Promise(resolve=>cloud.close(resolve))
}
