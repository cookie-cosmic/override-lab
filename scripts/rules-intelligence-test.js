import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
process.env.VEX_DATA_DIR = mkdtempSync(join(tmpdir(), 'rules-intelligence-'))
const { safeManualUrl, fetchOfficialDocument, discoverManualLinks, extractVersionDates, recordRuleSource, rulesQueue, reviewRuleSource, synchronizeRules } = await import('../server/rules-intelligence.js')
const { enqueueRulesDiscovery } = await import('../server/sync-jobs.js')
const { db } = await import('../server/db.js')
// Synthetic HTML and future game metadata, not a real game manual or official scoring fixture.
const html = '<a href="https://manuals.vex.com/v5/synthetic-orbital/v4.2/">VEX V5 Robotics Competition Synthetic Orbital Online Version</a><a href="https://evil.invalid/v5/other/v9.9/">Invalid</a><a href="https://manuals.vex.com/v5/synthetic-orbital/v4.2/vex-u/">VEX U Section 6</a>'
const intro = '<table><tr><td>December 3, 2026</td><td>December 10, 2026</td><td>Version 4.2</td></tr></table>'
test('manual discovery restricts program paths and official hosts', () => {
  const rows = discoverManualLinks(html)
  assert.equal(rows.length, 1); assert.equal(rows[0].version, '4.2')
  assert.equal(rows[0].url, 'https://manuals.vex.com/v5/synthetic-orbital/v4.2/introduction/')
  for (const url of ['http://manuals.vex.com/', 'https://manuals.vex.com.evil.invalid/', 'https://user@manuals.vex.com/', 'https://127.0.0.1/']) assert.throws(() => safeManualUrl(url))
})
test('release dates and effective dates remain distinct and unknowns stay unknown', () => {
  assert.deepEqual(extractVersionDates(intro, '4.2'), { releaseDate: '2026-12-03', effectiveDate: '2026-12-10' })
  assert.deepEqual(extractVersionDates(intro, '9.9'), { releaseDate: null, effectiveDate: null })
})
test('source documents are bounded, hashed and redirect checked', async () => {
  const fetcher = async () => new Response(intro, { headers: { 'content-type': 'text/html' } })
  const document = await fetchOfficialDocument('https://manuals.vex.com/', { fetcher })
  assert.equal(document.documentHash.length, 64)
  await assert.rejects(fetchOfficialDocument('https://manuals.vex.com/', { fetcher, maxBytes: 5 }), /too_large/)
  await assert.rejects(fetchOfficialDocument('https://manuals.vex.com/', { fetcher: async () => new Response('', { status: 302, headers: { location: 'http://127.0.0.1/private' } }) }), /not_allowed/)
})
test('source versions are preserved, metadata review never activates scoring', async () => {
  const link = discoverManualLinks(html)[0]
  const document = await fetchOfficialDocument(link.url, { fetcher: async () => new Response(intro, { headers: { 'content-type': 'text/html' } }) })
  const id = recordRuleSource(link, document, [])
  recordRuleSource(link, document, [])
  assert.equal(rulesQueue().sources.length, 1)
  const reviewed = reviewRuleSource(id, 'source-reviewed')
  assert.equal(reviewed.scoringVerified, false)
  assert.equal(reviewed.effectiveDate, '2026-12-10')
  assert.throws(() => reviewRuleSource(id, 'activate-engine'), /Invalid review/)
})
test('access denial is recorded without bypass or automatic retry', async () => {
  let requests = 0
  const result = await synchronizeRules({ fetcher: async () => { requests++; return new Response('', { status: 403 }) } })
  assert.equal(result.code, 'rules_access_denied'); assert.equal(requests, 1)
  assert.equal(enqueueRulesDiscovery(), null, 'denied sources require review before scheduled fetches resume')
  assert.equal(rulesQueue().lastSync.code, 'rules_access_denied')
})
test.after(() => db.close())
