import { timingSafeEqual } from 'node:crypto'
import { get, all } from './db.js'
import { listSeasons, seasonSummary, seasonCapabilities } from './season-registry.js'
import { discoveryPauseStatus, jobSummary, runDiscoveryJob } from './sync-jobs.js'
import { RobotEvents, robotEventsToken } from './ingest/robotevents.js'
import { sendJson } from './util.js'
import { readBody } from './util.js'
import { rulesQueue, reviewRuleSource, synchronizeRules } from './rules-intelligence.js'

export async function handleSystem(req, res, parts, access) {
  if (parts[1] === 'jobs' && parts[2] === 'run' && req.method === 'POST') {
    const expected = process.env.INFINITY_JOB_TOKEN || ''
    const supplied = String(req.headers['x-infinity-job-token'] || '')
    const a = Buffer.from(expected), b = Buffer.from(supplied)
    const valid = a.length >= 32 && b.length === a.length && timingSafeEqual(a, b)
    if (!access.owner && !valid) return sendJson(res, 403, { error: 'Owner or scheduler authorization required' })
    const result = await runDiscoveryJob()
    return sendJson(res, result.status === 'retry' ? 503 : 200, result)
  }
  if (!access.owner) return sendJson(res, 403, { error: 'Owner authorization required' })
  if (parts[1] === 'rules') {
    if (req.method === 'GET') return sendJson(res, 200, rulesQueue())
    if (parts[2] === 'discover' && req.method === 'POST') {
      const result = await synchronizeRules()
      return sendJson(res, result.status === 'unavailable' ? 503 : 200, result)
    }
    if (parts[3] === 'review' && req.method === 'POST') {
      let body
      try { body = JSON.parse(await readBody(req)) } catch { return sendJson(res, 400, { error: 'Invalid review body' }) }
      return sendJson(res, 200, reviewRuleSource(parts[2], body.decision))
    }
  }
  if (parts[1] === 'legacy-scouting' && req.method === 'GET') return sendJson(res, 200, { status: 'unowned legacy records; owner review required', records: all('SELECT sku,team,data,updated_at FROM scouting ORDER BY updated_at DESC LIMIT 500') })
  if (parts[1] === 'health' && req.method === 'GET') {
    const seasons = listSeasons(), token = robotEventsToken()
    const integrity = get('PRAGMA quick_check')
    const pages = get('PRAGMA page_count').page_count, size = get('PRAGMA page_size').page_size
    return sendJson(res, 200, { seasons: seasonSummary(seasons), registryCount: seasons.length,
      capabilities: seasons.map(s => ({ id: s.registryId, name: s.name, ...seasonCapabilities(s) })),
      provider: token ? new RobotEvents(token).provider.health() : { status: 'credentials-required' },
      jobs: jobSummary(), discoveryPaused: discoveryPauseStatus(), rules: rulesQueue(), database: { healthy: integrity.quick_check === 'ok', bytes: pages * size },
      schedulerConfigured: (process.env.INFINITY_JOB_TOKEN || '').length >= 32, calibration: 'not validated' })
  }
  return sendJson(res, 404, { error: 'Unknown system operation' })
}
