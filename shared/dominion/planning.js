import {random,seedOf} from '../../src/strategy/random.js'
import {emptyStanding} from './standings.js'
import {validateConfig} from './engine.js'
export const SCHEDULE_MODEL_VERSION='hypothetical-balanced-rounds-1'
export function hypotheticalConfig({rules,teamPriors,rounds,seed,trials=1000,target=4,team,elimination=false,finalsBestOf=1}) {
  if(!Array.isArray(teamPriors)||teamPriors.length<4||teamPriors.length>256||teamPriors.length%4!==0||new Set(teamPriors.map(p=>p.team)).size!==teamPriors.length)throw new Error('Hypothetical schedules require 4–256 distinct teams in groups of four')
  if(!Number.isInteger(rounds)||rounds<1||rounds>20)throw new Error('Choose 1–20 hypothetical rounds')
  const profiles={}
  for(const p of teamPriors){
    if(!/^[0-9]{1,5}[A-Z]?$/.test(p.team||'')||['mean','uncertainty','variation'].some(k=>typeof p[k]!=='number'||!Number.isFinite(p[k])||p[k]<0||p[k]>100000))throw new Error('Every hypothetical team requires explicit nonnegative strength, uncertainty and match variation assumptions')
    profiles[p.team]={team:p.team,mean:p.mean,uncertainty:p.uncertainty,variation:p.variation,awp:.5,source:'Explicit user assumptions; no measured robot capability claim',observations:0}
  }
  const teams=teamPriors.map(p=>p.team),rng=random(seedOf(seed,'hypothetical-schedule')),pairCounts=new Map(),matches=[]
  const pair=(a,b)=>[a,b].sort().join(':')
  for(let round=0;round<rounds;round++){
    let chosen=null,best=Infinity
    for(let attempt=0;attempt<16;attempt++){
      const permutation=[...teams]
      for(let i=permutation.length-1;i>0;i--){const j=Math.floor(rng.uniform()*(i+1));[permutation[i],permutation[j]]=[permutation[j],permutation[i]]}
      let cost=0
      for(let i=0;i<permutation.length;i+=4)for(const offset of [0,2])cost+=pairCounts.get(pair(permutation[i+offset],permutation[i+offset+1]))||0
      if(cost<best){best=cost;chosen=permutation}
    }
    for(let i=0;i<chosen.length;i+=4){
      const red=chosen.slice(i,i+2),blue=chosen.slice(i+2,i+4)
      for(const side of [red,blue]){const key=pair(...side);pairCounts.set(key,(pairCounts.get(key)||0)+1)}
      matches.push({key:`${SCHEDULE_MODEL_VERSION}:${seed}:${round}:${i/4}`,round:2,matchnum:matches.length+1,red,blue,completed:false,participationKnown:true,surrogates:[],disqualified:[],scheduled:null,source:'hypothetical schedule'})
    }
  }
  return validateConfig({rules,teams,profiles,matches,base:teams.map(emptyStanding),team:team||teams[0],target,trials,seed,elimination,finalsBestOf,modelBasis:'user-assumptions',scheduleModelVersion:SCHEDULE_MODEL_VERSION,hypothetical:true})
}
// Conservative outer bounds, using ranking points alone. Shared-match constraints can
// tighten the feasible set; ignoring those constraints makes these bounds wider, never stronger.
export function rankingPointBounds(config) {
  const {rules,teams,matches,base,team,target}=config
  const intervals=new Map(base.map(s=>[s.team,{team:s.team,min:s.wp,max:s.wp,played:s.played}]))
  for(const m of matches.filter(m=>!m.completed)){
    const forced=(config.overrides||[]).find(o=>o.key===m.key)
    let winner=forced?.outcome
    if(winner==='scores')winner=forced.redScore>forced.blueScore?'red':forced.blueScore>forced.redScore?'blue':'tie'
    for(const side of ['red','blue'])for(const t of m[side]){
      if((m.surrogates||[]).includes(t))continue
      const row=intervals.get(t);row.played++
      if((m.disqualified||[]).includes(t))continue
      const known=winner==='red'||winner==='blue'||winner==='tie'
      const points=winner==='tie'?rules.tie:winner===side?rules.win:rules.loss
      const awp=forced?.awp?.[side]
      row.min+=(known?points:Math.min(rules.loss,rules.tie,rules.win))+(awp===true?rules.awp:0)
      row.max+=(known?points:Math.max(rules.loss,rules.tie,rules.win))+(awp===false?0:rules.awp)
    }
  }
  const own=intervals.get(team)
  if(!own||!Number.isInteger(target)||target<1||target>teams.length)throw new Error('A valid target and participating team are required for bounds')
  const average=(r,key)=>r[key]/(r.played||1)
  const other=[...intervals.values()].filter(r=>r.team!==team)
  let bestSeedLowerBound=1+other.filter(r=>average(r,'min')>average(own,'max')+1e-10).length
  let worstSeedUpperBound=1+other.filter(r=>average(r,'max')>=average(own,'min')-1e-10).length
  if(matches.every(m=>m.completed)&&config.officialOrder?.length===teams.length){bestSeedLowerBound=config.officialOrder.indexOf(team)+1;worstSeedUpperBound=bestSeedLowerBound}
  return {bestSeedLowerBound,worstSeedUpperBound,rankingPointRange:[own.min,own.max],averageRange:[average(own,'min'),average(own,'max')],classification:worstSeedUpperBound<=target?'guaranteed under verified constraints':bestSeedLowerBound>target?'ruled out under verified constraints':'not resolved by conservative bounds',proof:'Strict ranking-point dominance; ties are allowed to break against the target. These are outer bounds, not a claim that every seed between them is feasible. Conditional on the published schedule, supported rules and explicit overrides.'}
}
