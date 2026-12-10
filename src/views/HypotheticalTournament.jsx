import React,{useEffect,useRef,useState} from 'react'
import {hypotheticalConfig,SCHEDULE_MODEL_VERSION} from '../../shared/dominion/planning.js'
import {useWorkspace} from '../access/workspace.js'
import {Btn,Field,Note,Stat} from '../components/ui.jsx'
import {fmt,pct} from '../api.js'
export default function HypotheticalTournament({sku,team,snapshot}){
  const [input,setInput]=useState(''),[rounds,setRounds]=useState(6),[seed,setSeed]=useState(424242),[target,setTarget]=useState(4),[trials,setTrials]=useState(1000),[goal,setGoal]=useState(team||''),[name,setName]=useState('')
  const [result,setResult]=useState(null),[progress,setProgress]=useState(null),[error,setError]=useState(''),[message,setMessage]=useState('')
  const worker=useRef(null),timer=useRef(null),sequence=useRef(0)
  const saved=useWorkspace('dominion-hypothetical',sku,snapshot.event.seasonId)
  const stop=()=>{sequence.current++;worker.current?.terminate();clearTimeout(timer.current);setProgress(null)}
  useEffect(()=>()=>{worker.current?.terminate();clearTimeout(timer.current)},[])
  const parameters=()=>({teamPriors:input.split('\n').filter(l=>l.trim()).map(line=>{const values=line.split('|').map(s=>s.trim());if(values.length!==4||values.slice(1).some(s=>!s))throw new Error('Enter four explicit values on every line: team | mean | strength uncertainty | match variation');return{team:values[0].toUpperCase(),mean:Number(values[1]),uncertainty:Number(values[2]),variation:Number(values[3])}}),rounds:Number(rounds),seed:Number(seed),target:Number(target),trials:Number(trials),team:goal.trim().toUpperCase()})
  const run=()=>{
    stop();setError('');setMessage('')
    try{
      const c=hypotheticalConfig({...parameters(),rules:snapshot.rules}),id=++sequence.current
      const w=new Worker(new URL('../dominion/worker.js',import.meta.url),{type:'module'});worker.current=w;setProgress({completed:0,total:c.trials})
      timer.current=setTimeout(()=>{stop();setError('Hypothetical computation budget exceeded.')},120000)
      w.onmessage=({data})=>{if(data.id!==sequence.current)return;if(data.progress){setProgress(data.progress);return}w.terminate();clearTimeout(timer.current);setProgress(null);if(data.error)setError(data.error);else setResult({...data.result,configuration:JSON.stringify(parameters())})}
      w.onerror=()=>{stop();setError('Hypothetical worker failed. Retry the run.')};w.postMessage({id,config:c})
    }catch(e){setError(e.message)}
  }
  let stale=false;try{stale=Boolean(result)&&result.configuration!==JSON.stringify(parameters())}catch{stale=Boolean(result)}
  const own=result?.teams.find(t=>t.team===goal.trim().toUpperCase())
  return <details><summary>Create a hypothetical tournament or pre-tournament schedule analysis</summary>
    <Note tone="warn">Hypothetical schedule and user assumptions only. These are not official participants, standings, predictions from measured capabilities, or a released event schedule. No prior is invented for an unknown robot.</Note>
    <p className="tiny dim">Schedule model {SCHEDULE_MODEL_VERSION}: equal appearances per round, random pairings with a preference for fewer repeated partners. The tournament manager’s official scheduling process is not reproduced. Analyze different seeds to explore schedule uncertainty.</p>
    {!snapshot.rules?<Note tone="warn">A reviewed tournament rules adapter is required. This season remains unsupported.</Note>:<>
      <Field label="Hypothetical team priors (team | mean contribution | strength uncertainty | match variation; one per line)"><textarea value={input} onChange={e=>setInput(e.target.value)} placeholder="Enter 4–256 teams, in groups of four, with explicitly chosen numerical assumptions."/></Field>
      <div className="form-grid"><Field label="Hypothetical rounds"><input type="number" min="1" max="20" value={rounds} onChange={e=>setRounds(e.target.value)}/></Field><Field label="Hypothetical seed"><input type="number" value={seed} onChange={e=>setSeed(e.target.value)}/></Field><Field label="Hypothetical goal team"><input value={goal} onChange={e=>setGoal(e.target.value)}/></Field><Field label="Hypothetical target seed"><input type="number" min="1" value={target} onChange={e=>setTarget(e.target.value)}/></Field><Field label="Hypothetical trial budget"><select value={trials} onChange={e=>setTrials(e.target.value)}><option value="1000">Quick · 1,000</option><option value="10000">Standard · 10,000</option><option value="50000">Deep · 50,000</option></select></Field></div>
      <div className="row wrap"><Btn disabled={Boolean(progress)} onClick={run}>Simulate hypothetical tournament</Btn>{progress&&<Btn onClick={stop}>Cancel hypothetical simulation</Btn>}</div>
      {progress&&<p role="status">{progress.completed} / {progress.total} trials</p>}{error&&<Note tone="bad">{error}</Note>}{message&&<p role="status">{message}</p>}
      {stale&&<Note tone="warn">Hypothetical inputs changed. The displayed results use the previous simulation; rerun to apply these assumptions.</Note>}
      {own&&<><div className="stat-row"><Stat label="Hypothetical expected seed" value={fmt(own.expectedSeed)}/><Stat label="Hypothetical target probability" value={pct(own.targetProbability,1)}/><Stat label="Model interval" value={own.interval.join('–')}/></div><p className="tiny dim">{result.evidence} {result.elapsedMs} ms. Results apply to the last simulation’s inputs; rerun after changing assumptions.</p><details><summary>All hypothetical team forecasts</summary><div className="table-wrap"><table className="table"><thead><tr><th>Team</th><th>Expected seed</th><th>90% model interval</th><th>Target probability</th></tr></thead><tbody>{result.teams.map(t=><tr key={t.team}><td>{t.team}</td><td>{fmt(t.expectedSeed)}</td><td>{t.interval.join('–')}</td><td>{pct(t.targetProbability,1)}</td></tr>)}</tbody></table></div></details></>}
      <div className="row wrap"><Field label="Hypothetical scenario name"><input value={name} maxLength="80" onChange={e=>setName(e.target.value)}/></Field><Btn disabled={!name.trim()} onClick={async()=>{try{const p=parameters();hypotheticalConfig({...p,rules:snapshot.rules});await saved.add({name,parameters:p});setMessage('Hypothetical assumptions saved privately, separately from official event scenarios.')}catch(e){setError(e.message)}}}>Save hypothetical assumptions</Btn></div>
      {saved.error&&<Note tone="warn">{saved.error}</Note>}{saved.records.map(r=><Btn key={r.id} size="sm" variant="ghost" onClick={()=>{stop();const p=r.parameters;setInput(p.teamPriors.map(t=>`${t.team} | ${t.mean} | ${t.uncertainty} | ${t.variation}`).join('\n'));setGoal(p.team);setTarget(p.target);setSeed(p.seed);setRounds(p.rounds);setTrials(p.trials);setName(r.name);setResult(null)}}>Load hypothetical · {r.name}</Btn>)}
    </>}
  </details>
}
