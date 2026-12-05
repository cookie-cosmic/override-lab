import { all, get, run, db } from './db.js'
import { createHash } from 'node:crypto'

db.exec(`CREATE TABLE IF NOT EXISTS season_registry (
  id TEXT PRIMARY KEY, upstream_id INTEGER NOT NULL, program TEXT NOT NULL,
  data TEXT NOT NULL, source_hash TEXT NOT NULL, synced_at TEXT NOT NULL,
  UNIQUE(program, upstream_id)
);
CREATE TABLE IF NOT EXISTS season_registry_audit (
  id INTEGER PRIMARY KEY, season_id TEXT NOT NULL, action TEXT NOT NULL, at TEXT NOT NULL, source_hash TEXT NOT NULL
);`)

export function normalizeSeason(input, at = new Date().toISOString()) {
  if (!input || !Number.isSafeInteger(Number(input.id)) || Number(input.id) <= 0 || typeof input.name !== 'string' || !input.name.trim()) throw new Error('Invalid upstream season identity')
  const upstreamCode = String(input.program?.code || '').toUpperCase()
  if (!['V5RC', 'VRC'].includes(upstreamCode)) throw new Error('Unsupported competition program')
  if (!Number.isFinite(Date.parse(input.start))) throw new Error('Invalid upstream season start')
  return { id: Number(input.id), registryId: `V5RC:${input.id}`, upstreamId: Number(input.id), program: 'V5RC', upstreamProgram: upstreamCode,
    name: input.name.trim(), start: input.start, end: input.end || null, source: 'vex-events',
    registrationStatus: 'unknown', competitionStatus: 'unverified', resultsAvailable: false,
    manualUrl: null, gameDefinition: null, rulesVersions: [], verification: 'metadata-verified', syncedAt: at }
}

export function registerSeasons(rows, at = new Date().toISOString()) {
  if (!Array.isArray(rows)) throw new Error('Invalid season list')
  const seasons = rows.filter(row => ['V5RC', 'VRC'].includes(String(row?.program?.code || '').toUpperCase())).map(row => ({ season: normalizeSeason(row, at), hash: createHash('sha256').update(JSON.stringify(row)).digest('hex') }))
  db.exec('BEGIN IMMEDIATE')
  try {
    for (const { season, hash } of seasons) {
      const old = get('SELECT source_hash, data FROM season_registry WHERE id = ?', season.registryId)
      if (old?.source_hash === hash) { run('UPDATE season_registry SET synced_at = ? WHERE id = ?', at, season.registryId); continue }
      // Upstream metadata corrections never overwrite reviewed rules/feature configuration.
      const previous = old ? JSON.parse(old.data) : {}
      const data = { ...previous, ...season, manualUrl: previous.manualUrl || null, gameDefinition: previous.gameDefinition || null, rulesVersions: previous.rulesVersions || [], resultsAvailable: previous.resultsAvailable || false }
      run('INSERT INTO season_registry VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data, source_hash=excluded.source_hash, synced_at=excluded.synced_at', season.registryId, season.id, season.program, JSON.stringify(data), hash, at)
      run('INSERT INTO season_registry_audit(season_id,action,at,source_hash) VALUES(?,?,?,?)', season.registryId, old ? 'metadata.updated' : 'season.discovered', at, hash)
    }
    db.exec('COMMIT')
  } catch (error) { db.exec('ROLLBACK'); throw error }
  return listSeasons()
}

export function listSeasons() { return all('SELECT data,synced_at FROM season_registry').map(row => ({ ...JSON.parse(row.data), syncedAt: row.synced_at })).sort((a, b) => Date.parse(b.start) - Date.parse(a.start)) }
export function getSeason(id) { return listSeasons().find(s => String(s.id) === String(id) || s.registryId === String(id)) || null }
export function seasonSummary(seasons = listSeasons(), now = Date.now()) {
  const sorted = [...seasons].sort((a, b) => Date.parse(b.start) - Date.parse(a.start))
  const started = sorted.filter(s => Date.parse(s.start) <= now)
  // Results are stronger evidence of competition activity than registration end dates.
  const active = started.find(s => s.resultsAvailable && now - Date.parse(s.start) < 400 * 86400000) || started[0] || null
  return { latestAnnounced: sorted[0] || null, activeCompetition: active, activeBasis: active?.resultsAvailable ? 'recorded-results' : 'latest-started-metadata-estimate', upcoming: sorted.filter(s => Date.parse(s.start) > now), historical: started.filter(s => s.registryId !== active?.registryId) }
}

export function seasonCapabilities(season) {
  const ready = season?.verification === 'metadata-verified'
  return { statistics: ready ? 'available' : 'awaiting data', events: ready ? 'available' : 'awaiting data', workspace: 'available',
    tacticalSimulation: /\boverride\b/i.test(season?.name || '') ? 'experimental' : 'configuration pending', fieldSimulation: /\boverride\b/i.test(season?.name || '') ? 'experimental' : 'configuration pending', observedReplay: 'configuration pending',
    reason: 'No reviewed game adapter has been registered for this season. Generic statistics remain independent of game mechanics.' }
}
