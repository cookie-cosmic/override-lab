import React,{useEffect,useMemo,useState} from 'react'
import {useApi,fmt,pct,api,getSession} from '../api.js'
import {useAccess} from '../access/AccessContext.jsx'
import {useWorkspace} from '../access/workspace.js'
import {Badge,Btn,Card,Empty,Field,Note} from '../components/ui.jsx'
import {identifyAlliance,assessAlliance,buildBriefing,validateCapability,SHARE_FIELDS} from '../../shared/dominion/alliance.js'
import {saveOffline,readOffline} from '../dominion/offline.js'
import {strategyLink} from '../strategy/links.js'
import {navigate} from '../router.js'
import './dominion.css'
const blankPlan=()=>({objective:'',signals:'',endgame:'',privateNotes:'',assignments:[]})
const driverText=b=>[
  `${b.eventSku} · Match ${b.matchNumber} · ${b.alliance} · ${b.teams.join(' + ')}`,
  `Objective: ${b.objective}`,
  ...b.autonomous.map(a=>`${a.team} autonomous: ${a.routine}; start ${a.start} (${a.status})`),
  ...b.responsibilities.map(a=>`${a.team}: ${a.action}; zone ${a.zone} (${a.confirmed?'agreed':'proposed'})`),
  `Endgame: ${b.endgame||'unconfirmed'}`,`Signals: ${b.signals||'unconfirmed'}`,
  ...b.conflicts.slice(0,2).map(c=>`CONFLICT: ${c.message}`),...b.contingencies.slice(0,2),
  ...b.questions.slice(0,2).map(q=>`Question: ${q.question}`),
  ...(b.questions.length>2||b.conflicts.length>2?['Review the expanded coordination workspace for remaining questions and evidence.']:[])
].join('\n')
export default function AllianceBriefing({sku,team,matchKey}) {
  return <BriefingWorkspace key={`${getSession()}:${team}:${sku}`} sku={sku} team={team} initialMatch={matchKey}/>
}
function BriefingWorkspace({sku,team,initialMatch}) {
  const {can}=useAccess()
  const info=useApi(sku?`/api/events/${encodeURIComponent(sku)}/alliance-context?team=${encodeURIComponent(team||'')}`:null)
  const snapshot=info.data,season=snapshot?.event.seasonId
  const scouting=useApi(can('scouting')?`/api/scouting?sku=${encodeURIComponent(sku)}`:null)
  const strategyEvidence=useApi(can('simulation')?`/api/workspace/strategy-observations${season?`?season=${season}`:''}`:null)
  const replayEvidence=useApi(can('streamAnalysis')?`/api/workspace/replays?event=${encodeURIComponent(sku)}${season?`&season=${season}`:''}`:null)
  const capabilities=useWorkspace('alliance-capabilities',sku,season),saved=useWorkspace('alliance-briefings',sku,season),reviews=useWorkspace('alliance-reviews',sku,season)
  const [compact,setCompact]=useState(()=>typeof window!=='undefined'&&window.matchMedia('(max-width:650px)').matches)
  useEffect(()=>{const media=window.matchMedia('(max-width:650px)'),change=()=>setCompact(media.matches);media.addEventListener('change',change);return()=>media.removeEventListener('change',change)},[])
  const [selected,setSelected]=useState(initialMatch||''),[plan,setPlan]=useState(blankPlan),[previousId,setPreviousId]=useState(null),[savedId,setSavedId]=useState(null)
  const [error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[offline,setOffline]=useState(null)
  const [approved,setApproved]=useState([]),[review,setReview]=useState('')
  const [scout,setScout]=useState({team:team||'',revision:'current',actions:'',source:'user-confirmed',reference:'',autoConfirmed:false,routine:'',start:'',occupancy:'',limitations:'',confirmed:false,backup:''})
  const matches=snapshot?.allMatches||[]
  const context=useMemo(()=>identifyAlliance(matches,team,selected||null),[matches,team,selected])
  const activeKey=context?.match.key||''
  useEffect(()=>{setPlan(blankPlan());setSavedId(null);setPreviousId(null);setApproved([]);setReview('');setError('');setMessage('')},[activeKey])
  useEffect(()=>{if(initialMatch)setSelected(initialMatch)},[initialMatch])
  useEffect(()=>{const id=setInterval(()=>info.reload(),60000);return()=>clearInterval(id)},[info.reload])
  useEffect(()=>{if(info.error)readOffline(`${team}:${sku}:briefing`).then(setOffline)},[info.error,team,sku])
  const profiles=capabilities.records.map(r=>r.capability)
  let assessment=null,briefing=null,validationError=''
  if(context)try{assessment=assessAlliance(context,profiles,plan.assignments);briefing=buildBriefing({...context,sku},profiles,plan)}catch(e){validationError=e.message}
  const updateAssignment=(number,patch)=>{
    const p=profiles.filter(p=>p.team===number).sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))[0]
    patch={...patch,revision:p?.revision,evidenceAt:p?.at}
    setSavedId(null)
    setPlan(p=>({...p,assignments:[...p.assignments.filter(a=>a.team!==number),{team:number,...p.assignments.find(a=>a.team===number),...patch}]}))
  }
  const changePlan=patch=>{setSavedId(null);setPlan(p=>({...p,...patch}))}
  const act=async fn=>{setError('');setBusy(true);try{await fn()}catch(e){setError(e.message)}finally{setBusy(false)}}
  const driver=briefing||offline?.value.briefing
  if(!sku||!team)return <Empty>Select a tournament and authorized team to prepare an alliance briefing.</Empty>
  return <div className="dominion">
    <Card title="Alliance Negotiation Assistant" subtitle="Evidence-based pre-match coordination · private workspace" right={<Badge>Project Dominion</Badge>}>
      <Note>Use this briefing for permitted preparation before the match. Confirm responsibilities with your partner. No capability, routine or agreement is inferred from a final alliance score.</Note>
      {info.loading&&!snapshot&&<p role="status">Reading alliance schedule…</p>}
      {info.error&&<Note tone="warn">{info.error} <Btn onClick={info.reload}>Retry official schedule</Btn></Note>}
      {offline&&!snapshot&&<Note tone="warn">Offline briefing saved {new Date(offline.savedAt).toLocaleString()}. Last-known information only; authorization changes cannot be verified offline. Offline access requires this already-open app session.</Note>}
      {snapshot?.stale&&<Note tone="warn">Official schedule is stale or synchronization time is unknown. Confirm queueing time at the event.</Note>}
      {snapshot&&<Field label="Alliance briefing match"><select value={activeKey} onChange={e=>setSelected(e.target.value)}><option value="">Choose your match</option>{matches.filter(m=>[...m.red,...m.blue].includes(team)).map(m=><option value={m.key} key={m.key}>{m.round===2?'Q':'Elimination '}{m.matchnum} · {m.completed?'completed':'scheduled'} · {m.red.join('+')} vs {m.blue.join('+')}</option>)}</select></Field>}
      {snapshot&&!context&&<Empty>{selected?'The selected match does not include your authorized team. Choose one of your published matches.':'No match for your team has been published. No partner has been guessed.'}</Empty>}
      {context&&<>
        <Btn size="sm" variant="ghost" onClick={()=>setCompact(c=>!c)}>{compact?'Engineering view':'Driver view'}</Btn>
        <p>{context.side} alliance: <strong>{context.alliance.join(' + ')}</strong> · opponents: {context.opponents.join(' + ')}</p>
        <p className="tiny dim">Published schedule: {context.match.scheduled?new Date(context.match.scheduled).toLocaleString():'not available'} · official synchronization {snapshot.syncedAt||'unknown'}</p>
        <div className="row wrap"><Btn size="sm" onClick={()=>navigate(strategyLink({sku,match:context.match,side:context.side}))}>Evaluate in Strategy Lab</Btn><Btn size="sm" variant="ghost" onClick={()=>navigate(`match-day?event=${encodeURIComponent(sku)}&view=scenarios`)}>Tournament outlook</Btn></div>
      </>}
      {error&&<Note tone="bad">{error}</Note>}{message&&<p role="status">{message}</p>}{validationError&&<Note tone="warn">{validationError}. Reset or choose responsibilities from current confirmed evidence. <Btn size="sm" onClick={()=>setPlan(blankPlan())}>Reset plan</Btn></Note>}
      {[capabilities,saved,reviews].map((s,i)=>s.error?<Note key={i} tone="warn">Private workspace: {s.error}</Note>:null)}
    </Card>
    {context&&!compact&&<>
      <Card title="Partner intelligence" subtitle="Public records and private capability evidence remain distinct">
        <div className="brief-grid">{context.alliance.map(number=>{
          const p=assessment?.profiles.find(p=>p?.team===number),r=snapshot.roster.find(t=>t.number===number),model=snapshot.profiles[number]
          return <div key={number}><h3>{number} · {r?.name||'team name unknown'}</h3><p className="small dim">Public statistical estimate: {model?`${model.observations} event matches; regularized score contribution ${fmt(model.mean)}. ${model.confidence} confidence.`:'No event estimate.'} These values do not identify individual robot actions.</p>
          <p className="small">Official skills: {snapshot.skills.filter(s=>s.team===number).map(s=>`${s.type===0?'driver':s.type===1?'autonomous':'combined'} ${s.score}`).join(' · ')||'not available'}</p>
          <p className="small">Capabilities: {p?.actions.map(a=>a.label).join(', ')||'unknown'}</p>{p&&<p className="tiny dim">{p.source} · revision {p.revision} · {p.at} · {p.reference||'no evidence reference'}<br/>Limitations: {p.limitations||'not reported'}</p>}
          <Btn size="sm" variant="ghost" onClick={()=>navigate(`public/${number}`)}>Open Team Lab · {number}</Btn></div>
        })}</div>
        <details><summary>Existing private Scout Board, Strategy Lab and reviewed replay evidence</summary>
          <p className="tiny dim">These records are private workspace evidence. They are not copied into driver or coordination exports, and do not automatically certify actions or autonomous routes.</p>
          {(scouting.data?.records||[]).filter(r=>context.alliance.includes(r.team)).map(r=><div key={r.team}><strong>{r.team} · Scout Board</strong><pre>{JSON.stringify(r.data,null,2)}</pre></div>)}
          {(strategyEvidence.data?.records||[]).filter(r=>context.alliance.includes(r.team)).map(r=><p className="small" key={r.id}>{r.team}: {r.metric} = {r.value} · revision {r.revision} · {r.at} · {r.source||'workspace observation'}</p>)}
          {(replayEvidence.data?.records||[]).filter(r=>r.replay?.source.reviewed&&r.replay?.robots.some(robot=>context.alliance.includes(robot.team))).map(r=><p key={r.id}>Reviewed replay: {r.title} · {r.replay.matchKey||'match unspecified'}</p>)}
          {can('streamAnalysis')&&<Btn size="sm" onClick={()=>navigate(`simulation?tab=replay&event=${encodeURIComponent(sku)}&match=${encodeURIComponent(activeKey)}`)}>Open supporting Match Replay</Btn>}
          {[scouting,strategyEvidence,replayEvidence].map((data,i)=>data.error?<Note key={i} tone="warn">Evidence source unavailable: {data.error}</Note>:null)}
        </details>
        <details><summary>Record current robot capabilities and autonomous evidence</summary>
          <div className="form-grid"><Field label="Observed alliance robot"><select value={scout.team} onChange={e=>setScout(s=>({...s,team:e.target.value}))}>{context.alliance.map(t=><option key={t}>{t}</option>)}</select></Field><Field label="Robot revision"><input value={scout.revision} maxLength="80" onChange={e=>setScout(s=>({...s,revision:e.target.value}))}/></Field>
          <Field label="Evidence source"><select value={scout.source} onChange={e=>setScout(s=>({...s,source:e.target.value}))}><option value="user-confirmed">User-confirmed capability</option><option value="direct-scouting">Direct scouting observation</option><option value="reviewed-replay">Reviewed replay observation</option></select></Field><Field label="Evidence reference"><input value={scout.reference} maxLength="300" placeholder="Scouting observation or reviewed replay reference" onChange={e=>setScout(s=>({...s,reference:e.target.value}))}/></Field></div>
          <Field label="Confirmed permitted actions (one per line; optional zone after |)"><textarea value={scout.actions} onChange={e=>setScout(s=>({...s,actions:e.target.value}))} placeholder="Confirmed scoring action | agreed field zone"/></Field>
          <Field label="Confirmed backup action (exact label from above)"><input value={scout.backup} onChange={e=>setScout(s=>({...s,backup:e.target.value}))}/></Field>
          <label className="inline-check"><input type="checkbox" checked={scout.autoConfirmed} onChange={e=>setScout(s=>({...s,autoConfirmed:e.target.checked}))}/>Autonomous routine has been observed or confirmed by the team</label>
          {scout.autoConfirmed&&<><div className="form-grid"><Field label="Confirmed autonomous routine"><input value={scout.routine} maxLength="80" onChange={e=>setScout(s=>({...s,routine:e.target.value}))}/></Field><Field label="Autonomous starting position"><input value={scout.start} maxLength="80" onChange={e=>setScout(s=>({...s,start:e.target.value}))}/></Field></div><Field label="Timed occupancy (zone | from seconds | to seconds | shared resource; one per line)"><textarea value={scout.occupancy} onChange={e=>setScout(s=>({...s,occupancy:e.target.value}))}/></Field></>}
          <Field label="Known limitations"><textarea value={scout.limitations} maxLength="500" onChange={e=>setScout(s=>({...s,limitations:e.target.value}))}/></Field>
          <label className="inline-check"><input type="checkbox" checked={scout.confirmed} onChange={e=>setScout(s=>({...s,confirmed:e.target.checked}))}/>I have confirmed these actions are feasible for this robot and permitted under the selected event rules.</label>
          <Btn disabled={busy||!scout.confirmed||!scout.revision.trim()} onClick={()=>act(async()=>{
            const actions=scout.actions.split('\n').filter(l=>l.trim()).map((line,i)=>{const [label,zone]=line.split('|').map(s=>s.trim());return{id:`action-${i}`,label,zone:zone||'',confirmed:true,backup:label===scout.backup.trim()}})
            const occupancy=scout.autoConfirmed?scout.occupancy.split('\n').filter(l=>l.trim()).map(line=>{const [zone,from,to,resource]=line.split('|').map(s=>s.trim());return{zone,from:Number(from),to:Number(to),resource:resource||''}}):[]
            const capability=validateCapability({team:scout.team,revision:scout.revision,actions,source:scout.source,reference:scout.reference,at:new Date().toISOString(),limitations:scout.limitations,auto:{confirmed:scout.autoConfirmed,routine:scout.autoConfirmed?scout.routine:'',start:scout.autoConfirmed?scout.start:'',occupancy}})
            await capabilities.add({capability});setPlan(p=>({...p,assignments:p.assignments.filter(a=>a.team!==scout.team)}));setMessage('Capability evidence saved privately with robot revision and provenance.');setSavedId(null);setScout(s=>({...s,confirmed:false}))
          })}>Save capability evidence</Btn>
        </details>
      </Card>
      {assessment&&<Card title="Alliance compatibility and conflict review" subtitle={`${assessment.coverage.robotsWithActions}/2 robots with confirmed actions · ${assessment.coverage.robotsWithTimedAuto}/2 with timed autonomous evidence`}>
        {assessment.factors.map(f=><p key={f.label}><strong>{f.label}:</strong> {f.status}</p>)}
        {assessment.conflicts.map((c,i)=><Note key={i} tone="warn"><strong>{c.severity} · {c.type}:</strong> {c.message}</Note>)}
        {!assessment.conflicts.length&&<p className="small dim">No conflict detected in recorded evidence. Missing routes, resources and capabilities remain unknown.</p>}
        <details><summary>Feasible responsibility combinations</summary>{!assessment.suggestions.length?<p>Confirm actions for both robots before evaluating responsibility combinations.</p>:assessment.suggestions.map((s,i)=><div key={i}><p>{s.assignments.map(a=>`${a.team}: ${assessment.profiles.find(p=>p?.team===a.team).actions.find(x=>x.id===a.action).label}`).join(' · ')}. {s.explanation}</p><Btn size="sm" onClick={()=>changePlan({assignments:s.assignments.map(a=>({...a,confirmed:false,locked:plan.assignments.find(p=>p.team===a.team)?.locked||false}))})}>Use proposed responsibilities</Btn></div>)}</details>
      </Card>}
      <Card title="Coordination discussion workspace" subtitle="Recommendations become agreements only after explicit confirmation">
        <Field label="Agreed match objective"><input value={plan.objective} maxLength="200" onChange={e=>changePlan({objective:e.target.value})}/></Field>
        {context.alliance.map(number=>{const p=assessment?.profiles.find(p=>p?.team===number),a=plan.assignments.find(a=>a.team===number);return <div key={number} className="dominion-match">
          <Field label={`${number} primary responsibility`}><select value={a?.action||''} onChange={e=>{if(!e.target.value){changePlan({assignments:plan.assignments.filter(a=>a.team!==number)});return}updateAssignment(number,{action:e.target.value,confirmed:false})}} disabled={a?.locked}><option value="">No action confirmed</option>{p?.actions.map(action=><option value={action.id} key={action.id}>{action.label}{action.zone?` · ${action.zone}`:''}</option>)}</select></Field>
          {a&&<><label><input type="checkbox" checked={a.confirmed||false} onChange={e=>updateAssignment(number,{confirmed:e.target.checked})}/> Responsibility agreed with {number}</label><label><input type="checkbox" checked={a.locked||false} onChange={e=>updateAssignment(number,{locked:e.target.checked})}/> Lock role for comparison</label></>}
        </div>})}
        <div className="form-grid"><Field label="Endgame agreement"><input value={plan.endgame} maxLength="200" onChange={e=>changePlan({endgame:e.target.value})}/></Field><Field label="Communication signals"><input value={plan.signals} maxLength="200" onChange={e=>changePlan({signals:e.target.value})}/></Field></div>
        <details><summary>Private strategy notes · excluded from coordination exports</summary><textarea aria-label="Private alliance notes" value={plan.privateNotes} maxLength="2000" onChange={e=>changePlan({privateNotes:e.target.value})}/></details>
        {assessment?.questions.map((q,i)=><p className="small" key={i}><strong>{q.team}:</strong> {q.question}</p>)}
        <p className="small dim">Confirming a plan does not change match probability automatically. Open Strategy Lab to test changed capability assumptions, then rerun tournament scenarios explicitly.</p>
      </Card>
    </>}
    {driver&&<Card title="Alliance Briefing Card" subtitle="Driver view · review before queueing">
      <div className="dominion-driver"><h3>{driver.eventSku} · Match {driver.matchNumber} · {driver.alliance}</h3><strong>{driver.teams.join(' + ')}</strong><pre>{driverText(driver)}</pre></div>
      {context&&briefing&&<>
        <details><summary>Conversation opener and engineering evidence</summary><p>{briefing.opener}</p>{briefing.evidence.map(e=><p className="tiny dim" key={e.team}>{e.team} · {e.source} · {e.revision} · {e.at} · {e.reference||'no reference'}</p>)}</details>
        <div className="row wrap"><Btn disabled={busy||Boolean(validationError)||!season} onClick={()=>act(async()=>{const record=await saved.add({matchKey:activeKey,plan,previousId});setSavedId(record.id);setPreviousId(record.id);setMessage('Briefing revision saved privately to the authorized team workspace.');await saveOffline(`${team}:${sku}:briefing`,{briefing:record.briefing,schedule:context.match})})}>Save private briefing</Btn><Btn onClick={()=>act(async()=>{await navigator.clipboard.writeText(driverText(briefing));setMessage('Driver briefing copied. Private notes and evidence references are excluded. No message has been sent.')})}>Copy driver briefing</Btn><Btn variant="ghost" onClick={()=>window.print()}>Print driver briefing</Btn></div>
        <details><summary>Export explicitly approved coordination information</summary><p className="small dim">No fields are approved by default. Only confirmed responsibilities are included. The export creates a local file; it sends nothing and creates no public workspace link.</p>{SHARE_FIELDS.map(f=><label className="inline-check" key={f}><input type="checkbox" checked={approved.includes(f)} onChange={e=>setApproved(a=>e.target.checked?[...a,f]:a.filter(x=>x!==f))}/>{f}</label>)}<Btn disabled={busy||!savedId||!approved.length} onClick={()=>act(async()=>{
          const out=await api(`/api/workspace/alliance-briefings/${savedId}/export`,{method:'POST',body:JSON.stringify({fields:approved})})
          const url=URL.createObjectURL(new Blob([JSON.stringify(out.coordination,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download=`alliance-coordination-${context.match.matchnum}.json`;a.click();URL.revokeObjectURL(url);setMessage('Approved coordination exported locally. Private scouting, estimates, notes and history are excluded.')
        })}>Export approved coordination</Btn>{!savedId&&<p className="tiny dim">Save the current briefing revision before exporting.</p>}</details>
      </>}
    </Card>}
    {context&&!compact&&<Card title="Saved private briefings and post-match review">
      {saved.records.filter(r=>r.matchKey===activeKey).map(r=><div key={r.id} className="row wrap"><span>Revision · {new Date(r.createdAt).toLocaleString()}</span><Btn size="sm" onClick={()=>{setPlan(r.plan);setPreviousId(r.id);setSavedId(r.id);setMessage('Saved plan loaded. Current evidence is used to re-check conflicts; save a new revision after changes.')}}>Load plan</Btn><Btn size="sm" variant="ghost" onClick={()=>act(async()=>{await saved.drop(r.id);if(savedId===r.id)setSavedId(null)})}>Delete briefing</Btn></div>)}
      {context.match.completed?<><p>Official result: Red {context.match.redScore} · Blue {context.match.blueScore}. A result does not establish whether partners followed the plan.</p><Field label="Reviewed post-match observation"><textarea value={review} maxLength="2000" onChange={e=>setReview(e.target.value)} placeholder="Describe observed actions, coordination, disruptions and evidence; avoid inferred intent."/></Field><Btn disabled={busy||!savedId||!review.trim()} onClick={()=>act(async()=>{await reviews.add({briefingId:savedId,review:{observation:review,source:'direct-scouting',at:new Date().toISOString()}});setReview('');setMessage('Factual review saved with provenance and the official result.')})}>Save reviewed observation</Btn>{reviews.records.filter(r=>r.review.matchKey===activeKey).map(r=><p key={r.id}>{r.review.observation}<span className="tiny dim"> · {r.review.source} · {r.review.at}</span></p>)}</>:<p className="small dim">Post-match review opens when official scores are published. Save the agreed plan before the match.</p>}
    </Card>}
  </div>
}
