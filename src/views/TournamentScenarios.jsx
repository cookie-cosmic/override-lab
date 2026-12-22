import React, { useEffect, useRef, useState } from 'react'
import { useAccess } from '../access/AccessContext.jsx'
import { useWorkspace } from '../access/workspace.js'
import { useApi, getSession, fmt, pct, jpost } from '../api.js'
import { Badge, Btn, Card, Empty, Field, Note, Stat } from '../components/ui.jsx'
import { navigate } from '../router.js'
import { strategyLink } from '../strategy/links.js'
import { saveOffline, readOffline } from '../dominion/offline.js'
import './dominion.css'
import CheckpointEvaluation from './CheckpointEvaluation.jsx'
import HypotheticalTournament from './HypotheticalTournament.jsx'
import {rankingPointBounds} from '../../shared/dominion/planning.js'
const budgets={quick:1000,standard:10000,deep:50000}
export default function TournamentScenarios({sku,team}) {
  const {access}=useAccess()
  return <ScenarioWorkspace key={`${getSession()}:${access.kind}:${team}:${sku}`} sku={sku} team={team}/>
}
function ScenarioWorkspace({sku,team}) {
  const {can}=useAccess()
  const [division,setDivision]=useState(''),[target,setTarget]=useState(8),[mode,setMode]=useState('standard'),[seed,setSeed]=useState(424242)
  const [overrides,setOverrides]=useState({}),[adjustments,setAdjustments]=useState({}),[name,setName]=useState(''),[finals,setFinals]=useState(''),[policy,setPolicy]=useState('strength')
  const [unavailable,setUnavailable]=useState([]),[draftNotes,setDraftNotes]=useState({}),[selectedMatches,setSelectedMatches]=useState([])
  const [result,setResult]=useState(null),[importance,setImportance]=useState(null),[progress,setProgress]=useState(null),[error,setError]=useState(''),[message,setMessage]=useState(''),[offline,setOffline]=useState(null)
  const worker=useRef(null),timer=useRef(null),sequence=useRef(0),cache=useRef(new Map()),autoHash=useRef(null)
  const data=useApi(sku?`/api/events/${encodeURIComponent(sku)}/scenarios?team=${encodeURIComponent(team||'')}${division?`&division=${encodeURIComponent(division)}`:''}`:null)
  const [checkpointId,setCheckpointId]=useState('')
  const checkpointData=useApi(checkpointId?`/api/workspace/dominion-checkpoints?event=${encodeURIComponent(sku)}&checkpoint=${encodeURIComponent(checkpointId)}`:null)
  const checkpoint=checkpointData.data?.records?.[0]
  const snap=checkpointId?checkpoint?.snapshot:data.data,season=snap?.event.seasonId||data.data?.event.seasonId
  const checkpoints=useApi(`/api/workspace/dominion-checkpoints?event=${encodeURIComponent(sku)}${season?`&season=${season}`:''}`)
  const saved=useWorkspace('dominion-scenarios',sku,season),drafts=useWorkspace('dominion-drafts',sku,season)
  const stop=()=>{sequence.current++;worker.current?.terminate();worker.current=null;clearTimeout(timer.current);setProgress(null)}
  useEffect(()=>()=>{worker.current?.terminate();clearTimeout(timer.current)},[])
  useEffect(()=>{const id=setInterval(async()=>{if(!checkpointId){try{if(can('matchDay'))await jpost(`/api/events/${encodeURIComponent(sku)}/refresh`,{})}catch{}data.reload()}},60000);return()=>clearInterval(id)},[data.reload,checkpointId,sku])
  useEffect(()=>{if(snap?.teams.length){setTarget(t=>Math.min(t,snap.teams.length));setSelectedMatches(snap.matches.filter(m=>!m.completed).slice(0,24).map(m=>m.key))}},[snap?.stateHash])
  useEffect(()=>{if(data.error)readOffline(`${team}:${sku}:outlook`).then(setOffline)},[data.error,team,sku])
  const options=()=>({seed:Number(seed),trials:budgets[mode],target:Math.min(target,snap?.teams.length||target),overrides:Object.entries(overrides).filter(([,v])=>v.outcome).map(([key,v])=>({key,...v})),adjustments})
  const config=()=>({...snap,...options(),team,elimination:Boolean(finals)&&!snap.eliminationBlocker,finalsBestOf:Number(finals)||1,draft:{policy,unavailable,declineProbability:0}})
  const run=(kind='compare')=>{
    if(!snap?.ready)return
    stop();setError('');setMessage('')
    const c=config(),key=JSON.stringify({state:snap.stateHash,c,kind,keys:selectedMatches})
    if(cache.current.has(key)){if(kind==='importance')setImportance(cache.current.get(key));else setResult({value:cache.current.get(key),hash:snap.stateHash,configuration:JSON.stringify(options())});setMessage('Reused the identical event state, assumptions and seed.');return}
    const id=++sequence.current;setProgress({completed:0,total:kind==='importance'?selectedMatches.length:c.trials,kind})
    try {
      const w=new Worker(new URL('../dominion/worker.js',import.meta.url),{type:'module'});worker.current=w
      timer.current=setTimeout(()=>{stop();setError('Computation timed out. Last successful outlook remains readable. Try Quick mode or fewer importance matches.')},kind==='importance'?180000:120000)
      w.onmessage=({data})=>{
        if(data.id!==sequence.current)return
        if(data.progress){setProgress({...data.progress,kind});return}
        clearTimeout(timer.current);w.terminate();worker.current=null;setProgress(null)
        if(data.error){setError(data.error);return}
        if(kind==='importance')setImportance(data.result);else setResult({value:data.result,hash:snap.stateHash,configuration:JSON.stringify(options())})
        cache.current.set(key,data.result);if(cache.current.size>4)cache.current.delete(cache.current.keys().next().value)
      }
      w.onerror=()=>{stop();setError('Tournament worker failed. Retry the calculation.')}
      w.postMessage({id,config:c,kind,keys:selectedMatches})
    }catch(e){stop();setError(e.message)}
  }
  useEffect(()=>{
    if(!snap?.ready || autoHash.current===snap.stateHash)return
    autoHash.current=snap.stateHash;setImportance(null)
    // Only upstream event revisions trigger automatic recalculation, never keystrokes.
    const id=setTimeout(()=>run(),350);return()=>clearTimeout(id)
  },[snap?.stateHash,checkpointId])
  const scenario=result?.value.scenario,baseline=result?.value.baseline,own=scenario?.teams.find(t=>t.team===team),original=baseline?.teams.find(t=>t.team===team)
  const stale=result && (result.hash!==snap?.stateHash || result.configuration!==JSON.stringify(options()))
  let bounds=null;try{if(snap?.ready)bounds=rankingPointBounds(config())}catch{}
  const pending=snap?.matches.filter(m=>!m.completed)||[]
  const updateOverride=(key,value)=>{setOverrides(o=>({...o,[key]:{...o[key],...value}}));setImportance(null)}
  if(!sku)return <Empty>Open a tournament to view its scenarios.</Empty>
  return <div className="dominion"><nav className="apex-section-nav" aria-label="Tournament analysis sections">{[['Tournament Outlook','Outlook'],['What-If Lab','What-If'],['Target Seed Optimizer · Match importance and rooting guide','Match importance'],['Alliance Draft Room','Draft room'],['Evidence and confidence','Evidence']].map(([title,label]) => <a key={title} href={'#panel-' + title.toLowerCase().replace(/[^a-z0-9]+/g,'-')} onClick={e => {e.preventDefault();document.getElementById('panel-' + title.toLowerCase().replace(/[^a-z0-9]+/g,'-'))?.scrollIntoView({block:'start'})}}>{label}</a>)}</nav>
    <Card title="Tournament Outlook" subtitle="Project Dominion · event-wide scenarios" right={<Badge tone="warn">experimental model</Badge>}>
      <Note>Every trial completes one shared tournament. Published results remain fixed. Forecast intervals describe this model and its assumptions; more trials do not establish real-world accuracy.</Note>
      {data.loading&&!snap&&<p role="status">Reading official event state…</p>}
      {data.error&&<Note tone="bad">{data.error} <Btn size="sm" onClick={data.reload}>Retry event data</Btn></Note>}
      {offline&&!snap&&<Note tone="warn">Offline last-known outlook saved {new Date(offline.savedAt).toLocaleString()}. Reconnect for authorization and fresh standings.<pre>{JSON.stringify(offline.value.summary,null,2)}</pre></Note>}
      <div className="row wrap"><Field label="Tournament analysis mode"><select value={checkpointId} onChange={e=>{stop();setCheckpointId(e.target.value);setResult(null);setOverrides({});setAdjustments({});autoHash.current=null}}><option value="">Current official event state</option>{checkpoints.data?.records.map(c=><option key={c.id} value={c.id}>Historical checkpoint · {new Date(c.createdAt).toLocaleString()}</option>)}</select></Field>
      <Btn size="sm" disabled={!data.data?.ready||Boolean(checkpointId)} onClick={async()=>{try{await jpost('/api/workspace/dominion-checkpoints',{eventSku:sku,division:data.data.division});checkpoints.reload();setMessage('Official checkpoint saved privately. Historical replay will use only this captured event state.')}catch(e){setError(e.message)}}}>Save official checkpoint</Btn></div>
      {checkpointId&&<Note tone="warn">Historical replay uses the server-captured official state from {checkpoint?.recordedAt||'the selected checkpoint'}. Later match results, corrections, model inputs and scouting are excluded. No earlier checkpoint is reconstructed from a later schedule.</Note>}
      {checkpointId&&checkpointData.data&&!checkpoint&&<Note tone="warn">The historical checkpoint is unavailable in this workspace. Select the current official state or another saved checkpoint.</Note>}
      {checkpointData.error&&<Note tone="bad">{checkpointData.error}</Note>}
      {snap&&<>
        <p className="tiny dim">{snap.event.name} · {snap.event.season} · last successful official synchronization: {snap.syncedAt?new Date(snap.syncedAt).toLocaleString():'unknown'}</p>
        {snap.stale&&<Note tone="warn">Official data is stale or has no verified synchronization timestamp. Refresh before treating this as a current outlook.</Note>}
        <div className="row wrap"><Btn size="sm" onClick={async()=>{try{setMessage('Synchronizing…');await jpost(`/api/events/${encodeURIComponent(sku)}/refresh`,{});data.reload();setMessage('Official data synchronized.')}catch(e){setError(e.message)}}}>Sync official standings and schedule</Btn>
        {snap.divisions.length>1&&<Field label="Tournament division"><select value={division||snap.division||''} onChange={e=>{stop();setDivision(e.target.value);setResult(null);setOverrides({})}}><option value="">Choose division</option>{snap.divisions.map(d=><option key={d}>{d}</option>)}</select></Field>}</div>
        {snap.blockers.map(b=><Note key={b} tone="warn">{b}</Note>)}
        <div className="stat-row"><Stat label="Official seed" value={snap.rankings.find(r=>r.team===team)?.rank??'—'}/><Stat label="Expected final seed" value={own?fmt(own.expectedSeed,1):'—'}/><Stat label={`Top ${Math.min(target,snap.teams.length||target)} probability`} value={own?pct(own.targetProbability,1):'—'}/><Stat label="Remaining matches" value={pending.filter(m=>[...m.red,...m.blue].includes(team)).length}/></div>
        <div className="row wrap"><Field label="Target seed or better"><input type="number" min="1" max={snap.teams.length||256} value={target} onChange={e=>setTarget(Number(e.target.value))}/></Field><Btn disabled={!snap.ready||Boolean(progress)} onClick={()=>run()}>Run tournament scenarios</Btn>{progress&&<Btn variant="ghost" onClick={()=>{stop();setMessage('Calculation cancelled; the last successful outlook is retained.')}}>Cancel calculation</Btn>}</div>
        <details><summary>Advanced model and draft assumptions</summary><div className="form-grid">
          <Field label="Trial budget"><select value={mode} onChange={e=>setMode(e.target.value)}><option value="quick">Quick · 1,000</option><option value="standard">Standard · 10,000</option><option value="deep">Deep · 50,000</option></select></Field>
          <Field label="Reproducible random seed"><input type="number" value={seed} onChange={e=>setSeed(e.target.value)}/></Field>
          <Field label="Hypothetical elimination format"><select value={finals} onChange={e=>setFinals(e.target.value)} disabled={Boolean(snap.eliminationBlocker)}><option value="">No verified finals format · disabled</option><option value="1">Standard single-division · best of 1 final</option><option value="3">Worlds qualifier division · best of 3 final</option></select></Field>
          <Field label="Hypothetical selection policy"><select value={policy} onChange={e=>setPolicy(e.target.value)}>{['strength','balanced','rank'].map(p=><option key={p}>{p}</option>)}</select></Field>
        </div><p className="tiny dim">Selecting a finals format is a user assumption. The draft uses uncertain preference noise; acceptance is assumed. “Balanced” compares statistical contributions, and does not infer robot capabilities. Confirm event format with published rules.</p>{snap.eliminationBlocker&&<Note tone="warn">{snap.eliminationBlocker}</Note>}</details>
      </>}
      {progress&&<div role="status"><progress max={progress.total||1} value={progress.completed}/><span> {progress.kind==='importance'?'Match sensitivities':'Tournament trials'} · {progress.completed.toLocaleString()} / {progress.total.toLocaleString()}</span></div>}
      {error&&<Note tone="bad">{error}</Note>}{message&&<p role="status">{message}</p>}
      {stale&&<Note tone="warn">The displayed calculation uses an earlier event state or different settings. Rerun to compare current assumptions.</Note>}
    </Card>
    {snap&&<Card title="Pre-tournament and hypothetical planning"><HypotheticalTournament sku={sku} team={team} snapshot={snap}/></Card>}
    {own&&<>
      <Card title={`Seed distribution · ${team}`} subtitle={`Median ${own.medianSeed} · most likely ${own.modalSeed} · model 90% interval ${own.interval.join('–')}`}>
        <div className="dominion-hist" role="img" aria-label={`Final seed probabilities for ${team}`}>{own.distribution.map((p,i)=><div key={i} className={i<target?'target':''} title={`Seed ${i+1}: ${pct(p,1)}`}><span style={{height:`${Math.max(2,p*180)}px`}}/><small>{i+1}</small></div>)}</div>
        <details><summary>Accessible seed probability table</summary><div className="table-wrap"><table className="table"><thead><tr><th>Seed</th><th>Probability</th></tr></thead><tbody>{own.distribution.map((p,i)=><tr key={i}><td>{i+1}</td><td>{pct(p,2)}</td></tr>)}</tbody></table></div></details>
        <div className="stat-row">{own.thresholds.map(t=><Stat key={t.seed} label={t.seed===1?'First place':`Top ${t.seed}`} value={pct(t.probability,1)}/>)}<Stat label="Expected record" value={`${fmt(own.wins)}–${fmt(own.losses)}–${fmt(own.ties)}`}/><Stat label="Expected WP / AP / SP" value={`${fmt(own.wp)} / ${fmt(own.ap)} / ${fmt(own.sp)}`}/></div>
        <p className="small dim">Target estimate Monte Carlo standard error: ±{fmt(own.monteCarloSE*100,2)} percentage points. {own.targetProbability===0?'No sampled path reached the target; this does not prove impossibility.':own.targetProbability===1?'All sampled paths reached the target; this does not prove a guarantee.':'Paths to the target are approximate simulations, not mathematical bounds.'}</p>
        {original&&<p>Baseline expected seed {fmt(original.expectedSeed)} → scenario {fmt(own.expectedSeed)}. Target {pct(original.targetProbability,1)} → {pct(own.targetProbability,1)}.</p>}
        <div className="row wrap"><Btn size="sm" onClick={async()=>{try{await saveOffline(`${team}:${sku}:outlook`,{summary:{team,expectedSeed:own.expectedSeed,target:scenario.target,probability:own.targetProbability,calculatedAt:new Date().toISOString(),syncedAt:snap.syncedAt},schedule:snap.matches,result:scenario});setMessage('Outlook and schedule encrypted for this authorized device session.')}catch(e){setError(e.message)}}}>Keep outlook for offline use</Btn><Btn size="sm" onClick={()=>navigate(`match-day?event=${encodeURIComponent(sku)}&view=brief`)}>Open alliance briefing</Btn></div>
      </Card>
      <Card title="All-team qualification forecast" subtitle="Expected position is not a guaranteed seed"><div className="table-wrap"><table className="table"><thead><tr><th>Team</th><th>Official</th><th>Expected</th><th>90% interval</th><th>Target</th></tr></thead><tbody>{scenario.teams.map(t=><tr key={t.team}><td><button className="link" onClick={()=>navigate(`public/${encodeURIComponent(t.team)}`)}>{t.team}</button></td><td>{snap.rankings.find(r=>r.team===t.team)?.rank??'—'}</td><td>{fmt(t.expectedSeed)}</td><td>{t.interval.join('–')}</td><td>{pct(t.targetProbability,1)}</td></tr>)}</tbody></table></div></Card>
    </>}
    {snap&&<>
      <Card title="What-If Lab" subtitle="Official results cannot be overridden">
        {!pending.length&&<Empty>No remaining published qualification matches. Official final standings remain authoritative.</Empty>}
        <div className="dominion-match-list">{pending.map(m=><div className="dominion-match" key={m.key}>
          <div><strong>Q{m.matchnum}</strong><p className="tiny">Red {m.red.join(' + ')} · Blue {m.blue.join(' + ')}</p><p className="tiny dim">Model red win: {pct(scenario?.matches.find(x=>x.key===m.key)?.red,1)}</p></div>
          <Field label={`Q${m.matchnum} hypothetical outcome`}><select value={overrides[m.key]?.outcome||''} onChange={e=>updateOverride(m.key,{outcome:e.target.value})}><option value="">Actual schedule · no override</option><option value="red">Force red win</option><option value="blue">Force blue win</option>{snap.rules?.allowTie&&<option value="tie">Force tie</option>}<option value="scores">Hypothetical scores</option></select></Field>
          {overrides[m.key]?.outcome==='scores'&&['red','blue'].map(s=><Field key={s} label={`Q${m.matchnum} ${s} score`}><input type="number" min="0" value={overrides[m.key]?.[`${s}Score`]??''} onChange={e=>updateOverride(m.key,{[`${s}Score`]:Number(e.target.value)})}/></Field>)}
          <div className="row wrap"><Btn size="sm" onClick={()=>navigate(strategyLink({sku,match:m,side:m.blue.includes(team)?'blue':'red'}))}>Strategy Lab</Btn><Btn size="sm" onClick={()=>navigate(`match-day?event=${encodeURIComponent(sku)}&view=brief&m=${encodeURIComponent(m.key)}`)}>Alliance briefing</Btn></div>
        </div>)}</div>
        <details><summary>Team performance assumptions</summary>{snap.teams.map(t=><div key={t} className="form-grid"><Field label={`${t} mean statistical contribution`}><input type="number" min="0" placeholder={fmt(snap.profiles[t]?.mean)} value={adjustments[t]?.mean??''} onChange={e=>setAdjustments(a=>({...a,[t]:{...a[t],mean:e.target.value===''?undefined:Number(e.target.value)}}))}/></Field><Field label={`${t} variation multiplier`}><input type="number" min="0" max="3" step=".1" value={adjustments[t]?.consistency??1} onChange={e=>setAdjustments(a=>({...a,[t]:{...a[t],consistency:Number(e.target.value)}}))}/></Field><Field label={`${t} hypothetical marginal AWP probability`}><input type="number" min="0" max="1" step=".05" placeholder={fmt(snap.profiles[t]?.awp,2)} value={adjustments[t]?.awp??''} onChange={e=>setAdjustments(a=>({...a,[t]:{...a[t],awp:e.target.value===''?undefined:Number(e.target.value)}}))}/></Field><label><input type="checkbox" checked={adjustments[t]?.unavailable||false} onChange={e=>setAdjustments(a=>({...a,[t]:{...a[t],unavailable:e.target.checked}}))}/> {t} unavailable (hypothetical)</label></div>)}</details>
        <div className="row wrap"><Btn size="sm" onClick={()=>{stop();setOverrides({});setAdjustments({});setUnavailable([]);setFinals('');setImportance(null);setMessage('Assumptions reset. Rerun to return to the current official event state.')}}>Reset to actual data</Btn><Field label="Scenario name"><input value={name} maxLength="80" onChange={e=>setName(e.target.value)}/></Field><Btn disabled={!snap.ready||!name.trim()} onClick={async()=>{try{await saved.add({name,division:snap.division,checkpointId:checkpointId||null,options:options()});setMessage('Named scenario saved privately.')}catch(e){setError(e.message)}}}>Save named scenario</Btn></div>
        {saved.error&&<Note tone="warn">{saved.error}</Note>}
        {saved.records.map(s=><div className="row wrap" key={s.id}><span>{s.name}</span><Btn size="sm" onClick={()=>{stop();setCheckpointId(s.checkpointId||'');autoHash.current=null;setOverrides(Object.fromEntries((s.options.overrides||[]).filter(o=>pending.some(m=>m.key===o.key)).map(({key,...v})=>[key,v])));setAdjustments(s.options.adjustments||{});setSeed(s.options.seed);setTarget(s.options.target);setMessage(s.stateHash===snap.stateHash?'Scenario loaded. Rerun for comparison.':'Saved scenario belongs to an older event state. Completed-match overrides were removed; review before rerunning.')}}>Load scenario</Btn><Btn size="sm" variant="ghost" onClick={()=>saved.drop(s.id).catch(e=>setError(e.message))}>Delete scenario</Btn></div>)}
      </Card>
      <Card title="Target Seed Optimizer · Match importance and rooting guide" subtitle="Controlled forced-outcome comparisons with common random inputs">
        {bounds&&<Note><strong>{bounds.classification}.</strong> Conservative final-seed envelope: {bounds.bestSeedLowerBound}–{bounds.worstSeedUpperBound}. Ranking-point range: {bounds.rankingPointRange.map(n=>fmt(n)).join('–')}. {bounds.proof}</Note>}
        <p className="small dim">Select up to 24 matches. Each compares the target probability after forcing red versus blue to win, with at most 1,000 trials per outcome. This measures standings influence separately from match difficulty. It does not prove minimum win requirements.</p>
        <details><summary>Matches to analyze</summary>{pending.map(m=><label key={m.key} className="inline-check"><input type="checkbox" checked={selectedMatches.includes(m.key)} onChange={e=>setSelectedMatches(s=>e.target.checked?[...s,m.key].slice(0,24):s.filter(k=>k!==m.key))}/>Q{m.matchnum} · {m.red.join('+')} vs {m.blue.join('+')}</label>)}</details>
        <Btn disabled={!snap.ready||!selectedMatches.length||Boolean(progress)} onClick={()=>run('importance')}>Analyze match importance</Btn>
        {importance&&<div className="table-wrap"><table className="table"><thead><tr><th>Match</th><th>Red win target</th><th>Blue win target</th><th>Impact / 95% MC bound</th><th>Favorable outcome</th><th>Preparation</th></tr></thead><tbody>{importance.map(i=>{const m=pending.find(m=>m.key===i.key);if(!m)return null;return <tr key={i.key}><td>Q{m.matchnum}<div className="tiny">{m.red.join('+')} vs {m.blue.join('+')}</div></td><td>{pct(i.redTarget,1)}</td><td>{pct(i.blueTarget,1)}</td><td>{fmt(Math.abs(i.swing))} ± {fmt(i.errorPP)} pp</td><td>{Math.abs(i.swing)<=i.errorPP?'Uncertain':i.swing>0?'Red win':'Blue win'}</td><td><Btn size="sm" onClick={()=>navigate(strategyLink({sku,match:m}))}>Prepare strategy</Btn></td></tr>})}</tbody></table></div>}
        <Note>Informational standings analysis for permitted preparation. Outcomes in other matches are outside your control. No inference of another team’s intentions is made.</Note>
      </Card>
      <Card title="Alliance Draft Room" subtitle="Private preparation board · availability is manually reported">
        <p className="tiny dim">Complete scouting before selection. Follow the official restrictions on electronic communication and device use during alliance selection.</p>
        <div className="table-wrap"><table className="table"><thead><tr><th>Candidate</th><th>Availability</th><th>Private note</th></tr></thead><tbody>{snap.teams.filter(t=>t!==team).map(t=><tr key={t}><td>{t}<div className="tiny dim">Strength {fmt(snap.profiles[t]?.mean)} · {snap.profiles[t]?.observations||0} results</div></td><td><label><input type="checkbox" checked={!unavailable.includes(t)} onChange={e=>setUnavailable(a=>e.target.checked?a.filter(x=>x!==t):[...a,t])}/> available</label></td><td><input aria-label={`${t} private draft note`} value={draftNotes[t]||''} maxLength="1000" onChange={e=>setDraftNotes(n=>({...n,[t]:e.target.value}))}/></td></tr>)}</tbody></table></div>
        <Btn onClick={async()=>{try{await drafts.add({mode:'hypothetical',candidates:snap.teams.filter(t=>t!==team).map(t=>({team:t,available:!unavailable.includes(t),note:draftNotes[t]||''}))});setMessage('Draft preparation board saved privately.')}catch(e){setError(e.message)}}}>Save draft board</Btn>
        {drafts.records.map(d=><Btn key={d.id} size="sm" variant="ghost" onClick={()=>{setUnavailable(d.candidates.filter(c=>!c.available).map(c=>c.team));setDraftNotes(Object.fromEntries(d.candidates.map(c=>[c.team,c.note])));setMessage('Draft board loaded. Rerun to update hypothetical selection.')}}>Load board · {new Date(d.createdAt).toLocaleString()}</Btn>)}
        {finals&&!snap.eliminationBlocker&&own&&<><div className="stat-row"><Stat label="Captain probability" value={pct(own.captain,1)}/><Stat label="Selected partner probability" value={pct(own.partner,1)}/><Stat label="Finalist probability" value={pct(own.advancement.finalist,1)}/><Stat label="Championship probability" value={pct(own.advancement.champion,1)}/></div><p className="small">Potential partners: {own.partners.slice(0,6).map(p=>`${p.team} (${pct(p.probability,1)})`).join(', ')||'none sampled'}.</p></>}
      </Card>
    </>}
    {snap?.publishedEliminations?.rounds.length>0&&<OfficialEliminations official={snap.publishedEliminations} sku={sku} team={team}/>}
    {!snap?.eliminationBlocker&&scenario?.representative.rounds.length>0&&<Card title="Elimination Outlook · hypothetical championship path" subtitle="One representative simulated bracket; alliance compositions vary across trials">
      <div className="dominion-bracket">{scenario.representative.rounds.map((round,i)=><section key={i}><h4>{['Round of 16','Quarterfinal','Semifinal','Final'][i]}</h4>{round.filter(m=>m.red||m.blue).map((m,j)=><details key={j}><summary>{m.red?.teams.join('+')||'bye'} vs {m.blue?.teams.join('+')||'bye'}</summary><p>Representative winner: {m.winner?.teams.join('+')||'none'}. {m.bye?'Automatic bye advancement.':`${m.games} match(es).`}</p>{m.red&&m.blue&&<Btn size="sm" onClick={()=>navigate(strategyLink({sku,match:{red:m.red.teams,blue:m.blue.teams}}))}>Compare matchup in Strategy Lab</Btn>}</details>)}</section>)}</div>
      {own&&<p>Model path: quarterfinal {pct(own.advancement.quarterfinal,1)}, semifinal {pct(own.advancement.semifinal,1)}, finalist {pct(own.advancement.finalist,1)}, champion {pct(own.advancement.champion,1)}; expected elimination matches {fmt(own.advancement.matches)}.</p>}
    </Card>}
    <CheckpointEvaluation checkpoints={checkpoints.data?.records||[]} sku={sku}/>
    <Card title="Evidence and confidence"><p className="small dim">{scenario?.evidence||'Awaiting a supported event snapshot.'}</p><p className="tiny dim">Model {scenario?.modelVersion||'dominion-opr-latent-1'} · rules {snap?.rules?.version||'unavailable'} · ranking column basis {snap?.rankingBasis||'unreconciled'} · {scenario?.trials?.toLocaleString()||0} trials · {scenario?.elapsedMs??'—'} ms. Autonomous result priors are uniform; AWP priors use pooled official ranking aggregates. Individual robot mechanisms and tactical compatibility are not inferred from scores. No historical accuracy claim is made.</p>{snap?.rules&&<a className="link" href={snap.rules.source} target="_blank" rel="noreferrer">Reviewed official tournament rules ↗</a>}</Card>
  </div>
}

function OfficialEliminations({official,sku,team}) {
  return <Card title="Official elimination schedule" subtitle="Published alliance compositions and results · seeds unavailable">
    <Note>{official.coverage}</Note>
    <p className="small dim">Observed alliance pairings: {official.alliances.map(a=>a.teams.join(' + ')).join('; ')}. Selection order and captain identity remain unknown.</p>
    {official.warnings.map(w=><Note key={w} tone="warn">{w}</Note>)}
    <div className="dominion-bracket">{official.rounds.map(round=><section key={round.round}><h4>{round.label}</h4>{round.matches.map(m=><details key={m.key}><summary>{m.red.join(' + ')||'unpublished'} vs {m.blue.join(' + ')||'unpublished'} · {m.completed?`${m.redScore}–${m.blueScore}`:'scheduled'}</summary><p className="small">Series {m.instance??'unknown'}, match {m.matchnum??'unknown'} · {m.scheduled?new Date(m.scheduled).toLocaleString():'Time unpublished'} · {m.field||'Field unpublished'}</p><p className="small">{m.result?`Official match result: ${m.result==='tie'?'tie':`${m.result} wins`}.`:'No completed result imported.'}</p><div className="row wrap">{m.compositionKnown&&<Btn size="sm" onClick={()=>navigate(strategyLink({sku,match:m,side:m.blue.includes(team)?'blue':'red'}))}>Prepare published matchup</Btn>}{[...m.red,...m.blue].includes(team)&&<Btn size="sm" onClick={()=>navigate(`match-day?event=${encodeURIComponent(sku)}&view=brief&m=${encodeURIComponent(m.key)}`)}>Alliance briefing</Btn>}</div></details>)}</section>)}</div>
  </Card>
}
