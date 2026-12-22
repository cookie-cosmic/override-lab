import { chromium } from '@playwright/test'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import AxeBuilder from '@axe-core/playwright'
const child=spawn(process.execPath,['scripts/dominion-fixture-server.js'],{env:{...process.env,PORT:'4694',HOST:'127.0.0.1'},stdio:['ignore','pipe','pipe']})
let browser
try {
 await new Promise((resolve,reject)=>{child.stdout.on('data',d=>{if(String(d).includes('listening'))resolve()});child.stderr.on('data',d=>process.stderr.write(d));child.on('exit',()=>reject(Error('fixture exited')))})
 browser=await chromium.launch({channel:'chrome'})
 const context=await browser.newContext()
 const page=await context.newPage()
 await page.addInitScript(()=>{if(!localStorage.getItem('apex-fixture-initialized')){localStorage.setItem('override-lab:session','dominion-fixture-1A');localStorage.setItem('apex-fixture-initialized','1')};localStorage.setItem('override-lab:theme','dark')})
 const phase=process.argv[2]||'after'
 fs.mkdirSync('qa/apex/'+phase,{recursive:true})
 const routes={overview:'home',matchday:'match-day?view=matches',scouting:'intelligence?tab=notes',teams:'intelligence?tab=lab',simulation:'simulation?tab=match',tournament:'tournaments',alliance:'match-day?view=brief',settings:'settings',field:'simulation?tab=field',montecarlo:'simulation?tab=strategy',analytics:'intelligence?tab=analytics',counters:'intelligence?tab=strategy',registry:'events?section=registry',preferences:'settings?tab=preferences'}
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 for(const [name,path] of Object.entries(routes)){
 await page.setViewportSize({width:1440,height:1000})
 await page.goto('http://127.0.0.1:4694/#/'+path+(path.includes('?')?'&':'?')+'event=SYNTHETIC&season=9001')
 await page.waitForTimeout(1000)
 if(name==='tournament')await page.getByRole('heading',{name:'Seed distribution · 1A',exact:true}).waitFor({timeout:60000})
 await page.screenshot({path:'qa/apex/'+phase+'/'+name+'-desktop.png',fullPage:true})
 if(['overview','matchday'].includes(name)){
 await page.setViewportSize({width:390,height:844})
 await page.waitForTimeout(400)
 await page.screenshot({path:'qa/apex/'+phase+'/'+name+'-mobile.png',fullPage:true})
 }
 }
 if(phase === 'after'){
 await page.evaluate(()=>localStorage.setItem('override-lab:session','dominion-owner'))
 await page.reload()
 for(const route of ['owner','data','rules']){
 await page.setViewportSize({width:1440,height:1000})
 await page.goto('http://127.0.0.1:4694/#/'+route+'?event=SYNTHETIC&season=9001')
 await page.waitForTimeout(800)
 await page.screenshot({path:'qa/apex/after/'+route+'-desktop.png',fullPage:true})
 }
 // Create only throwaway fixture records through the unchanged authorized API.
 const post=async(path,body,token='dominion-owner')=>{
  const response=await fetch('http://127.0.0.1:4694'+path,{method:'POST',headers:{'content-type':'application/json',...(token?{'x-ol-session':token}:{})},body:JSON.stringify(body)})
  assert.equal(response.status,200,path)
  return response.json()
 }
 const created=await post('/api/access/chapters',{name:'Synthetic Apex chapter',adminEnabled:false})
 const id=created.chapter.id
 for(const team of ['1A','3C'])await post('/api/access/chapters/'+id+'/teams',{team})
 const issued=await post('/api/access/chapters/'+id+'/code',{})
 const session=await post('/api/access/chapter',{code:issued.code},'')
 await page.evaluate(token=>localStorage.setItem('override-lab:session',token),session.token)
 await page.reload()
 await page.goto('http://127.0.0.1:4694/#/chapter')
 await page.getByLabel('Find a team',{exact:true}).waitFor()
 await page.getByLabel('Find a team',{exact:true}).fill('1A')
 assert.equal(await page.locator('.team-grid .team-card').count(),1)
 await page.getByLabel('Find a team',{exact:true}).fill('')
 await page.screenshot({path:'qa/apex/after/chapter-desktop.png',fullPage:true})
 const chapterAxe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()
 await page.setViewportSize({width:390,height:844})
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
 await page.screenshot({path:'qa/apex/after/chapter-mobile.png',fullPage:true})
 await page.getByRole('button',{name:'Access Codes',exact:true}).click()
 await page.getByRole('heading',{name:'Access codes',exact:true}).waitFor()
 const report={chapterDirectoryFilter:true,chapterAccessCodes:true,mobileOverflow:false,violations:chapterAxe.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))}
 fs.writeFileSync('qa/apex/administration-results.json',JSON.stringify(report,null,2))
 assert.equal(report.violations.length,0)
 await page.setViewportSize({width:1440,height:1000})
 }
 if(phase === 'after'){
 await page.evaluate(()=>localStorage.removeItem('override-lab:session'))
 await page.reload()
 for(const route of ['home','teams?team=1A','team-login','chapter-login']){
 await page.goto('http://127.0.0.1:4694/#/'+route)
 await page.waitForTimeout(400)
 await page.screenshot({path:'qa/apex/after/public-'+route.split('?')[0]+'.png',fullPage:true})
 }
 }
 console.log(JSON.stringify({errors}))
}finally{await browser?.close();child.kill()}
