// Synthetic work-volume benchmark, not a prediction-accuracy evaluation.
import {simulateTournament} from '../shared/dominion/engine.js'
import {OVERRIDE_TOURNAMENT} from '../shared/dominion/rules.js'
import {emptyStanding} from '../shared/dominion/standings.js'
const results=[]
for(const [n,m,trials] of [[8,16,1000],[64,128,1000],[64,128,10000],[64,128,50000]]){
 const teams=Array.from({length:n},(_,i)=>`${i+1}A`),matches=Array.from({length:m},(_,i)=>({key:`synthetic-${i}`,red:[teams[i%n],teams[(i+1)%n]],blue:[teams[(i+2)%n],teams[(i+3)%n]],completed:false,surrogates:[],disqualified:[]}))
 const c={rules:OVERRIDE_TOURNAMENT,teams,matches,base:teams.map(emptyStanding),profiles:Object.fromEntries(teams.map((t,i)=>[t,{mean:20+i/4,uncertainty:3,variation:5,awp:.5}])),team:teams[0],target:8,seed:42,trials,elimination:true,finalsBestOf:1,draft:{policy:'strength'},timeoutMs:120000}
 global.gc?.();const before=process.memoryUsage(),started=performance.now()
 const result=await simulateTournament(c)
 global.gc?.();const after=process.memoryUsage()
 results.push({teams:n,matches:m,trials,elapsedMs:Math.round(performance.now()-started),heapDeltaKiB:Math.round((after.heapUsed-before.heapUsed)/1024),aggregateBytes:Buffer.byteLength(JSON.stringify(result)),apiRequests:0})
 console.log(JSON.stringify(results.at(-1)))
}
console.log('Synthetic benchmark only; no historical accuracy or free-hosting workload claim.')
