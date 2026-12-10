import {spawn} from 'node:child_process'
import assert from 'node:assert/strict'
import {capability} from './dominion-fixtures.js'
const port=4692,base=`http://127.0.0.1:${port}`
const child=spawn(process.execPath,['scripts/dominion-fixture-server.js'],{env:{...process.env,PORT:String(port),HOST:'127.0.0.1'},stdio:['ignore','pipe','pipe']})
let logs='',count=0
const request=async(path,token='dominion-fixture-1A',data=null,method=data?'POST':'GET')=>{
 const r=await fetch(base+path,{method,headers:{'content-type':'application/json',...(token?{'x-ol-session':token}:{})},...(data?{body:JSON.stringify(data)}:{})})
 return {status:r.status,headers:r.headers,body:await r.json()}
}
const check=async(name,fn)=>{await fn();count++;console.log('PASS '+name)}
try{
 await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error(logs)),15000);child.stderr.on('data',d=>logs+=d);child.stdout.on('data',d=>{logs+=d;if(String(d).includes('listening')){clearTimeout(t);resolve()}});child.once('exit',()=>reject(Error(logs)))})
 let snap,briefing
 await check('public, chapter and disabled feature sessions cannot access forecasts or briefings',async()=>{
  for(const token of ['', 'dominion-chapter','dominion-fixture-8H'])for(const route of ['/api/events/SYNTHETIC/scenarios','/api/events/SYNTHETIC/alliance-context','/api/workspace/alliance-briefings','/api/workspace/dominion-scenarios']){const r=await request(route,token);assert.ok([401,403].includes(r.status),`${route} ${token} ${r.status}`)}
 })
 await check('official snapshot normalizes and reconciles real provider path, with private no-store',async()=>{
  const r=await request('/api/events/SYNTHETIC/scenarios');assert.equal(r.status,200,JSON.stringify(r.body));snap=r.body
  assert.equal(snap.ready,true,JSON.stringify(snap.blockers));assert.equal(snap.teams.length,8);assert.equal(snap.base.length,8);assert.match(r.headers.get('cache-control'),/no-store/)
 })
 await check('canonical official elimination imports preserve series and pending results without guessing draft seeds',async()=>{
  const r=await request('/api/events/ELIM-FIXTURE/scenarios');assert.equal(r.status,200);assert.equal(r.body.ready,true,JSON.stringify(r.body.blockers))
  const o=r.body.publishedEliminations;assert.deepEqual(o.rounds.map(r=>r.round),[6,3]);assert.equal(o.rounds[0].matches[0].completed,false);assert.equal(o.rounds[0].matches[0].redScore,null)
  const only=await request('/api/events/ELIM-ONLY/scenarios');assert.equal(only.body.ready,false);assert.equal(only.body.publishedEliminations.rounds.length,2);assert.equal(only.body.division,'Default')
  assert.equal(o.rounds[1].matches[0].instance,2);assert.equal(o.rounds[1].matches[0].redScore,43);assert.equal(o.seedsKnown,false);assert.ok(r.body.eliminationBlocker)
  const brief=await request(`/api/events/ELIM-FIXTURE/alliance-context?match=${encodeURIComponent(o.rounds[0].matches[0].key)}`);assert.equal(brief.status,200)
 })
 await check('preserved evaluation captures are immutable and isolated to the authorized workspace',async()=>{
  const r=await request('/api/workspace/dominion-checkpoints?event=REPLAY-FIXTURE');assert.equal(r.body.records.length,2)
  const id=r.body.records[0].id,own=await request(`/api/workspace/dominion-checkpoints?event=REPLAY-FIXTURE&checkpoint=${id}`)
  assert.ok(own.body.records[0].snapshot);assert.equal((await request(`/api/workspace/dominion-checkpoints?event=REPLAY-FIXTURE&checkpoint=${id}`,'dominion-fixture-3C')).body.records.length,0)
  assert.equal((await request(`/api/workspace/dominion-checkpoints/${id}`,undefined,{snapshot:{}},'PATCH')).status,409)
 })
 await check('modified workspace targets cannot pivot authorized sessions',async()=>{
  assert.equal((await request('/api/events/SYNTHETIC/scenarios?workspaceTeam=3C')).status,403)
  assert.equal((await request('/api/workspace/alliance-capabilities?team=3C')).status,403)
 })
 await check('future unsupported rules retain official schedule and standings without forecasts',async()=>{
  const r=await request('/api/events/FUTURE-FIXTURE/scenarios');assert.equal(r.status,200);assert.equal(r.body.ready,false);assert.equal(r.body.rules,null);assert.ok(r.body.matches.length);assert.ok(r.body.rankings.length)
 })
 await check('legacy archives use an exact verified season-registry name without inventing an identifier',async()=>{
  const r=await request('/api/workspace/alliance-capabilities?season=9001',undefined,{eventSku:'LEGACY-FIXTURE',capability:capability('1A')});assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.record.seasonId,'9001')
  assert.equal((await request('/api/workspace/alliance-capabilities?event=SYNTHETIC&season=9001')).body.records.length,0)
 })
 await check('hypothetical priors are validated, private and cannot be mistaken for official events',async()=>{
  const parameters={teamPriors:['1A','2B','3C','4D'].map(team=>({team,mean:20,uncertainty:3,variation:5})),rounds:6,seed:42,target:2,trials:1000,team:'1A'}
  const r=await request('/api/workspace/dominion-hypothetical?season=9001',undefined,{eventSku:'SYNTHETIC',name:'Synthetic hypothetical',parameters});assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.record.mode,'hypothetical');assert.equal(r.body.record.scheduleModelVersion,'hypothetical-balanced-rounds-1')
  assert.equal((await request('/api/workspace/dominion-hypothetical','dominion-fixture-3C')).body.records.length,0)
  parameters.teamPriors[0].mean=null
  assert.equal((await request('/api/workspace/dominion-hypothetical',undefined,{eventSku:'SYNTHETIC',parameters})).status,400)
 })
 await check('historical checkpoint capture is private, immutable, deduplicated and excludes future corrections',async()=>{
  const first=await request('/api/workspace/dominion-checkpoints',undefined,{eventSku:'SYNTHETIC'});assert.equal(first.status,200,JSON.stringify(first.body))
  const again=await request('/api/workspace/dominion-checkpoints',undefined,{eventSku:'SYNTHETIC'});assert.equal(again.body.record.id,first.body.record.id);assert.equal(again.body.reused,true)
  const listing=await request('/api/workspace/dominion-checkpoints?event=SYNTHETIC');assert.equal('snapshot' in listing.body.records[0],false)
  const detail=await request(`/api/workspace/dominion-checkpoints?event=SYNTHETIC&checkpoint=${first.body.record.id}`);assert.equal(detail.body.records[0].snapshot.stateHash,snap.stateHash)
  assert.equal((await request(`/api/workspace/dominion-checkpoints?checkpoint=${first.body.record.id}`,'dominion-fixture-3C')).body.records.length,0)
  assert.equal((await request(`/api/workspace/dominion-checkpoints/${first.body.record.id}`,undefined,{snapshot:{}},'PATCH')).status,409)
 })
 await check('private capability evidence is server-validated and team isolated',async()=>{
  for(const team of ['1A','2B']){const r=await request('/api/workspace/alliance-capabilities?season=9001',undefined,{eventSku:'SYNTHETIC',capability:capability(team)});assert.equal(r.status,200,JSON.stringify(r.body))}
  assert.equal((await request('/api/workspace/alliance-capabilities?season=9001','dominion-fixture-3C')).body.records.length,0)
  assert.equal((await request('/api/workspace/alliance-capabilities',undefined,{eventSku:'SYNTHETIC',capability:capability('1A',{at:'2099-01-01'})})).status,400)
 })
 const plan={privateNotes:'PRIVATE_DOMINION_SENTINEL',objective:'Confirmed coordination objective',assignments:[{team:'1A',action:'score',confirmed:true,revision:'r1',evidenceAt:'2026-12-01T00:00:00Z'},{team:'2B',action:'backup',confirmed:false}],signals:'Ready'}
 await check('briefing generated server-side for authorized team and saved as immutable private revision',async()=>{
  const key=snap.matches.find(m=>!m.completed&&m.red.includes('1A')).key
  const r=await request('/api/workspace/alliance-briefings?season=9001',undefined,{eventSku:'SYNTHETIC',matchKey:key,plan});assert.equal(r.status,200,JSON.stringify(r.body));briefing=r.body.record
  assert.equal(briefing.briefing.teams.join(','),'1A,2B');assert.ok(briefing.briefing.conflicts.some(c=>c.type==='start'))
  assert.equal((await request(`/api/workspace/alliance-briefings/${briefing.id}`,undefined,{privateNotes:'overwrite'},'PATCH')).status,409)
  assert.equal((await request('/api/workspace/alliance-briefings?season=9002')).body.records.length,0)
 })
 await check('guessed record IDs, cross-team exports and chapter exports are denied',async()=>{
  for(const token of ['dominion-fixture-3C','dominion-chapter','']){
   const r=await request(`/api/workspace/alliance-briefings/${briefing.id}/export`,token,{fields:['objective']});assert.ok([401,403,404].includes(r.status))
  }
 })
 await check('sharing is field-selected and excludes private notes, estimates and evidence references',async()=>{
  assert.equal((await request(`/api/workspace/alliance-briefings/${briefing.id}/export`,undefined,{fields:['privateNotes']})).status,400)
  const r=await request(`/api/workspace/alliance-briefings/${briefing.id}/export`,undefined,{fields:['objective','responsibilities']});assert.equal(r.status,200);assert.equal(r.body.coordination.responsibilities.length,1);assert.equal(JSON.stringify(r.body).includes('PRIVATE_DOMINION_SENTINEL'),false);assert.equal(JSON.stringify(r.body).includes('synthetic observation'),false)
 })
 await check('server rejects impossible robot actions and invalid revision context',async()=>{
  assert.equal((await request('/api/workspace/alliance-briefings?season=9001',undefined,{eventSku:'SYNTHETIC',matchKey:briefing.matchKey,plan:{assignments:[{team:'1A',action:'fly'}]}})).status,400)
  assert.equal((await request('/api/workspace/alliance-briefings?season=9002',undefined,{eventSku:'SYNTHETIC',matchKey:briefing.matchKey,plan})).status,400)
 })
 await check('saved scenarios validate remaining matches; private configs do not enter public statistics',async()=>{
  const options={seed:42,trials:1000,target:4,overrides:[{key:briefing.matchKey,outcome:'red'}]}
  const r=await request('/api/workspace/dominion-scenarios?season=9001',undefined,{eventSku:'SYNTHETIC',name:'Private scenario',options});assert.equal(r.status,200,JSON.stringify(r.body))
  assert.equal((await request('/api/workspace/dominion-scenarios','dominion-fixture-3C')).body.records.length,0)
  options.overrides[0].key=snap.matches[0].key
  assert.equal((await request('/api/workspace/dominion-scenarios',undefined,{eventSku:'SYNTHETIC',options})).status,400)
  for(const path of ['/api/events','/api/events/SYNTHETIC/summary','/api/events/SYNTHETIC/matches'])assert.equal(JSON.stringify((await request(path,'')).body).includes('PRIVATE_DOMINION_SENTINEL'),false)
 })
 await check('bundle permissions prevent unauthorized access to new private collections',async()=>{
  const r=await request('/api/workspace/all','dominion-fixture-8H');assert.equal(r.status,200);assert.equal('alliance-capabilities' in r.body.collections,false);assert.equal('dominion-scenarios' in r.body.collections,false)
 })
 await check('post-match reviews require official completion and preserve observation provenance',async()=>{
  assert.equal((await request('/api/workspace/alliance-reviews',undefined,{eventSku:'SYNTHETIC',briefingId:briefing.id,review:{observation:'Observed',source:'direct-scouting',at:new Date().toISOString()}})).status,400)
  const key=snap.matches[0].key,r=await request('/api/workspace/alliance-briefings',undefined,{eventSku:'SYNTHETIC',matchKey:key,plan})
  assert.equal(r.status,200);const post=await request('/api/workspace/alliance-reviews',undefined,{eventSku:'SYNTHETIC',briefingId:r.body.record.id,review:{observation:'Observed autonomous contact',source:'direct-scouting',at:new Date().toISOString()}})
  assert.equal(post.status,200);assert.equal(post.body.record.review.source,'direct-scouting')
 })
 await check('deleting a briefing revokes its export access and cross-team deletion cannot mutate it',async()=>{
  assert.equal((await request(`/api/workspace/alliance-briefings/${briefing.id}`,'dominion-fixture-3C',null,'DELETE')).status,404)
  assert.equal((await request(`/api/workspace/alliance-briefings/${briefing.id}`,undefined,null,'DELETE')).status,200)
  assert.equal((await request(`/api/workspace/alliance-briefings/${briefing.id}/export`,undefined,{fields:['objective']})).status,404)
 })
 console.log(`${count} Dominion HTTP security/integration checks passed`)
}finally{child.kill()}
