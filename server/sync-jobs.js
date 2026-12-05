import { randomUUID } from 'node:crypto'
import { db, all, get, run } from './db.js'
import { discoverSeasons } from './season.js'
import { synchronizeRules } from './rules-intelligence.js'

db.exec(`CREATE TABLE IF NOT EXISTS sync_jobs (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, idempotency_key TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_run INTEGER NOT NULL,
  lease_until INTEGER, lease_token TEXT, last_run INTEGER, last_success INTEGER,
  duration_ms INTEGER, error_code TEXT, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sync_due ON sync_jobs(status,next_run,lease_until);`)

export function enqueueDiscovery(key = `seasons:${new Date().toISOString().slice(0, 13)}`, now = Date.now()) {
  run('INSERT OR IGNORE INTO sync_jobs(id,kind,idempotency_key,status,next_run,created_at) VALUES(?,?,?,?,?,?)', randomUUID(), 'season-discovery', key, 'queued', now, now)
  return get('SELECT id,status FROM sync_jobs WHERE idempotency_key=?', key)
}
export function enqueueRulesDiscovery(now = Date.now()) {
  if (get('SELECT value FROM meta WHERE key=?', 'rules:access-review-required')?.value === '1') return null
  const key = `rules:${new Date(now).toISOString().slice(0, 10)}`
  run('INSERT OR IGNORE INTO sync_jobs(id,kind,idempotency_key,status,next_run,created_at) VALUES(?,?,?,?,?,?)', randomUUID(), 'rules-discovery', key, 'queued', now, now)
  return get('SELECT id,status FROM sync_jobs WHERE idempotency_key=?', key)
}
export function claimJob(now = Date.now(), leaseMs = 120000) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const row = get("SELECT * FROM sync_jobs WHERE (status IN ('queued','retry') AND next_run<=?) OR (status='running' AND lease_until<=?) ORDER BY next_run LIMIT 1", now, now)
    if (!row) { db.exec('COMMIT'); return null }
    const token = randomUUID()
    run("UPDATE sync_jobs SET status='running',attempts=attempts+1,last_run=?,lease_until=?,lease_token=? WHERE id=?", now, now + leaseMs, token, row.id)
    db.exec('COMMIT')
    return { ...row, attempts: row.attempts + 1, lease_token: token }
  } catch (error) { db.exec('ROLLBACK'); throw error }
}
export function finishJob(job, { success, permanent = false, errorCode = null, now = Date.now() }) {
  const state = success ? 'succeeded' : permanent || job.attempts >= 5 ? 'failed' : 'retry'
  return run('UPDATE sync_jobs SET status=?,last_success=CASE WHEN ? THEN ? ELSE last_success END,duration_ms=?,error_code=?,next_run=?,lease_until=NULL,lease_token=NULL WHERE id=? AND lease_token=?', state, success ? 1 : 0, now, Math.max(0, now - (job.last_run || now)), errorCode, now + Math.min(3600000, 30000 * 2 ** job.attempts), job.id, job.lease_token).changes
}
export function jobSummary() { return all('SELECT id,kind,status,attempts,next_run,last_run,last_success,duration_ms,error_code FROM sync_jobs ORDER BY created_at DESC LIMIT 30') }
export async function runDiscoveryJob() {
  enqueueDiscovery()
  enqueueRulesDiscovery()
  const results = []
  // One failed source must not stop independent discovery work.
  for (let i = 0; i < 2; i++) results.push(await runNextDiscoveryJob())
  return { status: results.some(r => ['retry', 'failed'].includes(r.status)) ? 'retry' : 'succeeded', jobs: results }
}
async function runNextDiscoveryJob() {
  const started = Date.now(), job = claimJob(started)
  if (!job) return { status: 'idle' }
  try {
    let result
    if (job.kind === 'season-discovery') {
      result = await discoverSeasons({ refresh: true })
      if (result.stale) throw Object.assign(new Error('Season synchronization unavailable'), { code: result.status, permanent: [401, 403].includes(result.httpStatus) || result.status === 'credentials-required' })
    } else if (job.kind === 'rules-discovery') {
      result = await synchronizeRules()
      if (result.status !== 'succeeded') throw Object.assign(new Error('Rules synchronization unavailable'), { code: result.code || 'rules_sources_partial', permanent: result.code === 'rules_access_denied' })
    } else throw Object.assign(new Error('Unsupported job kind'), { code: 'unsupported_job', permanent: true })
    const completed = finishJob({ ...job, last_run: started }, { success: true })
    return { status: completed ? 'succeeded' : 'lease-lost', kind: job.kind }
  } catch (error) {
    // Only bounded diagnostic codes are stored, never upstream bodies, tokens or URLs.
    const errorCode = /^[a-z_-]{1,60}$/.test(error.code || '') ? error.code : 'synchronization_failed'
    finishJob({ ...job, last_run: started }, { success: false, errorCode, permanent: Boolean(error.permanent) })
    return { status: error.permanent ? 'failed' : 'retry', kind: job.kind, errorCode }
  }
}
