import { DatabaseSync, backup } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { gzipSync, gunzipSync } from 'node:zlib'

let revision = 0
let lastChanges = -1
export const persistenceEnabled = () => Boolean((process.env.RECOVERY_URL && process.env.RECOVERY_KEY) || (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY))
const dataDirectory = () => path.resolve(process.env.VEX_DATA_DIR || 'data')
const databasePath = () => process.env.VEX_DB || path.join(dataDirectory(), 'vex.db')
const checksum = buffer => crypto.createHash('sha256').update(buffer).digest('hex')

async function remote(route, options = {}) {
  const edge = Boolean(process.env.RECOVERY_URL)
  const target = edge ? process.env.RECOVERY_URL : process.env.SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/' + route
  const response = await fetch(target, {
    ...options,
    ...(edge ? { method: 'POST', body: JSON.stringify({ action: route.startsWith('rpc/') ? 'save' : 'read', ...(options.body ? JSON.parse(options.body) : {}) }) } : {}),
    signal: AbortSignal.timeout(20000),
    headers: {
      ...(edge ? { 'x-recovery-key': process.env.RECOVERY_KEY } : { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, authorization: 'Bearer ' + process.env.SUPABASE_SERVICE_ROLE_KEY }),
      'content-type': 'application/json',
      ...options.headers
    }
  })
  if (!response.ok) throw new Error('Durable database request failed (' + response.status + ')')
  return response.json()
}

function readArchive(directory, prefix = '') {
  if (!fs.existsSync(directory)) return {}
  const files = {}
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const filename = path.join(directory, entry.name)
    const relative = prefix + entry.name
    if (entry.isDirectory()) Object.assign(files, readArchive(filename, relative + '/'))
    else if (entry.isFile()) files[relative] = fs.readFileSync(filename).toString('base64')
  }
  return files
}

export async function restoreDurableState() {
  if (!persistenceEnabled()) return
  const rows = await remote('override_lab_snapshots?select=revision,payload,checksum&order=revision.desc&limit=1')
  if (!rows.length) return
  const row = rows[0]
  const compressed = Buffer.from(row.payload, 'base64')
  if (checksum(compressed) !== row.checksum) throw new Error('Remote database snapshot checksum failed')
  const packet = JSON.parse(gunzipSync(compressed, { maxOutputLength: 256 * 1024 * 1024 }).toString('utf8'))
  if (packet.format !== 1 || !packet.database) throw new Error('Unsupported recovery snapshot')
  const directory = dataDirectory()
  fs.mkdirSync(directory, { recursive: true })
  const staging = fs.mkdtempSync(path.join(directory, '.restore-'))
  const stagedDatabase = path.join(staging, 'vex.db')
  fs.writeFileSync(stagedDatabase, Buffer.from(packet.database, 'base64'))
  const test = new DatabaseSync(stagedDatabase, { readOnly: true })
  try {
    const result = test.prepare('PRAGMA integrity_check').get()
    if (result.integrity_check !== 'ok') throw new Error('Recovered SQLite integrity check failed')
  } finally { test.close() }
  for (const [name, value] of Object.entries(packet.archive || {})) {
    const destination = path.resolve(staging, 'archive', name)
    if (!destination.startsWith(path.resolve(staging, 'archive') + path.sep)) throw new Error('Unsafe recovery archive path')
    fs.mkdirSync(path.dirname(destination), { recursive: true })
    fs.writeFileSync(destination, Buffer.from(value, 'base64'))
  }
  const target = path.resolve(databasePath())
  fs.mkdirSync(path.dirname(target), { recursive: true })
  // Preserve the previous local database before installing a verified cloud copy.
  if (fs.existsSync(target)) fs.copyFileSync(target, path.join(staging, 'previous-local.db'))
  for (const suffix of ['-wal', '-shm']) fs.rmSync(target + suffix, { force: true })
  fs.copyFileSync(stagedDatabase, target)
  if (fs.existsSync(path.join(staging, 'archive'))) {
    fs.cpSync(path.join(staging, 'archive'), path.join(directory, 'archive'), { recursive: true })
  }
  revision = Number(row.revision)
  lastChanges = -1
  console.log('[storage] Restored verified revision ' + revision)
}

export async function persistDurableState(database) {
  if (!persistenceEnabled()) return
  const changes = Number(database.prepare('SELECT total_changes() AS count').get().count)
  if (changes === lastChanges) return
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'override-snapshot-'))
  try {
    const filename = path.join(staging, 'vex.db')
    await backup(database, filename)
    const packet = { format: 1, database: fs.readFileSync(filename).toString('base64'), archive: readArchive(path.join(dataDirectory(), 'archive')) }
    const compressed = gzipSync(JSON.stringify(packet))
    const result = await remote('rpc/override_lab_save_snapshot', {
      method: 'POST',
      body: JSON.stringify({ expected_revision: revision, snapshot_payload: compressed.toString('base64'), snapshot_checksum: checksum(compressed) })
    })
    revision = Number(result)
    lastChanges = changes
  } finally {
    fs.rmSync(staging, { recursive: true, force: true })
  }
}

// Serialize API operations when snapshots are enabled. Send each result only after its state
// is durable. A storage failure stops further requests, preventing later writes from masking it.
let queue = Promise.resolve()
let failure = null
export function durableApiOperation(operation) {
  const next = queue.then(async () => {
    if (failure) throw failure
    try { return await operation() }
    catch (error) { failure = error; throw error }
  })
  queue = next.catch(() => {})
  return next
}
