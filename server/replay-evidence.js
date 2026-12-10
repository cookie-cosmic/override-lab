import { createHash } from 'node:crypto'
import { db, all, get, run } from './db.js'
import { create } from './workspace.js'
import { getSeason } from './season-registry.js'
import { PRIORS } from '../src/strategy/capabilities.js'
import { validateReplay } from '../shared/replay.js'

db.exec(`CREATE TABLE IF NOT EXISTS replay_evidence_batches (
  team_number TEXT NOT NULL, root_id TEXT NOT NULL, active_replay_id TEXT NOT NULL,
  PRIMARY KEY(team_number,root_id)
);
CREATE TABLE IF NOT EXISTS replay_evidence_links (
  team_number TEXT NOT NULL, root_id TEXT NOT NULL, source_replay_id TEXT NOT NULL,
  observation_id TEXT NOT NULL, strategy_record_id TEXT NOT NULL, payload_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(team_number,source_replay_id,observation_id)
);
CREATE INDEX IF NOT EXISTS idx_replay_evidence_strategy ON replay_evidence_links(strategy_record_id,active);`)
const refuse = (message, status = 400) => { throw Object.assign(new Error(message), { status }) }
const replayRow = (team, id) => get("SELECT * FROM ws_records WHERE id=? AND team_number=? AND collection='replays'", id, team)

export function extractReplayEvidence(replay, now = Date.now()) {
  const robots = new Map(replay.robots.map(robot => [robot.id, robot]))
  const markers = (replay.events || []).filter(event => event.type === 'capability-observation')
  if (markers.length > 100) refuse('At most 100 capability observations may be promoted per replay')
  const ids = new Set()
  return markers.map(marker => {
    const prior = Object.hasOwn(PRIORS, marker.metric || '') ? PRIORS[marker.metric] : null
    const robot = robots.get(marker.robotId)
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(marker.observationId || '') || ids.has(marker.observationId)) refuse('Capability observations require distinct stable IDs')
    ids.add(marker.observationId)
    if (!robot?.team || !prior || !Number.isFinite(marker.value) || typeof marker.revision !== 'string' || !marker.revision.trim() || marker.revision.length > 80) refuse('A supported metric, team, build revision and measured value are required')
    if (!Number.isFinite(marker.startSeconds) || !Number.isFinite(marker.endSeconds) || marker.startSeconds < 0 || marker.endSeconds > replay.durationSeconds || marker.endSeconds < marker.startSeconds || marker.t !== marker.endSeconds) refuse('Observation interval must lie within the source replay')
    if (prior.family === 'beta' ? ![0, 1].includes(marker.value) : marker.value <= 0 || marker.value > 120 || Math.abs(marker.value - (marker.endSeconds - marker.startSeconds)) > 0.1) refuse('Use a binary attempt outcome or the measured interval duration in seconds')
    if (!Number.isFinite(Date.parse(marker.observedAt)) || Date.parse(marker.observedAt) > now + 60000) refuse('A valid non-future observation date is required')
    return { observationId: marker.observationId, team: robot.team, metric: marker.metric, revision: marker.revision.trim(), value: marker.value, at: new Date(marker.observedAt).toISOString(), interval: { start: marker.startSeconds, end: marker.endSeconds } }
  })
}

export function promoteReplayEvidence(team, id) {
  const row = replayRow(team, id)
  if (!row || row.deleted_at) refuse('Replay not found', 404)
  const record = JSON.parse(row.data), replay = validateReplay(record.replay)
  if (!['manual', 'observed', 'telemetry'].includes(replay.source.kind)) refuse('Only reviewed real observations may update capability estimates')
  if (replay.source.reviewed !== true || record.review?.team !== team || record.review?.status !== 'team-reviewed') refuse('Save a team-reviewed revision before promoting evidence')
  const season = getSeason(record.seasonId)
  if (!season || !/\boverride\b/i.test(season.name)) refuse('Capability promotion requires a supported season adapter; this game configuration is pending')
  const observations = extractReplayEvidence(replay)
  const ancestors = new Set([id]); let root = id, parent = record.correctionOf
  for (let count = 0; parent; count++) {
    if (count >= 100 || ancestors.has(parent)) refuse('Invalid or excessively deep replay revision history')
    const ancestor = replayRow(team, parent)
    if (!ancestor) refuse('Replay revision history is unavailable')
    ancestors.add(parent); root = parent; parent = JSON.parse(ancestor.data).correctionOf
  }
  db.exec('BEGIN IMMEDIATE')
  try {
    const batch = get('SELECT * FROM replay_evidence_batches WHERE team_number=? AND root_id=?', team, root)
    if (batch?.active_replay_id === id) {
      const links = all('SELECT active FROM replay_evidence_links WHERE team_number=? AND source_replay_id=?', team, id)
      if (links.some(link => !link.active)) refuse('Evidence was retracted; save and review a new correction before promoting it', 409)
      db.exec('COMMIT'); return { created: 0, superseded: 0, idempotent: true }
    }
    if (batch && !ancestors.has(batch.active_replay_id)) refuse('Promote a correction of the latest promoted replay revision', 409)
    if (!batch && !observations.length) refuse('This replay has no supported capability observations')
    for (const observation of observations) if (get('SELECT observation_id FROM replay_evidence_links WHERE team_number=? AND observation_id=? AND root_id<>? AND active=1', team, observation.observationId, root)) refuse('This observation is already active in another replay review', 409)
    const superseded = Number(run('UPDATE replay_evidence_links SET active=0 WHERE team_number=? AND root_id=? AND active=1', team, root).changes)
    for (const observation of observations) {
      const strategy = create(team, 'strategy-observations', { ...observation, seasonId: String(season.id), eventSku: row.event_sku, source: 'team-reviewed-replay', sourceReplayId: id, sourceKind: replay.source.kind, review: record.review })
      const hash = createHash('sha256').update(JSON.stringify(observation)).digest('hex')
      run('INSERT INTO replay_evidence_links VALUES(?,?,?,?,?,?,1)', team, root, id, observation.observationId, strategy.id, hash)
    }
    run('INSERT INTO replay_evidence_batches VALUES(?,?,?) ON CONFLICT(team_number,root_id) DO UPDATE SET active_replay_id=excluded.active_replay_id', team, root, id)
    db.exec('COMMIT'); return { created: observations.length, superseded, idempotent: false }
  } catch (error) { db.exec('ROLLBACK'); throw error }
}
export function inactiveReplayEvidence(team) {
  return new Set(all("SELECT link.strategy_record_id FROM replay_evidence_links link LEFT JOIN ws_records source ON source.id=link.source_replay_id AND source.team_number=link.team_number WHERE link.team_number=? AND (link.active=0 OR source.id IS NULL OR source.deleted_at IS NOT NULL)", team).map(row => row.strategy_record_id))
}
export function retractReplayEvidence(team, replayId) {
  return run('UPDATE replay_evidence_links SET active=0 WHERE team_number=? AND source_replay_id=? AND active=1', team, replayId).changes
}
