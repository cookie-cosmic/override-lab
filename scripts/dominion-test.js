import test from 'node:test'
import assert from 'node:assert/strict'
import {fixtureConfig,matches,teams,context,capability} from './dominion-fixtures.js'
import {OVERRIDE_TOURNAMENT,tournamentRules,allianceCount} from '../shared/dominion/rules.js'
import {emptyStanding,applyOutcome,rankStandings,reconcileOfficial,compareStanding} from '../shared/dominion/standings.js'
import {validateConfig,simulateTournament,tournamentTrial,matchImportance} from '../shared/dominion/engine.js'
import {selectAlliances,bracketRoundOne,runBracket,validateDraft} from '../shared/dominion/draft.js'
import {validateCapability,identifyAlliance,assessAlliance,buildBriefing,shareableBriefing,validateReview} from '../shared/dominion/alliance.js'
const config=fixtureConfig()
test('seeded complete tournament is reproducible with normalized distributions',async()=>{
 const a=await simulateTournament(config),b=await simulateTournament(config)
 assert.deepEqual({...a,elapsedMs:0},{...b,elapsedMs:0})
 for(const t of a.teams){assert.ok(Math.abs(t.distribution.reduce((a,b)=>a+b,0)-1)<1e-10);assert.ok(t.expectedSeed>=1&&t.expectedSeed<=8);assert.equal(t.targetProbability,t.distribution.slice(0,4).reduce((a,b)=>a+b,0))}
})
test('completed official matches remain fixed and each unplayed match has one shared result',()=>{
 const out=tournamentTrial(config,0)
 for(const m of matches.filter(m=>m.completed)){const actual=out.outcomes.find(x=>x.key===m.key);assert.equal(actual.redScore,m.redScore);assert.equal(actual.blueScore,m.blueScore);assert.equal(actual.official,true)}
 const remaining=out.outcomes.filter(m=>!m.official)
 assert.equal(remaining.length,8);assert.equal(new Set(remaining.map(m=>m.key)).size,8)
 const totalPlayed=out.standings.reduce((n,s)=>n+s.played,0)
 assert.equal(totalPlayed,matches.length*4)
})
test('forced outcomes and scores apply to every involved team; completed and conflicting overrides rejected',()=>{
 const key=matches[8].key
 const c=fixtureConfig({overrides:[{key,outcome:'scores',redScore:10,blueScore:20,autoWinner:'blue',awp:{red:false,blue:true}}]})
 assert.equal(tournamentTrial(c,0).outcomes.find(o=>o.key===key).blueScore,20)
 assert.throws(()=>validateConfig({...c,overrides:[...c.overrides,...c.overrides]}),/distinct/)
 assert.throws(()=>validateConfig({...c,overrides:[{key:matches[0].key,outcome:'blue'}]}),/official results/)
 assert.throws(()=>validateConfig({...c,overrides:[{key,outcome:'scores',redScore:-1,blueScore:2}]}),/Invalid hypothetical/)
})
test('team unavailable removes its mean and variation without changing other latent streams',()=>{
 const c=fixtureConfig({adjustments:{'1A':{unavailable:true}}})
 const a=tournamentTrial(config,2),b=tournamentTrial(c,2)
 for(const m of matches.filter(m=>!m.completed&&!m.red.includes('1A')&&!m.blue.includes('1A')))assert.deepEqual(a.outcomes.find(o=>o.key===m.key),b.outcomes.find(o=>o.key===m.key))
 assert.throws(()=>validateConfig(fixtureConfig({adjustments:{'9Z':{mean:1}}})),/assumption/)
})
test('ranking awards verified WP/AP/SP with surrogate and disqualification rules',()=>{
 const rows=new Map(teams.map(t=>[t,emptyStanding(t)])),m={red:teams.slice(0,2),blue:teams.slice(2,4),surrogates:['1A'],disqualified:['3C','4D']}
 applyOutcome(rows,m,{redScore:40,blueScore:20,autoWinner:'red',awp:{red:true,blue:false}},OVERRIDE_TOURNAMENT)
 assert.equal(rows.get('1A').played,0);assert.equal(rows.get('2B').wp,3);assert.equal(rows.get('2B').ap,10);assert.equal(rows.get('2B').sp,40)
 assert.equal(rows.get('3C').wp,0);assert.equal(rows.get('3C').ap,0);assert.equal(rows.get('3C').sp,0)
 assert.equal(rows.get('3C').losses,1)
})
test('ranking compares averages then first and second highest scores',()=>{
 const a={...emptyStanding('1A'),played:2,wp:4,ap:10,sp:20,highest:20,secondHighest:15}
 const b={...emptyStanding('2B'),played:4,wp:8,ap:20,sp:40,highest:20,secondHighest:14}
 assert.ok(compareStanding(a,b)<0);assert.equal(rankStandings(new Map([['a',a],['b',b]]))[0].team,'1A')
})
test('official ranking reconciliation detects corrections, unit mismatches and missing participation',()=>{
 const ranked=rankStandings(new Map(config.base.map(s=>[s.team,s]))),official=ranked.map(s=>({...s,rank:s.seed}))
 assert.equal(reconcileOfficial(teams,matches,official,OVERRIDE_TOURNAMENT).basis,'total')
 const avg=official.map(s=>({...s,wp:s.wp/(s.played||1),ap:s.ap/(s.played||1),sp:s.sp/(s.played||1)}))
 assert.equal(reconcileOfficial(teams,matches,avg,OVERRIDE_TOURNAMENT).basis,'average')
 const unknown=matches.map(m=>({...m,autoWinner:null,awp:{red:null,blue:null}}))
 assert.deepEqual(reconcileOfficial(teams,unknown,official,OVERRIDE_TOURNAMENT).rows,config.base)
 assert.throws(()=>reconcileOfficial(teams,matches,official.map((r,i)=>i? r:{...r,sp:r.sp+100}),OVERRIDE_TOURNAMENT),/disagree/)
 assert.throws(()=>reconcileOfficial(teams,matches.map(m=>({...m,participationKnown:false})),official,OVERRIDE_TOURNAMENT),/metadata/)
})
test('published final electronic seed order overrides simulated draw',()=>{
 const all=matches.map(m=>({...m,completed:true,redScore:1,blueScore:1,awp:{red:false,blue:false},autoWinner:'tie'}))
 const c=fixtureConfig({matches:all,officialOrder:[...teams].reverse()})
 assert.deepEqual(tournamentTrial(c,0).standings.map(s=>s.team),[...teams].reverse())
})
test('match importance is actual controlled rerunning with shared seeds',async()=>{
 const c=fixtureConfig({trials:100}),key=matches[8].key
 const a=await matchImportance(c,[key]),b=await matchImportance(c,[key])
 assert.deepEqual(a,b);assert.equal(a[0].swing,(a[0].redTarget-a[0].blueTarget)*100);assert.ok(a[0].errorPP>=0)
 await assert.rejects(matchImportance(c,new Array(25).fill(key)),/24 distinct/)
})
test('draft uses legal captain progression, eligibility, locked pairs and declining invitations',()=>{
 const standings=teams.map((team,i)=>({team,seed:i+1})),strength=Object.fromEntries(teams.map((t,i)=>[t,8-i]))
 const draft=selectAlliances(standings,strength,{seed:1,trial:0})
 assert.equal(draft[0].teams[0],'1A');assert.equal(new Set(draft.flatMap(a=>a.teams)).size,8)
 const locked=[{seed:1,teams:['1A','2B']}]
 assert.deepEqual(selectAlliances(standings,strength,{seed:1,trial:0,locked})[0],locked[0])
 assert.throws(()=>validateDraft([{seed:1,teams:['1A','1A']}],teams,4),/unique/)
 assert.throws(()=>selectAlliances(standings,strength,{seed:1,trial:0,locked:[{seed:1,teams:['2B','3C']}]}),/captain order/)
 assert.ok(selectAlliances(standings,strength,{seed:1,trial:0,unavailable:['1A']}).every(a=>!a.teams.includes('1A')))
 const declined=selectAlliances(standings,strength,{seed:1,trial:0,declined:['2B']})
 assert.ok(declined.every(a=>a.teams[1]!=='2B'))
 for(const [n,want] of [[40,16],[28,12],[20,8],[9,4]])assert.equal(allianceCount(n),want)
})
test('16-slot bracket grants byes, enforces series, tie limits and fixed official outcomes',()=>{
 const draft=teams.reduce((a,t,i)=>i%2?a:[...a,{seed:i/2+1,teams:teams.slice(i,i+2)}],[])
 assert.equal(bracketRoundOne(draft).length,8)
 const bracket=runBracket(draft,()=>({redScore:10,blueScore:0}),{finalsBestOf:3})
 assert.equal(bracket.champion.seed,1);assert.equal(bracket.rounds[3][0].games,2)
 const ties=runBracket(draft,()=>({redScore:0,blueScore:0}),{finalsBestOf:1})
 assert.equal(ties.champion.seed,1);assert.equal(ties.rounds[3][0].games,3)
 const official=[{stage:3,slot:0,game:0,red:draft[0].teams,blue:draft[1].teams,redScore:0,blueScore:10}]
 assert.equal(runBracket(draft,()=>({redScore:10,blueScore:0}),{finalsBestOf:1,official}).champion.seed,2)
 assert.throws(()=>runBracket(draft,()=>({redScore:1,blueScore:0}),{finalsBestOf:5}),/format/)
})
test('season capability detection refuses silent prior-season fallback; novel declarative rules adapt',async()=>{
 assert.equal(tournamentRules({name:'Unknown Future'},'2028-12-01'),null)
 assert.equal(tournamentRules({name:'Override'},'2026-12-11').version,OVERRIDE_TOURNAMENT.version)
 assert.equal(tournamentRules({name:'VEX V5 Robotics Competition 2026-2027: Override'},'2026-12-11').version,OVERRIDE_TOURNAMENT.version)
 assert.equal(tournamentRules({name:'VEX V5 Robotics Competition 2027-2028: Unknown'},'2027-12-11'),null)
 assert.equal(tournamentRules({name:'Override'},'2028-01-01'),null)
 const rules={...OVERRIDE_TOURNAMENT,version:'synthetic-future-v1',reviewed:true,win:4,tie:2,awp:0}
 const season={id:999,gameDefinition:{seasonId:999,tournament:rules}}
 assert.equal(tournamentRules(season,'2028-01-01').win,4)
 assert.equal((await simulateTournament(fixtureConfig({rules}))).rulesVersion,'synthetic-future-v1')
 assert.throws(()=>validateConfig(fixtureConfig({rules:{...rules,ranking:['invented']}})),/adapter/)
})
test('partner identification is automatic and never invents an unavailable match',()=>{
 const selected=identifyAlliance(matches,'1A',matches[8].key)
 assert.equal(selected.side,'red');assert.equal(selected.partners[0],'2B')
 assert.equal(identifyAlliance(matches,'1A','not-real'),null);assert.equal(identifyAlliance(matches,'999Z'),null)
})
test('missing robot capabilities stay unknown and have no quantitative compatibility score',()=>{
 const a=assessAlliance(context,[])
 assert.equal(a.profiles[0],null);assert.equal(a.coverage.robotsWithActions,0);assert.equal(a.suggestions.length,0);assert.equal('score' in a,false)
 const b=buildBriefing(context,[])
 assert.equal(b.autonomous[0].routine,'unknown');assert.ok(!b.opener.includes('strongest'))
})
test('autonomous starts, shared routes, timed resources and primary zones detect evidence-based conflicts',()=>{
 const profiles=context.alliance.map(t=>validateCapability(capability(t)))
 const a=assessAlliance(context,profiles,[{team:'1A',action:'score',confirmed:true,revision:'r1',evidenceAt:'2026-12-01T00:00:00Z'},{team:'2B',action:'score',confirmed:true,revision:'r1',evidenceAt:'2026-12-01T00:00:00Z'}])
 for(const k of ['start','autonomous-overlap','resource','field-zone'])assert.ok(a.conflicts.some(c=>c.type===k))
 const separated=profiles.map((p,i)=>i?{...p,auto:{...p.auto,start:'right',occupancy:[{zone:'south',from:6,to:10,resource:'resource-B'}]}}:p)
 assert.equal(assessAlliance(context,separated).conflicts.length,0)
})
test('locked roles restrict feasible combinations; unsupported robot actions are rejected',()=>{
 const profiles=context.alliance.map(t=>validateCapability(capability(t)))
 const a=assessAlliance(context,profiles,[{team:'1A',action:'score',locked:true,revision:'r1',evidenceAt:'2026-12-01T00:00:00Z'}])
 assert.ok(a.suggestions.every(s=>s.assignments.find(a=>a.team==='1A').action==='score'))
 assert.throws(()=>assessAlliance(context,profiles,[{team:'1A',action:'fly'}]),/not supported/)
 assert.throws(()=>assessAlliance(context,profiles,[{team:'9Z',action:'score'}]),/alliance robot/)
})
test('capability validation preserves provenance and rejects future, unsupported or unconfirmed evidence',()=>{
 assert.equal(validateCapability(capability('1A')).revision,'r1')
 assert.throws(()=>validateCapability(capability('1A',{at:'2099-01-01'})),/nonfuture/)
 assert.throws(()=>validateCapability(capability('1A',{source:'AI guess'})),/evidence source/)
 assert.throws(()=>validateCapability(capability('1A',{actions:[{id:'a',label:'Fly',confirmed:false}]})),/confirmed actions/)
 assert.throws(()=>validateCapability(capability('1A',{auto:{confirmed:false,start:'left',occupancy:[]}})),/Confirm autonomous/)
})
test('confirmed agreements remain distinct from proposed plans and private information is excluded from exports',()=>{
 const profiles=context.alliance.map(t=>validateCapability(capability(t)))
 const b=buildBriefing(context,profiles,{privateNotes:'PRIVATE_SENTINEL',assignments:[{team:'1A',action:'score',confirmed:true,revision:'r1',evidenceAt:'2026-12-01T00:00:00Z'},{team:'2B',action:'backup',confirmed:false}],signals:'Ready'})
 assert.equal(b.responsibilities[1].confirmed,false)
 const out=shareableBriefing(b,['responsibilities','signals'])
 assert.equal(out.responsibilities.length,1);assert.equal(JSON.stringify(out).includes('PRIVATE_SENTINEL'),false);assert.equal(JSON.stringify(out).includes('synthetic observation'),false)
 assert.throws(()=>shareableBriefing(b,['privateNotes']),/approved/);assert.throws(()=>shareableBriefing(b,[]),/Explicitly/)
})
test('post-match observations preserve factual provenance and never infer intent',()=>{
 const review=validateReview({observation:'Observed autonomous collision',source:'reviewed-replay',at:'2026-12-01'}, {id:'b1',matchKey:'m1'})
 assert.equal(review.source,'reviewed-replay');assert.equal(review.briefingId,'b1');assert.match(review.assessment,/intent is not inferred/)
})
test('cancellation and computation bounds terminate without partial final statistics',async()=>{
 await assert.rejects(simulateTournament(config,()=>{},()=>true),/cancelled/)
 assert.throws(()=>validateConfig(fixtureConfig({trials:50001})),/50,000/)
 assert.throws(()=>validateConfig(fixtureConfig({matches:[]})),/schedule/)
})

test('chronological evaluation rejects future leakage and computes proper scoring rules and interval coverage',async()=>{
 const {evaluateForecasts,validateCheckpoint}=await import('../shared/dominion/validation.js')
 const records=[{id:'a',recordedAt:'2026-12-01',resultAvailableAt:'2026-12-02',probability:.8,outcome:1,baselineProbability:.5,expectedSeed:2,actualSeed:3,interval:[1,4]},{id:'b',recordedAt:'2026-12-01',resultAvailableAt:'2026-12-02',probability:.2,outcome:0,baselineProbability:.5},{id:'future-leak',recordedAt:'2026-12-03',resultAvailableAt:'2026-12-02',probability:1,outcome:1}]
 const report=evaluateForecasts(records);assert.equal(report.n,2);assert.equal(report.rejected.length,1);assert.ok(Math.abs(report.brier-.04)<1e-10);assert.ok(Math.abs(report.logLoss+Math.log(.8))<1e-10);assert.equal(report.baselineBrier,.25);assert.equal(report.seedMAE,1);assert.equal(report.intervalCoverage,1)
 assert.equal(evaluateForecasts([]).brier,null)
 const snapshot={...fixtureConfig(),ready:true,stateHash:'synthetic-hash',syncedAt:'2026-12-01'}
 const checkpoint=validateCheckpoint(snapshot,'2026-12-02');snapshot.matches[0].redScore=999
 assert.notEqual(checkpoint.snapshot.matches[0].redScore,999)
 assert.throws(()=>validateCheckpoint({...snapshot,syncedAt:'2026-12-03'},'2026-12-02'),/after capture/)
})

test('hypothetical schedules are explicitly generated, reproducible, balanced and use only supplied priors',async()=>{
 const {hypotheticalConfig,SCHEDULE_MODEL_VERSION}=await import('../shared/dominion/planning.js')
 const options={rules:OVERRIDE_TOURNAMENT,teamPriors:teams.map((team,i)=>({team,mean:20+i,uncertainty:3,variation:5})),rounds:6,seed:42,team:'1A',target:4,trials:100}
 const a=hypotheticalConfig(options),b=hypotheticalConfig(options)
 assert.deepEqual(a,b);assert.equal(a.hypothetical,true);assert.equal(a.scheduleModelVersion,SCHEDULE_MODEL_VERSION)
 for(const t of teams)assert.equal(a.matches.filter(m=>[...m.red,...m.blue].includes(t)).length,6)
 assert.ok(a.matches.every(m=>m.scheduled===null&&m.source==='hypothetical schedule'&&new Set([...m.red,...m.blue]).size===4))
 assert.equal(new Set(a.matches.map(m=>m.key)).size,a.matches.length)
 assert.ok((await simulateTournament(a)).evidence.includes('user-entered'))
 assert.throws(()=>hypotheticalConfig({...options,teamPriors:options.teamPriors.slice(0,5)}),/groups of four/)
 assert.throws(()=>hypotheticalConfig({...options,teamPriors:options.teamPriors.map((p,i)=>i?p:{...p,mean:undefined})}),/explicit nonnegative/)
 assert.throws(()=>hypotheticalConfig({...options,rounds:21}),/1–20/)
})
test('conservative ranking-point bounds contain every enumerated outcome and make only supported proofs',async()=>{
 const {rankingPointBounds}=await import('../shared/dominion/planning.js')
 const c=fixtureConfig({matches:matches.slice(0,10)}),bound=rankingPointBounds(c)
 for(const redA of [0,1,2])for(const redB of [0,1,2])for(let mask=0;mask<16;mask++){
  const rows=new Map(c.base.map(s=>[s.team,{...s}]))
  for(let i=0;i<2;i++){const result=i?redB:redA;applyOutcome(rows,c.matches[8+i],{redScore:result===0?10:result===1?20:30,blueScore:20,autoWinner:'tie',awp:{red:Boolean(mask&(1<<(2*i))),blue:Boolean(mask&(1<<(2*i+1)))}},c.rules)}
  const seed=rankStandings(rows).find(t=>t.team==='1A').seed
  assert.ok(seed>=bound.bestSeedLowerBound&&seed<=bound.worstSeedUpperBound)
 }
 const dominant=fixtureConfig({base:config.base.map(s=>({...s,wp:s.team==='1A'?100:0})),target:1})
 assert.equal(rankingPointBounds(dominant).classification,'guaranteed under verified constraints')
 assert.equal(rankingPointBounds({...dominant,base:dominant.base.map(s=>({...s,wp:s.team==='1A'?0:100}))}).classification,'ruled out under verified constraints')
 const completed={...c,matches:c.matches.map(m=>({...m,completed:true})),officialOrder:[...teams]}
 assert.equal(rankingPointBounds(completed).bestSeedLowerBound,1)
})


test('next alliance match uses actual elimination chronology instead of numeric round codes',()=>{
 const fixtures=[{...matches[8],key:'quarter',round:3,scheduled:null},{...matches[8],key:'round16',round:6,scheduled:null},{...matches[8],key:'final',round:5,scheduled:null}]
 assert.equal(identifyAlliance(fixtures,'1A').match.key,'round16')
 assert.equal(identifyAlliance(fixtures.map(m=>({...m,completed:true})),'1A').match.key,'final')
 const a=validateCapability(capability('1A',{auto:{confirmed:true,start:'LEFT',occupancy:[{zone:'NORTH',from:0,to:5,resource:'LOADER'}]}}))
 const b=validateCapability(capability('2B',{auto:{confirmed:true,start:'left',occupancy:[{zone:'north',from:0,to:5,resource:'loader'}]}}))
 assert.ok(assessAlliance(context,[a,b]).conflicts.some(c=>c.type==='start'))
 assert.ok(assessAlliance(context,[a,b]).conflicts.some(c=>c.type==='resource'))
})

test('published eliminations preserve round chronology, series and scores without inventing seeds or champions',async()=>{
 const {importOfficialEliminations}=await import('../shared/dominion/official.js')
 const m={...matches[8],instance:2,round:5,completed:true,redScore:0,blueScore:0}
 const official=importOfficialEliminations([m,{...m,key:'r16',round:6,completed:false},{...m,key:'qf',round:3},{...m,key:'unknown',round:9}])
 assert.deepEqual(official.rounds.map(r=>r.round),[6,3,5,9]);assert.equal(official.rounds[0].matches[0].redScore,null)
 assert.equal(official.rounds[2].matches[0].instance,2);assert.equal(official.rounds[2].matches[0].result,'tie')
 assert.equal(official.seedsKnown,false);assert.ok(official.alliances.every(a=>a.seed===null));assert.equal(official.champion,undefined)
 assert.match(official.rounds[3].label,/unverified/)
 const invalid=importOfficialEliminations([m,m,{...m,key:'partial',red:['1A'],blue:[]}]);assert.equal(invalid.rounds[0].matches.length,2);assert.equal(invalid.warnings.length,2)
})
test('provider explicit unscored placeholders never become completed results, while scored zero ties remain official',async()=>{
 const {rowFromRobotEvents}=await import('../server/ingest/robotevents.js')
 const input={round:6,instance:2,matchnum:1,alliances:['red','blue'].map(color=>({color,score:0,teams:[]}))}
 const pending=rowFromRobotEvents({...input,scored:false});assert.equal(pending.scored,0);assert.equal(pending.red_score,null);assert.equal(pending.blue_score,null)
 assert.equal(rowFromRobotEvents({...input,scored:true}).red_score,0)
 assert.throws(()=>rowFromRobotEvents({...input,scored:false,alliances:[{color:'red',score:42},{color:'blue',score:20}]}),/conflicts/)
 assert.equal(rowFromRobotEvents({...input,alliances:[]}).scored,0)
 assert.equal(rowFromRobotEvents({...input,alliances:[{color:'red',score:42},{color:'blue'}]}).red_score,null)
})
const capturedPair=()=>{
 const a=fixtureConfig(),before={recordedAt:'2026-12-10T10:00:00Z',snapshot:{...a,sku:'SYNTHETIC',event:{seasonId:9001},division:'Default',stateHash:'before',ready:true,syncedAt:'2026-12-10T09:59:00Z'}}
 const after=structuredClone(before);after.recordedAt='2026-12-10T12:00:00Z';after.snapshot.syncedAt='2026-12-10T11:59:00Z';after.snapshot.stateHash='after'
 after.snapshot.matches=after.snapshot.matches.map(m=>m.completed?m:{...m,completed:true,redScore:25,blueScore:20})
 return [before,after]
}
test('chronological replay scores held-out outcomes with same-cohort baselines and ignores every future rating',async()=>{
 const {replayCheckpointPair}=await import('../shared/dominion/backtest.js'),[before,after]=capturedPair()
 const a=await replayCheckpointPair(before,after,{trials:100,seed:42,target:4})
 after.snapshot.profiles=Object.fromEntries(teams.map(t=>[t,{mean:99999,variation:0,uncertainty:0}]))
 const b=await replayCheckpointPair(before,after,{trials:100,seed:42,target:4});assert.deepEqual(a,b)
 assert.equal(a.matches.n,8);assert.equal(a.matches.baselineBrier,.25);assert.equal(a.targets.n,8);assert.ok(a.targets.seedMAE>=0);assert.equal(a.matches.n,a.cohort.uniqueMatches)
 assert.equal(a.matches.pairedModelBrier,a.matches.brier);assert.equal(before.snapshot.matches.filter(m=>m.completed).length,8)
})
test('chronological replay rejects reverse captures, missing provenance, future sync, mismatched scope and invalid budgets',async()=>{
 const {replayCheckpointPair}=await import('../shared/dominion/backtest.js'),[before,after]=capturedPair()
 await assert.rejects(replayCheckpointPair(after,before),/earlier/)
 await assert.rejects(replayCheckpointPair(before,{...after,snapshot:{...after.snapshot,sku:'OTHER'}}),/same event/)
 await assert.rejects(replayCheckpointPair(before,{...after,snapshot:{...after.snapshot,syncedAt:null}}),/synchronization/)
 await assert.rejects(replayCheckpointPair(before,{...after,snapshot:{...after.snapshot,syncedAt:'2026-12-10T12:00:01Z'}}),/synchronization/)
 await assert.rejects(replayCheckpointPair(before,after,{trials:50000}),/budgets/)
 await assert.rejects(replayCheckpointPair(before,{...after,snapshot:before.snapshot}),/No unchanged/)
})
test('chronological replay excludes changed participants and withholds incomplete final-seed metrics',async()=>{
 const {replayCheckpointPair}=await import('../shared/dominion/backtest.js'),[before,after]=capturedPair()
 after.snapshot.matches[8].red.reverse();after.snapshot.matches[9].completed=false
 const out=await replayCheckpointPair(before,after,{trials:100})
 assert.equal(out.matches.n,6);assert.equal(out.skipped.length,2);assert.equal(out.targets,null)
})
