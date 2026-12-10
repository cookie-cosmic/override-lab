import { getSeason, listSeasons } from './season-registry.js'
import { all, get, getEvent, getMatches } from './db.js'
import { create, remove, restore } from './workspace.js'
import { hasFeature, audit } from './access.js'
import { readBody, sendJson } from './util.js'
const body = async req => { const raw = await readBody(req); try { return raw ? JSON.parse(raw) : {} } catch { throw Object.assign(new Error('Invalid JSON body'), {status:400}) } }
import { validateCapability, identifyAlliance, buildBriefing, shareableBriefing, validateReview } from '../shared/dominion/alliance.js'
import { hypotheticalConfig } from '../shared/dominion/planning.js'
import { validateCheckpoint } from '../shared/dominion/validation.js'
import { validateConfig } from '../shared/dominion/engine.js'
import { tournamentSnapshot, normalizeTournamentMatch } from './dominion.js'
export const DOMINION_PERMISSIONS = { 'dominion-scenarios':'simulation', 'dominion-hypothetical':'simulation', 'dominion-checkpoints':'simulation', 'dominion-drafts':'allianceStrategy', 'alliance-briefings':'matchIntelligence', 'alliance-capabilities':'matchIntelligence', 'alliance-reviews':'matchIntelligence' }
const checked = fn => { try { return fn() } catch (e) { throw Object.assign(e, {status:400}) } }
const parse = row => row ? {...JSON.parse(row.data),id:row.id,eventSku:row.event_sku,createdAt:row.created_at,updatedAt:row.updated_at} : null
const owned = (team,id,collection) => parse(get('SELECT * FROM ws_records WHERE id=? AND team_number=? AND collection=? AND deleted_at IS NULL',id,team,collection))
const records = (team,collection,event,season) => all(`SELECT * FROM ws_records WHERE team_number=? AND collection=? AND deleted_at IS NULL${event?' AND event_sku=?':''} ORDER BY created_at`,team,collection,...(event?[event]:[])).map(parse).filter(r=>!season || r.seasonId===season)
export async function handleDominionWorkspace(req,res,seg,q,method,access,team) {
  const collection=seg[0], permission=DOMINION_PERMISSIONS[collection]
  if(!permission)return false
  res.setHeader('cache-control','private, no-store')
  if(!hasFeature(access,permission)){sendJson(res,403,{error:'This workspace feature is not enabled',code:'feature_locked',feature:permission});return true}
  const event=q.get('event'),season=q.get('season')
  if(seg.length===1 && method==='GET'){
    const checkpointId=collection==='dominion-checkpoints' && q.get('checkpoint')
    let out=checkpointId ? [owned(team,checkpointId,collection)].filter(r=>r && (!event || r.eventSku===event) && (!season || r.seasonId===season)) : records(team,collection,event,season)
    if(collection==='dominion-checkpoints' && !checkpointId) out=out.map(({id,eventSku,createdAt,recordedAt,seasonId,stateHash})=>({id,eventSku,createdAt,recordedAt,seasonId,stateHash}))
    sendJson(res,200,{records:out});return true
  }
  if(seg[1] && seg[2]==='restore' && method==='POST'){sendJson(res,200,restore(team,collection,seg[1]));return true}
  if(seg[1] && method==='DELETE'){sendJson(res,200,remove(team,collection,seg[1]));return true}
  if(seg[1] && ['PATCH','PUT'].includes(method)){sendJson(res,409,{error:'Dominion records preserve provenance; save a new revision'});return true}
  if(seg[1] && seg[2]==='export' && method==='POST' && collection==='alliance-briefings'){
    const record=owned(team,seg[1],collection);if(!record){sendJson(res,404,{error:'Briefing not found'});return true}
    const b=await body(req), shared=checked(()=>shareableBriefing(record.briefing,b.fields))
    audit({actorKind:access.kind,team,action:'alliance.coordination.exported',detail:{id:record.id,fields:b.fields}})
    sendJson(res,200,{coordination:shared,notice:'Explicitly approved coordination fields only. This export creates no public link.'});return true
  }
  if(seg.length!==1 || method!=='POST'){sendJson(res,404,{error:'Unknown Dominion operation'});return true}
  const b=await body(req)
  if(JSON.stringify(b).length>200000)throw Object.assign(new Error('Dominion record exceeds size limit'),{status:400})
  const sku=String(b.eventSku || event || ''),ev=getEvent(sku)
  let raw={};try{raw=JSON.parse(ev?.raw||'{}')}catch{}
  const canonicalSeason=getSeason(raw.seasonId) || listSeasons().find(s=>s.name===ev?.season)
  const seasonId=canonicalSeason ? String(canonicalSeason.id) : null
  if(!ev || !seasonId || (season && season!==seasonId))throw Object.assign(new Error('Select an imported event with a matching canonical season identity'),{status:400})
  const prior=b.previousId ? owned(team,b.previousId,collection) : null
  if(b.previousId && (!prior || prior.eventSku!==sku || prior.seasonId!==seasonId))throw Object.assign(new Error('Previous revision not found in this workspace and event'),{status:404})
  let data={seasonId,eventSku:sku,previousId:prior?.id || null}
  if(collection==='dominion-hypothetical'){
    const snapshot=tournamentSnapshot(sku,team,b.division),p=b.parameters||{}
    if(!snapshot.rules)throw Object.assign(new Error('No reviewed rules are available for this hypothetical format'),{status:400})
    const config=checked(()=>hypotheticalConfig({...p,rules:snapshot.rules}))
    data={...data,name:String(b.name||'Hypothetical tournament').trim().slice(0,80),mode:'hypothetical',rulesVersion:snapshot.rules.version,scheduleModelVersion:config.scheduleModelVersion,parameters:{teamPriors:p.teamPriors,team:config.team,rounds:p.rounds,seed:config.seed,trials:config.trials,target:config.target}}
  } else if(collection==='dominion-checkpoints'){
    const snapshot=tournamentSnapshot(sku,team,b.division),capturedAt=new Date().toISOString()
    const existing=records(team,collection,sku,seasonId)
    const identical=existing.find(r=>r.stateHash===snapshot.stateHash)
    if(identical){sendJson(res,200,{record:identical,reused:true});return true}
    if(existing.length>=20 || JSON.stringify(snapshot).length>512000)throw Object.assign(new Error('Checkpoint storage budget reached (20 per event; 512 KB each). Remove an unneeded checkpoint or use a smaller division.'),{status:409})
    data={...data,...checked(()=>validateCheckpoint(snapshot,capturedAt)),stateHash:snapshot.stateHash}
  } else if(collection==='alliance-capabilities'){
    if(!getMatches(sku).some(m=>[...normalizeTournamentMatch(m).red,...normalizeTournamentMatch(m).blue].includes(b.capability?.team)))throw Object.assign(new Error('Capability team is not in this event schedule'),{status:400})
    data.capability=checked(()=>validateCapability(b.capability))
  } else if(collection==='alliance-briefings'){
    const matches=getMatches(sku).map(normalizeTournamentMatch),context=identifyAlliance(matches,team,b.matchKey)
    if(!context || !b.matchKey)throw Object.assign(new Error('Select a scheduled match for your authorized team'),{status:400})
    const capabilities=records(team,'alliance-capabilities',sku,seasonId).map(r=>r.capability)
    data.matchKey=context.match.key;data.plan=b.plan || {};data.briefing=checked(()=>buildBriefing({...context,sku},capabilities,data.plan))
    data.officialResult=context.match.completed ? {red:context.match.redScore,blue:context.match.blueScore,source:'official event archive'} : null
  } else if(collection==='alliance-reviews'){
    const briefing=owned(team,b.briefingId,'alliance-briefings')
    if(!briefing || briefing.eventSku!==sku)throw Object.assign(new Error('Briefing not found'),{status:404})
    const match=getMatches(sku).find(m=>m.match_key===briefing.matchKey)
    if(!match || match.red_score==null || match.blue_score==null)throw Object.assign(new Error('Post-match review requires a published completed match'),{status:400})
    data.review=checked(()=>validateReview(b.review,{id:briefing.id,matchKey:briefing.matchKey}));data.officialResult={red:match.red_score,blue:match.blue_score};data.plan=briefing.briefing.responsibilities
  } else if(collection==='dominion-scenarios'){
    const checkpoint=b.checkpointId ? owned(team,b.checkpointId,'dominion-checkpoints') : null
    if(b.checkpointId && (!checkpoint || checkpoint.eventSku!==sku || checkpoint.seasonId!==seasonId))throw Object.assign(new Error('Historical checkpoint not found'),{status:404})
    const snapshot=checkpoint?.snapshot || tournamentSnapshot(sku,team,b.division)
    if(!snapshot.ready)throw Object.assign(new Error(snapshot.blockers.join(' ')),{status:409})
    const options=b.options || {}
    const config={...snapshot,...options,teams:snapshot.teams,matches:snapshot.matches,rules:snapshot.rules,base:snapshot.base,profiles:snapshot.profiles,team,elimination:false}
    checked(()=>validateConfig(config))
    data={...data,checkpointId:checkpoint?.id || null,name:String(b.name||'Tournament scenario').trim().slice(0,80),stateHash:snapshot.stateHash,division:snapshot.division,options:{seed:options.seed,trials:options.trials,target:options.target,overrides:options.overrides || [],adjustments:options.adjustments || {}},modelVersion:'dominion-opr-latent-1',rulesVersion:snapshot.rules.version}
  } else if(collection==='dominion-drafts'){
    const snapshot=tournamentSnapshot(sku,team,b.division)
    const candidates=b.candidates
    if(!Array.isArray(candidates) || candidates.length>256 || new Set(candidates.map(c=>c.team)).size!==candidates.length || candidates.some(c=>!snapshot.teams.includes(c.team) || typeof c.available!=='boolean' || typeof c.note!=='string' || c.note.length>1000))throw Object.assign(new Error('Use distinct event teams, availability flags and bounded notes'),{status:400})
    data={...data,mode:b.mode==='actual'?'actual':'hypothetical',candidates}
  }
  const record=create(team,collection,data)
  audit({actorKind:access.kind,team,action:'dominion.private.record.created',detail:{id:record.id,collection}})
  sendJson(res,200,{record});return true
}
