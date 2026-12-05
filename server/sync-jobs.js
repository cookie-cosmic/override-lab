import { createHash, randomUUID } from 'node:crypto'
import { db, all, get, run } from './db.js'
import { discoverSeasons } from './season.js'
import { synchronizeRules } from './rules-intelligence.js'
import { robotEventsToken } from './ingest/robotevents.js'
import { persistDurableState } from './persistence.js'

db.exec(`CREATE TABLE IF NOT EXISTS sync_jobs (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, idempotency_key TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_run INTEGER NOT NULL,
  lease_until INTEGER, lease_token TEXT, last_run INTEGER, last_success INTEGER,
  duration_ms INTEGER, error_code TEXT, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sync_due ON sync_jobs(status,next_run,lease_until);`)

const credentialFingerprint = () => createHash('sha256').update(robotEventsToken() || 'no-server-credential').digest('hex')
export function discoveryPauseStatus() {
  return { seasons: get('SELECT value FROM meta WHERE key=?', 'seasons:paused-credential')?.value === credentialFingerprint(), rules: get('SELECT value FROM meta WHERE key=?', 'rules:access-review-required')?.value === '1' }
}
export function enqueueDiscovery(key = null, now = Date.now()) {
  if (key == null) {
    if (discoveryPauseStatus().seasons) return null
    key = `seasons:${credentialFingerprint()}:${new Date(now).toISOString().slice(0, 13)}`
  }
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
    run("UPDATE sync_jobs SET status='failed',error_code='attempt_limit',lease_until=NULL,lease_token=NULL WHERE attempts>=5 AND (status IN ('queued','retry') OR (status='running' AND lease_until<=?))", now)
    const row = get("SELECT * FROM sync_jobs WHERE attempts<5 AND ((status IN ('queued','retry') AND next_run<=?) OR (status='running' AND lease_until<=?)) ORDER BY next_run LIMIT 1", now, now)
    if (!row) { db.exec('COMMIT'); return null }
    const token = randomUUID()
    run("UPDATE sync_jobs SET status='running',attempts=attempts+1,last_run=?,lease_until=?,lease_token=? WHERE id=?", now, now + leaseMs, token, row.id)
    db.exec('COMMIT')
    return { ...row, attempts: row.attempts + 1, lease_token: token, last_run: now, lease_until: now + leaseMs }
  } catch (error) { db.exec('ROLLBACK'); throw error }
}
export function renewJob(job, now = Date.now(), leaseMs = 120000) {
  return run("UPDATE sync_jobs SET lease_until=? WHERE id=? AND status='running' AND lease_token=? AND lease_until>?", now + leaseMs, job.id, job.lease_token, now).changes
}
export function finishJob(job, { success, permanent = false, errorCode = null, now = Date.now() }) {
  const state = success ? 'succeeded' : permanent || job.attempts >= 5 ? 'failed' : 'retry'
  return run("UPDATE sync_jobs SET status=?,last_success=CASE WHEN ? THEN ? ELSE last_success END,duration_ms=?,error_code=?,next_run=?,lease_until=NULL,lease_token=NULL WHERE id=? AND status='running' AND lease_token=? AND lease_until>?", state, success ? 1 : 0, now, Math.max(0, now - (job.last_run ?? now)), errorCode, now + Math.min(3600000, 30000 * 2 ** job.attempts), job.id, job.lease_token, now).changes
}
export function jobSummary() { return all('SELECT id,kind,status,attempts,next_run,last_run,last_success,duration_ms,error_code FROM sync_jobs ORDER BY created_at DESC LIMIT 30') }
export async function runDiscoveryJob() {
  enqueueDiscovery()
  enqueueRulesDiscovery()
  const results = []
  // One failed source must not stop independent discovery work.
  for (let i = 0; i < 2; i++) results.push(await runNextDiscoveryJob())
  return { status: results.some(r => ['retry', 'failed', 'lease-lost'].includes(r.status)) ? 'retry' : 'succeeded', jobs: results, paused: discoveryPauseStatus() }
}
export async function runNextDiscoveryJob({ discover = discoverSeasons, syncRules = synchronizeRules, checkpoint = () => persistDurableState(db) } = {}) {
  const started = Date.now(), job = claimJob(started)
  if (!job) return { status: 'idle' }
  const paused = discoveryPauseStatus()
  if ((job.kind === 'season-discovery' && paused.seasons) || (job.kind === 'rules-discovery' && paused.rules)) {
    finishJob(job, { success: false, permanent: true, errorCode: 'source_review_required' })
    return { status: 'paused', kind: job.kind }
  }
  const fingerprint = credentialFingerprint()
  // Persist the claim before external work so a fresh-disk recovery can reclaim it.
  // A checkpoint failure must reach the existing fail-closed API wrapper.
  await checkpoint()
  let leaseLost = false
  const heartbeat = setInterval(() => { try { if (!renewJob(job)) leaseLost = true } catch { leaseLost = true } }, 30000)
  heartbeat.unref?.()
  try {
    let result
    if (job.kind === 'season-discovery') {
      result = await discover({ refresh: true })
      if (result.stale && ([401, 403].includes(result.httpStatus) || result.status === 'credentials-required')) run('INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', 'seasons:paused-credential', fingerprint)
      if (result.stale) throw Object.assign(new Error('Season synchronization unavailable'), { code: result.status, permanent: [401, 403].includes(result.httpStatus) || result.status === 'credentials-required' })
    } else if (job.kind === 'rules-discovery') {
      result = await syncRules()
      if (result.status !== 'succeeded') throw Object.assign(new Error('Rules synchronization unavailable'), { code: result.code || 'rules_sources_partial', permanent: result.code === 'rules_access_denied' })
    } else throw Object.assign(new Error('Unsupported job kind'), { code: 'unsupported_job', permanent: true })
    const completed = !leaseLost && finishJob(job, { success: true })
    return { status: completed ? 'succeeded' : 'lease-lost', kind: job.kind }
  } catch (error) {
    // Only bounded diagnostic codes are stored, never upstream bodies, tokens or URLs.
    const errorCode = /^[a-z_-]{1,60}$/.test(error.code || '') ? error.code : 'synchronization_failed'
    const completed = !leaseLost && finishJob(job, { success: false, errorCode, permanent: Boolean(error.permanent) })
    return { status: !completed ? 'lease-lost' : error.permanent || job.attempts >= 5 ? 'failed' : 'retry', kind: job.kind, errorCode }
  } finally { clearInterval(heartbeat) }
}
