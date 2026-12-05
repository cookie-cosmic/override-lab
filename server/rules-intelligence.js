import { createHash } from 'node:crypto'
import { db, all, get, run, setMeta } from './db.js'
import { listSeasons } from './season-registry.js'

db.exec(`CREATE TABLE IF NOT EXISTS rules_sources (
  id TEXT PRIMARY KEY, source_url TEXT NOT NULL, document_hash TEXT NOT NULL,
  data TEXT NOT NULL, first_seen TEXT NOT NULL, last_seen TEXT NOT NULL,
  UNIQUE(source_url,document_hash)
);`)
const hash = value => createHash('sha256').update(value).digest('hex')
const textOnly = value => value.replace(/<[^>]*>/g, ' ').replace(/&(?:nbsp|amp);/g, ' ').replace(/\s+/g, ' ').trim()
const error = code => Object.assign(new Error(code), { code })
export function safeManualUrl(input, base = 'https://manuals.vex.com/') {
  const url = new URL(input, base)
  if (url.protocol !== 'https:' || url.hostname !== 'manuals.vex.com' || url.username || url.password || url.port) throw error('rules_source_not_allowed')
  url.hash = ''; return url
}
export async function fetchOfficialDocument(input, { fetcher = fetch, maxBytes = 2 * 1024 * 1024 } = {}) {
  let url = safeManualUrl(input)
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetcher(url, { redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { accept: 'text/html' } })
    if ([301, 302, 303, 307, 308].includes(res.status)) { url = safeManualUrl(res.headers.get('location') || '', url); continue }
    if (!res.ok) throw error(res.status === 403 || res.status === 401 ? 'rules_access_denied' : 'rules_upstream_unavailable')
    if (!/text\/html/i.test(res.headers.get('content-type') || '')) throw error('rules_content_type_unsupported')
    const reader = res.body.getReader(), chunks = []; let size = 0
    for (;;) {
      const part = await reader.read(); if (part.done) break
      size += part.value.length
      if (size > maxBytes) { await reader.cancel(); throw error('rules_document_too_large') }
      chunks.push(part.value)
    }
    const bytes = Buffer.concat(chunks)
    return { url: url.toString(), content: bytes.toString('utf8'), documentHash: hash(bytes), retrievedAt: new Date().toISOString() }
  }
  throw error('rules_redirect_limit')
}
export function discoverManualLinks(html) {
  const found = new Map()
  for (const match of html.matchAll(/<a\b[^>]*href\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi)) {
    let url
    try { url = safeManualUrl(match[2].replace(/&amp;/g, '&')) } catch { continue }
    const path = url.pathname.match(/^\/v5\/([a-z0-9-]+)\/v(\d+(?:\.\d+){1,2})\/(?:introduction\/)?$/i)
    if (!path) continue
    const title = textOnly(match[3])
    if (/VEX\s*U\b|VEX\s*AI\b|Section\s*[67]\b/i.test(title)) continue
    const introduction = `https://manuals.vex.com/v5/${path[1]}/v${path[2]}/introduction/`
    found.set(introduction, { url: introduction, gameSlug: path[1], version: path[2], title: title.slice(0, 240) })
  }
  return [...found.values()].slice(0, 8)
}
export function extractVersionDates(html, version) {
  const plain = textOnly(html)
  const month = '(?:January|February|March|April|May|June|July|August|September|October|November|December)'
  const date = `(${month} \\d{1,2}, \\d{4})`
  const rows = new RegExp(`${date} ${date} Version (\\d+(?:\\.\\d+){1,2})`, 'g')
  for (const row of plain.matchAll(rows)) if (row[3] === version) return { releaseDate: new Date(row[1] + ' UTC').toISOString().slice(0, 10), effectiveDate: new Date(row[2] + ' UTC').toISOString().slice(0, 10) }
  return { releaseDate: null, effectiveDate: null }
}
export function recordRuleSource(link, document, seasons = listSeasons()) {
  const dates = extractVersionDates(document.content, link.version)
  safeManualUrl(document.url)
  if (!/^[a-z0-9-]+$/i.test(link.gameSlug) || !/^[a-f0-9]{64}$/i.test(document.documentHash)) throw error('rules_source_invalid')
  const gameName = new RegExp(`(?:^|\\W)${link.gameSlug.replace(/-/g, ' ')}(?:$|\\W)`, 'i')
  const matches = seasons.filter(s => gameName.test(s.name))
  const data = { title: link.title, gameSlug: link.gameSlug, version: link.version, seasonId: matches.length === 1 ? matches[0].id : null, ...dates,
    documentUrl: document.url, retrievedAt: document.retrievedAt, scope: 'manual introduction/revision metadata; not a verified scoring engine', status: 'review-pending', scoringVerified: false }
  const id = hash(document.url + ':' + document.documentHash)
  run('INSERT INTO rules_sources VALUES(?,?,?,?,?,?) ON CONFLICT(source_url,document_hash) DO UPDATE SET last_seen=excluded.last_seen', id, document.url, document.documentHash, JSON.stringify(data), document.retrievedAt, document.retrievedAt)
  return id
}
export function rulesQueue() {
  let lastSync = null
  try { lastSync = JSON.parse(get('SELECT value FROM meta WHERE key=?', 'rules:last-sync')?.value || 'null') } catch { /* invalid diagnostics are not source evidence */ }
  return { lastSync, sources: all('SELECT id,source_url,document_hash,data,first_seen,last_seen FROM rules_sources ORDER BY last_seen DESC LIMIT 100').map(row => ({ ...row, data: JSON.parse(row.data) })) }
}
export function reviewRuleSource(id, decision) {
  if (!['source-reviewed', 'rejected'].includes(decision)) throw Object.assign(new Error('Invalid review decision'), { status: 400 })
  const row = get('SELECT data FROM rules_sources WHERE id=?', id)
  if (!row) throw Object.assign(new Error('Unknown rules source'), { status: 404 })
  const data = { ...JSON.parse(row.data), status: decision, reviewedAt: new Date().toISOString(), scoringVerified: false }
  run('UPDATE rules_sources SET data=? WHERE id=?', JSON.stringify(data), id)
  return data
}
export async function synchronizeRules({ fetcher = fetch } = {}) {
  try {
    const index = await fetchOfficialDocument('https://manuals.vex.com/', { fetcher })
    const links = discoverManualLinks(index.content)
    if (!links.length) throw error('rules_discovery_needs_review')
    const records = [], failures = []
    for (const link of links) {
      try { records.push(recordRuleSource(link, await fetchOfficialDocument(link.url, { fetcher }))) }
      catch (e) { failures.push({ url: link.url, code: e.code || 'rules_source_unavailable' }) }
    }
    const result = { status: failures.length ? 'partial' : 'succeeded', at: new Date().toISOString(), records: records.length, failures, indexHash: index.documentHash }
    setMeta('rules:access-review-required', failures.some(f => f.code === 'rules_access_denied') ? '1' : '0')
    setMeta('rules:last-sync', JSON.stringify(result)); return result
  } catch (e) {
    const result = { status: 'unavailable', at: new Date().toISOString(), code: e.code || 'rules_source_unavailable' }
    if (e.code === 'rules_access_denied') setMeta('rules:access-review-required', '1')
    setMeta('rules:last-sync', JSON.stringify(result)); return result
  }
}
