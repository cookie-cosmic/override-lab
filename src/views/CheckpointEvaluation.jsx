import React,{useState,useRef,useEffect} from 'react'
import {useApi,fmt,pct} from '../api.js'
import {Card,Btn,Field,Note,Stat} from '../components/ui.jsx'
export default function CheckpointEvaluation({checkpoints,sku}) {
  const [beforeId,setBefore]=useState(''),[afterId,setAfter]=useState(''),[target,setTarget]=useState(4),[result,setResult]=useState(null),[error,setError]=useState(''),[progress,setProgress]=useState(null)
  const worker=useRef(null),timer=useRef(null)
  const before=useApi(beforeId?`/api/workspace/dominion-checkpoints?event=${encodeURIComponent(sku)}&checkpoint=${encodeURIComponent(beforeId)}`:null)
  const after=useApi(afterId?`/api/workspace/dominion-checkpoints?event=${encodeURIComponent(sku)}&checkpoint=${encodeURIComponent(afterId)}`:null)
  const stop=()=>{worker.current?.terminate();worker.current=null;clearTimeout(timer.current);setProgress(null)}
  useEffect(()=>()=>{worker.current?.terminate();clearTimeout(timer.current)},[])
  const reset=()=>{stop();setResult(null);setError('')}
  const run=()=>{
    stop();setError('');setResult(null);setProgress({completed:0,total:1000})
    const w=new Worker(new URL('../dominion/worker.js',import.meta.url),{type:'module'});worker.current=w
    timer.current=setTimeout(()=>{stop();setError('Replay timed out. Retry with another captured pair.')},120000)
    w.onmessage=({data})=>{if(worker.current!==w)return;if(data.progress){setProgress(data.progress);return}stop();if(data.error)setError(data.error);else setResult(data.result)}
    w.onerror=()=>{stop();setError('Replay worker failed. Retry the evaluation.')}
    w.postMessage({id:1,kind:'backtest',before:before.data.records[0],after:after.data.records[0],options:{trials:1000,seed:424242,target}})
  }
  return <Card title="Chronological checkpoint evaluation" subtitle="Private retrospective replay · no historical accuracy claim">
    <details><summary>Evaluate preserved tournament checkpoints</summary>
      <p className="small dim">Save an official checkpoint before matches, then another after results synchronize. Replay uses only earlier ratings and standings. Existing completed matches are excluded. No time before the first capture can be reconstructed.</p>
      {checkpoints.length<2?<Note>Two preserved checkpoints with newly completed results are required. No real chronological evaluation cohort is available yet.</Note>:<>
        <div className="form-grid">{[['Earlier checkpoint',beforeId,setBefore],['Later outcome checkpoint',afterId,setAfter]].map(([label,value,set])=><Field label={label} key={label}><select value={value} onChange={e=>{reset();set(e.target.value)}}><option value="">Select capture</option>{checkpoints.map(c=><option key={c.id} value={c.id}>{new Date(c.recordedAt||c.createdAt).toLocaleString()} · {c.stateHash.slice(0,8)}</option>)}</select></Field>)}<Field label="Evaluation target seed"><input type="number" min="1" max="256" value={target} onChange={e=>{reset();setTarget(Number(e.target.value))}}/></Field></div>
        <Btn disabled={!before.data?.records?.[0]||!after.data?.records?.[0]||beforeId===afterId||Boolean(progress)} onClick={run}>Evaluate captured outcomes</Btn>{progress&&<><progress value={progress.completed} max={progress.total}/><Btn variant="ghost" onClick={stop}>Cancel evaluation</Btn></>}
      </>}
      {(error||before.error||after.error)&&<Note tone="warn">{error||before.error||after.error}</Note>}
      {result&&<><p className="small">{result.claim}</p><div className="stat-row"><Stat label="Unique held-out matches" value={result.matches.n}/><Stat label="Red-win Brier score" value={fmt(result.matches.brier,4)}/><Stat label="Red-win log loss" value={fmt(result.matches.logLoss,4)}/><Stat label="50% baseline Brier" value={fmt(result.matches.baselineBrier,4)}/></div>
        <p className="tiny dim">Model {result.modelVersion} · rules {result.rulesVersion} · {result.trials} trials · seed {result.seed} · {result.skipped.length} matches excluded. These scores are synthetic when using fixture captures.</p>
        {result.targets?<div className="stat-row"><Stat label={`Top ${result.target} target Brier`} value={fmt(result.targets.brier,4)}/><Stat label="Current standings baseline Brier" value={fmt(result.targets.baselineBrier,4)}/><Stat label="Final seed MAE" value={fmt(result.targets.seedMAE,2)}/><Stat label="90% interval coverage" value={pct(result.targets.intervalCoverage,1)}/></div>:<Note>Final standings are not yet verified for every scheduled qualification. Target-seed and interval metrics are unavailable.</Note>}
        <details><summary>Red-win calibration bins (descriptive)</summary><div className="table-wrap"><table className="table"><thead><tr><th>Probability bin</th><th>Matches</th><th>Mean prediction</th><th>Observed red wins</th></tr></thead><tbody>{result.matches.buckets.filter(b=>b.n).map(b=><tr key={b.from}><td>{pct(b.from)}–{pct(b.to)}</td><td>{b.n}</td><td>{pct(b.predicted,1)}</td><td>{pct(b.observed,1)}</td></tr>)}</tbody></table></div></details>
      </>}
    </details>
  </Card>
}
