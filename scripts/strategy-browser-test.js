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
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const page = await browser.newPage()
  const errors = [], lookups = [], lookupSeasons = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url())
    let body = {}
    if (url.pathname === '/api/seasons') body = { seasons: [{ id: 9001, registryId: 'V5RC:9001', name: 'Synthetic Override fixture' }, { id: 9002, registryId: 'V5RC:9002', name: 'Synthetic Bridge fixture' }], activeCompetition: { id: 9001, name: 'Synthetic Override fixture' } }
    else if (url.pathname.startsWith('/api/access')) body = { kind: 'team', team: '1A', features: ['simulation'], owner: false }
    else if (url.pathname === '/api/events') body = { events: [] }
    else if (url.pathname === '/api/history') {
      lookups.push(url.searchParams.get('team'))
      lookupSeasons.push(url.searchParams.get('season'))
      body = { team: url.searchParams.get('team'), matches: 2, avgScore: 10, cv: 0.2 }
    } else if (url.pathname.startsWith('/api/workspace/')) body = { records: [], record: { id: 'synthetic-save' } }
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
  assert.deepEqual(errors, [])
  console.log('Browser checks passed: explicit lookup, worker optimization, cancellation, playbook, save interaction, mobile layout, future-season capability gate, season-scoped history and automatic-season reset. APIs are synthetic fixtures; actual authorization is separately tested.')
} finally { await browser?.close(); await new Promise(resolve => server.close(resolve)) }
