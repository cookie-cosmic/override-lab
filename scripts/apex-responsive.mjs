import {chromium} from '@playwright/test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const browser=await chromium.launch({channel:'chrome'})
const page=await browser.newPage()
const errors=[],results=[]
page.on('pageerror',e=>errors.push(e.message))
await page.addInitScript(()=>{localStorage.setItem('override-lab:session','dominion-fixture-1A');localStorage.setItem('override-lab:theme','dark')})
const base='http://127.0.0.1:4695/#/'
try{
 for(const width of [360,390,430,768,1024,1440,1920]){
 await page.setViewportSize({width,height:1000})
 for(const route of ['home','match-day?view=matches','intelligence?tab=notes','intelligence?tab=lab','simulation?tab=match','tournaments','match-day?view=brief','settings','events','simulation?tab=field','simulation?tab=strategy','intelligence?tab=analytics','intelligence?tab=strategy&opp=3C','intelligence?tab=teams','events?section=registry','events?section=rules','settings?tab=preferences','simulation?tab=alliance']){
 await page.goto(base+route+(route.includes('?')?'&':'?')+'event=SYNTHETIC&season=9001')
 await page.waitForTimeout(450)
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
 results.push({width,route,overflow})
 }
 }
 await page.setViewportSize({width:1440,height:1000})
 for(const route of ['simulation?tab=replay','simulation?tab=practice','stream/SYNTHETIC','testing','operations','match-day?view=video','match-day?tab=operations']){
 await page.goto(base+route)
 await page.getByText('This interface has been retired from the competition workspace.',{exact:false}).waitFor()
 }
 await page.goto(base+'home?event=SYNTHETIC&season=9001')
 await page.keyboard.press('Control+k')
 await page.getByRole('dialog').waitFor()
 await page.getByRole('combobox',{name:'Search tools, teams and events'}).fill('Tournament')
 await page.getByRole('button',{name:/Tournament Outlook/}).first().waitFor()
 await page.keyboard.press('Escape')
 assert.equal(await page.getByRole('dialog').count(),0)
 await page.emulateMedia({reducedMotion:'reduce'})
 const duration=await page.locator('.nav-indicator').evaluate(e=>getComputedStyle(e).transitionDuration)
 assert.match(duration,/0s|1e-05s/)
 await page.setViewportSize({width:720,height:500})
 // 1440x1000 screen at 200% effective layout scale: 720x500 CSS pixels.
 // This checks reflow, not a physical browser's toolbar zoom setting.
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true)
 await page.keyboard.press('Control+k')
 await page.getByRole('combobox',{name:'Search tools, teams and events'}).waitFor()
 await page.keyboard.press('Escape')
 await page.screenshot({path:'qa/apex/zoom-review.png',fullPage:true})
 const touchContext=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true})
 const touch=await touchContext.newPage()
 await touch.addInitScript(()=>localStorage.setItem('override-lab:session','dominion-fixture-1A'))
 await touch.goto(base+'home?event=SYNTHETIC&season=9001')
 await touch.getByRole('button',{name:'More',exact:true}).tap()
 await touch.getByRole('button',{name:'Close navigation menu',exact:true}).tap()
 await touch.getByTitle('Search tools, teams and events',{exact:true}).tap()
 await touch.getByRole('combobox',{name:'Search tools, teams and events'}).waitFor()
 await touchContext.close()
 fs.writeFileSync('qa/apex/responsive-results.json',JSON.stringify({results,errors,reducedMotion:duration,touchMenuAndSearch:true,zoomReflow:{effectiveScale:2,cssViewport:[720,500],physicalToolbarZoomTested:false}},null,2))
 console.log(JSON.stringify({checks:results.length,overflows:results.filter(r=>r.overflow>1),errors},null,2))
 assert.equal(errors.length,0)
 assert.equal(results.filter(r=>r.overflow>1).length,0)
}finally{await browser.close()}
