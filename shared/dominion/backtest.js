import {simulateTournament} from './engine.js'
import {validateCheckpoint,evaluateForecasts} from './validation.js'

// Replay immutable server captures, never ratings reconstructed from final scores.
// Later observation time is distinct from official result publication time.
export async function replayCheckpointPair(before,after,{seed=424242,trials=1000,target=8}={},progress=()=>{}) {
  validateCheckpoint(before?.snapshot,before?.recordedAt)
  validateCheckpoint(after?.snapshot,after?.recordedAt)
  const a=before.snapshot,b=after.snapshot
  if([before,after].some(c=>!Number.isFinite(Date.parse(c.snapshot.syncedAt))||Date.parse(c.snapshot.syncedAt)>Date.parse(c.recordedAt)))throw new Error('Both captures need source synchronization timestamps at or before capture')
  if(Date.parse(before.recordedAt)>=Date.parse(after.recordedAt))throw new Error('Choose an earlier checkpoint and a later outcome checkpoint')
  if(!a.sku || a.sku!==b.sku || a.team!==b.team || a.division!==b.division || a.event?.seasonId!==b.event?.seasonId || a.rules?.version!==b.rules?.version || [...a.teams].sort().join()!==[...b.teams].sort().join())throw new Error('Checkpoints must cover the same event, team, division, season, rules and participants')
  if(!Number.isInteger(trials)||trials<100||trials>10000)throw new Error('Replay budgets support 100–10,000 trials')
  const identity=m=>JSON.stringify({red:m.red,blue:m.blue,surrogates:m.surrogates,disqualified:m.disqualified})
  const later=new Map(b.matches.map(m=>[m.key,m])),skipped=[],eligible=[]
  for(const m of a.matches.filter(m=>!m.completed)) {
    const outcome=later.get(m.key)
    if(!outcome?.completed){skipped.push({key:m.key,reason:'No later completed result'});continue}
    if(identity(m)!==identity(outcome)){skipped.push({key:m.key,reason:'Participants or eligibility changed'});continue}
    if(![outcome.redScore,outcome.blueScore].every(n=>Number.isFinite(n)&&n>=0)){skipped.push({key:m.key,reason:'Invalid later scores'});continue}
    eligible.push(outcome)
  }
  if(!eligible.length)throw new Error('No unchanged, previously unplayed matches have completed between these captures')
  target=Math.min(target,a.teams.length)
  // Clear every hypothetical option. The later model is never passed to simulation.
  const forecast=await simulateTournament({...a,seed,trials,target,overrides:[],adjustments:{},elimination:false,draft:{}},progress)
  const matches=evaluateForecasts(eligible.map(m=>({id:m.key,recordedAt:before.recordedAt,resultAvailableAt:after.recordedAt,probability:forecast.matches.find(p=>p.key===m.key).red,outcome:Number(m.redScore>m.blueScore),baselineProbability:.5})))
  const complete=b.matches.every(m=>m.completed)&&b.matches.length===a.matches.length&&a.matches.every(m=>later.has(m.key)&&identity(m)===identity(later.get(m.key)))
  const order=b.officialOrder||[],finalOrderKnown=complete&&order.length===b.teams.length&&new Set(order).size===order.length&&order.every(t=>b.teams.includes(t))
  const targets=finalOrderKnown?evaluateForecasts(forecast.teams.map(t=>({id:t.team,recordedAt:before.recordedAt,resultAvailableAt:after.recordedAt,probability:t.targetProbability,outcome:Number(order.indexOf(t.team)<target),expectedSeed:t.expectedSeed,actualSeed:order.indexOf(t.team)+1,interval:t.interval,
    baselineProbability:Number(a.officialOrder.indexOf(t.team)>=0&&a.officialOrder.indexOf(t.team)<target)}))):null
  return {modelVersion:forecast.modelVersion,parameterVersion:forecast.parameterVersion,rulesVersion:forecast.rulesVersion,seed,trials,target,earlierHash:a.stateHash,laterHash:b.stateHash,recordedAt:before.recordedAt,outcomesObservedAt:after.recordedAt,matches,targets,skipped,
    cohort:{event:a.sku,division:a.division,uniqueMatches:eligible.length,finalStandingsAvailable:finalOrderKnown},
    claim:'Retrospective current-model replay using only earlier captured state. Later capture proves local observation, not official publication time. Binary match metric is red win versus blue win or tie. One event has correlated outcomes; these descriptive metrics do not establish calibration or superiority. Baselines: constant 50% red win and current official target membership.'}
}
