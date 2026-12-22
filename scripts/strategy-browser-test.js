// Synthetic public/API fixtures. Real UI, production bundle and simulation worker.
import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
const root = path.resolve('dist')
const server = http.createServer((req, res) => {
  const file = path.resolve(root, '.' + new URL(req.url, 'http://localhost').pathname)
  if (!file.startsWith(root + path.sep) && file !== root) { res.writeHead(403); res.end(); return }
  const target = fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(root, 'index.html')
  res.setHeader('content-type', target.endsWith('.js') ? 'application/javascript' : target.endsWith('.css') ? 'text/css' : target.endsWith('.svg') ? 'image/svg+xml' : 'text/html')
  res.end(fs.readFileSync(target))
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
let browser
try {
  browser = await chromium.launch({ ...(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : { channel: 'msedge' }), headless: true })
  const page = await browser.newPage()
  const errors = [], lookups = [], lookupSeasons = [], replayWrites = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url())
    let body = {}
    if (url.pathname === '/api/seasons') body = { seasons: [{ id: 9001, registryId: 'V5RC:9001', name: 'Synthetic Override fixture' }, { id: 9002, registryId: 'V5RC:9002', name: 'Synthetic Bridge fixture' }], activeCompetition: { id: 9001, name: 'Synthetic Override fixture' } }
    else if (url.pathname === '/api/teams/dossier') body = { team: url.searchParams.get('team'), season: { id: 9001, name: 'Synthetic Override fixture' }, identity: { name: 'Synthetic robot', organization: 'Fixture organization', grade: 'High School', sourceSeason: 'Synthetic Override fixture' }, snapshot: { events: [] },
      skills: { combined: 42, driver: 22, autonomous: 20 }, awards: [{ key: 'fixture-award', name: 'Synthetic award', event: 'Synthetic event', sku: 'SYNTHETIC', season: 'Synthetic Override fixture', seasonId: 9001, verified: false }], highlight: null,
      shape: ['Alliance scoring', 'Match record', 'Robot skills', 'Consistency', 'Alliance margin', 'Recent form'].map((label, i) => ({ id: String(i), label, raw: i + 1, percentile: i === 3 ? null : 40 + i, cohortSize: 10, confidence: 'low', definition: 'Synthetic fixture metric', status: i === 3 ? 'insufficient data' : 'available' })),
      cohort: { label: 'Synthetic cohort', teams: 10 }, coverage: { note: 'Synthetic browser fixture; not real competition results.' }, stale: false, updatedAt: '2026-12-01' }
    else if (url.pathname.startsWith('/api/access')) body = { kind: 'team', team: '1A', features: ['simulation', 'streamAnalysis'], owner: false }
    else if (url.pathname.endsWith('/recordings')) body = { coverage: { matches: 2, linked: 1, note: 'Synthetic recording sources; no real footage.' }, candidates: [{ id: 'recording-fixture', label: 'Synthetic video link', url: 'https://www.youtube.com/watch?v=abcdefghijk', sources: ['user-submitted-event-link'], matchReferences: 1 }], matches: [{ matchKey: 'fixture-one', matchNumber: 1, round: 2, division: 'Synthetic division', teams: ['1A', '2B'], references: [{ url: 'https://www.youtube.com/watch?v=abcdefghijk', timestampSeconds: 30, timestampBasis: 'schedule-estimate', source: 'schedule-alignment' }] }, { matchKey: 'fixture-two', matchNumber: 2, round: 2, teams: ['3C', '4D'], references: [] }] }
    else if (url.pathname === '/api/events') body = { events: [] }
    else if (url.pathname === '/api/history') {
      lookups.push(url.searchParams.get('team'))
      lookupSeasons.push(url.searchParams.get('season'))
      body = { team: url.searchParams.get('team'), matches: 2, avgScore: 10, cv: 0.2 }
    } else if (url.pathname.startsWith('/api/workspace/')) {
      body = { records: [], record: { id: 'synthetic-save' } }
      if (url.pathname === '/api/workspace/replays' && route.request().method() === 'POST') {
        const payload = route.request().postDataJSON(); replayWrites.push({ season: url.searchParams.get('season'), ...payload })
        body.record = { ...payload, id: `synthetic-replay-${replayWrites.length}`, review: payload.replay.source.reviewed ? { status: 'team-reviewed', team: '1A' } : null }
      }
      if (url.pathname.endsWith('/promote')) body = { created: 1, superseded: 0 }
    }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) })
  })
  await page.addInitScript(() => localStorage.setItem('override-lab:session', 'synthetic-browser-fixture'))
  const base = `http://127.0.0.1:${server.address().port}`
  await page.goto(base + '/#/simulation?tab=strategy')
  await page.getByRole('heading', { name: 'Strategy Lab', exact: true }).waitFor()
  const inputs = page.locator('.strategy-lab .team-input input')
  await inputs.nth(0).pressSequentially('75019D', { delay: 30 })
  await page.waitForTimeout(400)
  assert.equal(lookups.includes('7'), false)
  assert.equal(lookups.includes('75019D'), false, 'typing must not perform exact history validation')
  await inputs.nth(0).press('Enter')
  await page.waitForTimeout(100)
  assert.equal(lookups.filter(t => t === '75019D').length, 1)
  assert.equal(lookupSeasons[0], '9001', 'Automatic season must resolve to the discovered upstream ID')
  for (const [i, team] of ['75019D', '2B', '3C', '4D'].entries()) {
    await inputs.nth(i).fill(team)
    await inputs.nth(i).press('Enter')
  }
  await page.getByRole('button', { name: 'Generate strategies', exact: true }).click()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByText('Simulation cancelled.', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Generate strategies', exact: true }).click()
  await page.getByRole('heading', { name: 'Compared strategies', exact: true }).waitFor({ timeout: 90000 })
  await page.getByRole('heading', { name: 'Tactical playbook', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Save privately', exact: true }).click()
  await page.getByText('Saved privately to your authorized team workspace.', { exact: true }).waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(400)
  assert.equal(await page.locator('.strategy-lab').evaluate(el => el.scrollWidth <= el.clientWidth + 1), true, 'mobile page must not overflow horizontally')
  await page.getByRole('combobox', { name: 'Competition season', exact: true }).selectOption('9002')
  await page.getByText(/Game configuration pending for Synthetic Bridge fixture/).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Generate strategies', exact: true }).count(), 0, 'future game must never use Override tactics')
  await page.getByRole('button', { name: 'Match Simulation', exact: true }).click()
  const futureInput = page.locator('.content .team-input input').first()
  await futureInput.fill('75019D'); await futureInput.press('Enter')
  await page.waitForTimeout(200)
  assert.ok(lookupSeasons.includes('9002'), 'selected season must reach the API and bypass other-season history cache')
  await page.getByRole('combobox', { name: 'Competition season', exact: true }).selectOption('')
  await page.waitForTimeout(200)
  assert.equal(new URLSearchParams(page.url().split('?')[1] || '').get('season'), null, 'Automatic must clear explicit selection')
  await page.goto(base + '/#/public/75019D?season=9001')
  await page.getByRole('heading', { name: 'Team intelligence dossier', exact: true }).waitFor()
  await page.getByRole('img', { name: /Performance Shape percentiles/ }).waitFor()
  await page.getByRole('button', { name: 'Trophy Shelf', exact: true }).click()
  await page.locator('article').getByText('Synthetic award', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  await page.getByLabel('Teams to compare (comma separated)', { exact: true }).fill('75019D, 2B, 3C, 4D')
  await page.getByRole('button', { name: 'Compare teams', exact: true }).click()
  await page.getByRole('cell', { name: '3C', exact: true }).first().waitFor()
  await page.getByRole('button', { name: 'Send four teams to Strategy Lab', exact: true }).click()
  await page.getByRole('heading', { name: 'Strategy Lab', exact: true }).waitFor()
  assert.equal(new URLSearchParams(page.url().split('?')[1]).get('blue'), '3C,4D')
  for (const retired of ['stream/SYNTHETIC','simulation?tab=replay&season=9002','simulation?tab=practice']) {
    await page.goto(base + '/#/' + retired)
    await page.getByText('This interface has been retired from the competition workspace.', { exact: false }).waitFor()
    assert.equal(await page.getByRole('heading', {name:'Match Replay',exact:true}).count(),0)
  }
  assert.deepEqual(errors, [])
  console.log('Browser checks passed: lookup, worker optimization, cancellation, save, mobile layout, season gates/isolation/reset, dossier radar, Trophy Shelf, comparison, simulation transfer and retired replay/practice routes. APIs are synthetic fixtures; authorization is separately tested.')
} finally { await browser?.close(); await new Promise(resolve => server.close(resolve)) }
