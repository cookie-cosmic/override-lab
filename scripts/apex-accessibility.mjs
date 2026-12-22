import {chromium} from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({channel:'chrome'})
const context=await browser.newContext({viewport:{width:1440,height:1000}})
const page=await context.newPage()
await page.addInitScript(()=>{if(!localStorage.getItem('apex-fixture-initialized')){localStorage.setItem('override-lab:session','dominion-fixture-1A');localStorage.setItem('apex-fixture-initialized','1')}})
const reports=[]
try{
 for(const route of ['home','match-day?view=matches','intelligence?tab=notes','intelligence?tab=lab','simulation?tab=match','tournaments','match-day?view=brief','settings','events','settings?tab=preferences','settings?tab=data','events?section=registry','events?section=rules','simulation?tab=field','simulation?tab=strategy','intelligence?tab=analytics','intelligence?tab=strategy&opp=3C','simulation?tab=alliance']){
  await page.goto('http://127.0.0.1:4695/#/'+route+(route.includes('?')?'&':'?')+'event=SYNTHETIC&season=9001')
  await page.waitForTimeout(600)
  const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()
  reports.push({route,violations:result.violations.map(v=>({id:v.id,impact:v.impact,help:v.help,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))})
 }
 await page.evaluate(()=>localStorage.setItem('override-lab:theme','light'))
 await page.reload()
 for(const route of ['home','match-day?view=matches','intelligence?tab=lab','simulation?tab=field','simulation?tab=strategy','tournaments','settings?tab=preferences']){
  await page.goto('http://127.0.0.1:4695/#/'+route+(route.includes('?')?'&':'?')+'event=SYNTHETIC&season=9001')
  await page.waitForTimeout(300)
  const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()
  reports.push({route:'light/'+route,violations:result.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))})
 }
 await page.evaluate(()=>localStorage.setItem('override-lab:theme','dark'))
 await page.reload()
 await page.keyboard.press('Control+k')
 const palette=await new AxeBuilder({page}).include('.cmdk-backdrop').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()
 reports.push({route:'command-palette',violations:palette.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))})
 await page.keyboard.press('Escape')
 for(const mode of ['owner','public']){
  await page.evaluate(mode=>{if(mode==='owner')localStorage.setItem('override-lab:session','dominion-owner');else localStorage.removeItem('override-lab:session')},mode)
  await page.reload()
  for(const route of mode==='owner'?['owner','data']:['home','team-login','chapter-login']){
   await page.goto('http://127.0.0.1:4695/#/'+route+'?season=9001')
   await page.waitForTimeout(300)
   const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()
   reports.push({route:mode+'/'+route,violations:result.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))})
  }
 }
 fs.writeFileSync('qa/apex/accessibility-results.json',JSON.stringify(reports,null,2))
 console.log(JSON.stringify(reports.map(r=>({route:r.route,issues:r.violations.map(v=>({id:v.id,nodes:v.nodes.length,example:v.nodes[0]}))})),null,2))
 assert.equal(reports.reduce((sum,report)=>sum+report.violations.length,0),0)
}finally{await browser.close()}
