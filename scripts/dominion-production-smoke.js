// Read-only public production smoke. Never supplies a session or changes hosted data.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {chromium} from '@playwright/test'
const expected=process.argv[2]
assert.match(expected||'',/^[a-f0-9]{40}$/,'Pass the exact expected Git revision')
const api='https://override-lab.onrender.com',site='https://override-lab.web.app'
const get=path=>fetch(api+path,{signal:AbortSignal.timeout(30000)})
const health=await (await get('/api/health')).json()
assert.equal(health.ok,true);assert.equal(health.release,expected)
console.log(`PASS Render healthy at exact revision ${expected}`)
const events=await (await get('/api/events')).json(),sku=events.events?.[0]?.sku
assert.ok(sku,'An existing public archived event is required for smoke tests')
for(const path of [`/api/events/${sku}/matches`,`/api/events/${sku}/tables`])assert.equal((await get(path)).status,200)
console.log('PASS existing public event schedule and standings endpoints')
for(const path of [`/api/events/${sku}/scenarios`,`/api/events/${sku}/alliance-context`,'/api/workspace/dominion-checkpoints','/api/workspace/alliance-briefings'])assert.ok([401,403].includes((await get(path)).status),path)
console.log('PASS public access to private forecast, checkpoint and briefing routes is denied')
const html=await (await fetch(site)).text(),asset=html.match(/src="(\/assets\/index-[^"]+\.js)"/)?.[1]
assert.ok(asset,'Expected the existing Vite production entry point')
const bytes=Buffer.from(await (await fetch(site+asset)).arrayBuffer()),hash=createHash('sha256').update(bytes).digest('hex')
if(process.argv.includes('--compare-build'))assert.deepEqual(bytes,readFileSync('dist'+asset),'Production frontend must match the locally tested build exactly')
console.log(`PASS Firebase asset ${asset} sha256=${hash}${process.argv.includes('--compare-build')?' matches tested build':''}`)
if(process.argv.includes('--http-only')) { console.log('SKIPPED browser checks by explicit --http-only option; use the cloud browser for both entry points. Authenticated production positive flows remain unverified.'); process.exit(0) }
const browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE||chromium.executablePath(),headless:true,args:['--no-sandbox']})
try {
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message))
 for(const view of ['scenarios','brief']) {
  await page.goto(`${site}/#/match-day?event=${encodeURIComponent(sku)}&view=${view}`,{waitUntil:'domcontentloaded',timeout:60000})
  await page.getByText('Sign in to continue',{exact:true}).waitFor({timeout:30000})
  console.log(`PASS ${view} production entry point preserves the sign-in gate`)
 }
 assert.deepEqual(errors,[])
 console.log('BLOCKED authenticated production positive flows: no authorized signed-in session supplied. Use the separate isolated authenticated browser suite; do not bypass this gate.')
} finally {await browser.close()}
