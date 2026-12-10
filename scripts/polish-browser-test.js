// Real bundled UI with clearly synthetic event data; captures are labeled in the guide.
import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
const root = path.resolve('dist'), out = path.resolve(process.env.POLISH_CAPTURE_DIR || 'output/pdf/images')
fs.mkdirSync(out, { recursive: true })
const server = http.createServer((req, res) => {
  const file = path.resolve(root, '.' + new URL(req.url, 'http://localhost').pathname)
  if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return }
  const target = fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(root, 'index.html')
  res.setHeader('content-type', target.endsWith('.js') ? 'application/javascript' : target.endsWith('.css') ? 'text/css' : 'text/html')
  res.end(fs.readFileSync(target))
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
let browser
try {
  browser = await chromium.launch({ ...(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : { channel: 'msedge' }), headless: true })
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const match = { key: 'DEMO::1', round: 2, roundLabel: 'Qualification', matchnum: 12, division: 'Example division', field: 'Field 1', scheduled: new Date(Date.now() + 15 * 60000).toISOString(), red: ['1A', '2B'], blue: ['3C', '4D'], scored: false }
  let reviewRequests = 0
  await page.route('**/api/**', async route => {
    const u = new URL(route.request().url()), p = u.pathname
    let data = {}
    if (p === '/api/access') data = { kind: 'team', team: '1A', features: ['fieldSimulator', 'scouting', 'matchDay', 'streamAnalysis', 'simulation'], owner: false }
    else if (p === '/api/seasons') data = { seasons: [{ id: 9002, name: 'Example unsupported season' }], activeCompetition: { id: 9002, name: 'Example unsupported season' } }
    else if (p === '/api/events') data = { events: [{ sku: 'DEMO', name: 'Illustrative event - synthetic data' }] }
    else if (p.endsWith('/matches')) data = { matches: [match] }
    else if (p.endsWith('/intelligence')) {
      assert.equal(u.searchParams.get('mode'), 'reviews'); reviewRequests++
      data = { reviews: [{ ...match, scored: true, score: 38, opponent: 26, positives: ['Your alliance finished 12 points ahead.'], improvements: ['Compare the next opponents before queueing.'] }] }
    } else if (p.endsWith('/recordings')) data = { matches: [{ matchKey: match.key, matchNumber: 12, round: 2, teams: [...match.red, ...match.blue], references: [] }], candidates: [], coverage: { linked: 0, matches: 1, note: 'Illustrative event with no recording links.' } }
    else if (p.endsWith('/videos')) data = { videos: [] }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) })
  })
  // Deliberately no local team profile: a valid team session must suffice for the field.
  await page.addInitScript(() => localStorage.setItem('override-lab:session', 'synthetic-ui-session'))
  const base = `http://127.0.0.1:${server.address().port}`
  await page.goto(base + '/#/simulation?tab=field')
  await page.getByRole('button', { name: 'Open Override 2D sandbox' }).click()
  await page.getByRole('group', { name: 'Override field', exact: true }).waitFor()
  const add = page.getByRole('button', { name: 'Add red / yellow pin', exact: true })
  await add.click()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await page.screenshot({ animations: 'disabled', path: path.join(out, 'field.png') })
  await page.goto(base + '/#/match-analysis?event=DEMO')
  await page.getByRole('heading', { name: /Qualification 12/ }).waitFor()
  assert.ok(reviewRequests > 0)
  await page.screenshot({ animations: 'disabled', path: path.join(out, 'analysis.png') })
  await page.goto(base + '/#/kiosk?event=DEMO&own=999Z')
  const kiosk = page.getByRole('region', { name: 'Match-day kiosk' })
  await page.getByRole('heading', { name: 'Q12', exact: true }).waitFor()
  assert.equal(await page.locator('.kiosk-screen').evaluate(el => el.parentElement === document.body), true)
  assert.match(await page.locator('.kiosk-screen header').innerText(), /1A/)
  await page.screenshot({ animations: 'disabled', path: path.join(out, 'kiosk.png') })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await page.locator('.kiosk-screen').evaluate(el => el.scrollWidth <= el.clientWidth + 1), true)
  await page.keyboard.press('Escape')
  await page.waitForURL(/match-day/)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(base + '/#/match-day?event=DEMO&view=video')
  await page.getByText('Video coverage is limited.', { exact: false }).waitFor()
  await page.screenshot({ animations: 'disabled', path: path.join(out, 'video.png') })
  assert.deepEqual(errors, [])
  console.log('PASS: session-only 2D field edits/undo/redo; fast match reviews; window-level kiosk, mobile fit and Escape; explicit video coverage. Screenshots use synthetic data.')
} finally { await browser?.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) }
