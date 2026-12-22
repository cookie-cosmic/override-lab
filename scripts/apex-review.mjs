import { chromium } from '@playwright/test'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
const child=spawn(process.execPath,['scripts/dominion-fixture-server.js'],{env:{...process.env,PORT:'4694',HOST:'127.0.0.1'},stdio:['ignore','pipe','pipe']})
let browser
try {
 await new Promise((resolve,reject)=>{child.stdout.on('data',d=>{if(String(d).includes('listening'))resolve()});child.stderr.on('data',d=>process.stderr.write(d));child.on('exit',()=>reject(Error('fixture exited')))})
 browser=await chromium.launch({channel:'chrome'})
 const page=await browser.newPage()
 await page.addInitScript(()=>{localStorage.setItem('override-lab:session','dominion-fixture-1A');localStorage.setItem('override-lab:theme','dark')})
 const phase=process.argv[2]||'after'
 fs.mkdirSync('qa/apex/'+phase,{recursive:true})
 const routes={overview:'home',matchday:'match-day?view=matches',scouting:'intelligence?tab=notes',teams:'intelligence?tab=lab',simulation:'simulation?tab=match',tournament:'tournaments',alliance:'match-day?view=brief',settings:'settings'}
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 for(const [name,path] of Object.entries(routes)){
 await page.setViewportSize({width:1440,height:1000})
 await page.goto('http://127.0.0.1:4694/#/'+path+(path.includes('?')?'&':'?')+'event=SYNTHETIC&season=9001')
 await page.waitForTimeout(1000)
 await page.screenshot({path:'qa/apex/'+phase+'/'+name+'-desktop.png',fullPage:true})
 if(['overview','matchday'].includes(name)){
 await page.setViewportSize({width:390,height:844})
 await page.waitForTimeout(400)
 await page.screenshot({path:'qa/apex/'+phase+'/'+name+'-mobile.png',fullPage:true})
 }
 }
 if(phase === 'after'){
 await page.evaluate(()=>localStorage.setItem('override-lab:session','dominion-owner'))
 for(const route of ['owner','chapter','data','rules']){
 await page.setViewportSize({width:1440,height:1000})
 await page.goto('http://127.0.0.1:4694/#/'+route+'?event=SYNTHETIC&season=9001')
 await page.waitForTimeout(800)
 await page.screenshot({path:'qa/apex/after/'+route+'-desktop.png',fullPage:true})
 }
 }
 if(phase === 'after'){
 await page.evaluate(()=>localStorage.removeItem('override-lab:session'))
 for(const route of ['home','teams?team=1A','team-login','chapter-login']){
 await page.goto('http://127.0.0.1:4694/#/'+route)
 await page.waitForTimeout(400)
 await page.screenshot({path:'qa/apex/after/public-'+route.split('?')[0]+'.png',fullPage:true})
 }
 }
 console.log(JSON.stringify({errors}))
}finally{await browser?.close();child.kill()}
