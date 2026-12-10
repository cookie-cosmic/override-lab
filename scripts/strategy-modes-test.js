import assert from 'node:assert/strict'
import { capabilityProfile } from '../src/strategy/capabilities.js'
import { optimize } from '../src/strategy/engine.js'
const profiles=['1A','2B','3C','4D'].map(team=>capabilityProfile(team))
for(const mode of ['quick','standard','deep']){
  const start=performance.now()
  console.log(`Running ${mode} strategy search and independent validation…`)
  const result=await optimize({profiles,mode,seed:424242,side:'red',risk:'balanced',level:'standard'})
  assert.equal(result.finalists.length,2)
  for(const row of result.finalists){assert.ok(Number.isFinite(row.win)&&row.win>=0&&row.win<=1);assert.ok(Number.isFinite(row.meanMargin))}
  assert.equal(result.mode,mode)
  console.log(`PASS ${mode}: ${Math.round(performance.now()-start)} ms; valid finalists and probabilities.`)
}
