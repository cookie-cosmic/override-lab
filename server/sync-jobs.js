import { randomUUID } from 'node:crypto'
import { db, all, get, run } from './db.js'
import { discoverSeasons } from './season.js'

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
export function finishJob(job, { success, errorCode = null, now = Date.now() }) {
  const state = success ? 'succeeded' : job.attempts >= 5 ? 'failed' : 'retry'
  return run('UPDATE sync_jobs SET status=?,last_success=CASE WHEN ? THEN ? ELSE last_success END,duration_ms=?,error_code=?,next_run=?,lease_until=NULL,lease_token=NULL WHERE id=? AND lease_token=?', state, success ? 1 : 0, now, Math.max(0, now - (job.last_run || now)), errorCode, now + Math.min(3600000, 30000 * 2 ** job.attempts), job.id, job.lease_token).changes
}
export function jobSummary() { return all('SELECT id,kind,status,attempts,next_run,last_run,last_success,duration_ms,error_code FROM sync_jobs ORDER BY created_at DESC LIMIT 30') }
export async function runDiscoveryJob() {
  enqueueDiscovery()
  const started = Date.now(), job = claimJob(started)
  if (!job) return { status: 'idle' }
  try {
    const result = await discoverSeasons({ refresh: true })
    if (result.stale) throw Object.assign(new Error('Season synchronization unavailable'), { code: result.status })
    finishJob({ ...job, last_run: started }, { success: true })
    return { status: 'succeeded', seasons: result.seasons.length }
  } catch (error) {
    // Only bounded diagnostic codes are stored, never upstream bodies, tokens or URLs.
    const errorCode = /^[a-z_-]{1,60}$/.test(error.code || '') ? error.code : 'synchronization_failed'
    finishJob({ ...job, last_run: started }, { success: false, errorCode })
    return { status: 'retry', errorCode }
  }
}
