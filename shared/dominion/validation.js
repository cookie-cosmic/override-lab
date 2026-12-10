// Chronological evaluation requires forecasts recorded before the outcome became known.
// Scheduled match time is never substituted for result-publication time.
export function evaluateForecasts(records) {
  const accepted=[],rejected=[]
  for(const r of records) {
    if(!Number.isFinite(Date.parse(r.recordedAt))||!Number.isFinite(Date.parse(r.resultAvailableAt))||Date.parse(r.recordedAt)>=Date.parse(r.resultAvailableAt)) {rejected.push({id:r.id,reason:'Forecast is not proven to precede the outcome'});continue}
    if(typeof r.probability!=='number'||r.probability<0||r.probability>1||![0,1].includes(r.outcome)) {rejected.push({id:r.id,reason:'Invalid probability or outcome'});continue}
    accepted.push(r)
  }
  const n=accepted.length
  if(!n)return {n:0,rejected,brier:null,logLoss:null,baselineBrier:null,buckets:[],seedMAE:null,intervalCoverage:null,claim:'No chronological evaluation data is available'}
  const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length
  const brier=mean(accepted.map(r=>(r.probability-r.outcome)**2)),logLoss=mean(accepted.map(r=>-Math.log(Math.max(1e-12,r.outcome?r.probability:1-r.probability))))
  const baseline=accepted.filter(r=>typeof r.baselineProbability==='number'&&r.baselineProbability>=0&&r.baselineProbability<=1)
  const seeds=accepted.filter(r=>Number.isFinite(r.expectedSeed)&&Number.isInteger(r.actualSeed)&&r.actualSeed>0)
  const intervals=seeds.filter(r=>Array.isArray(r.interval)&&r.interval.length===2&&r.interval.every(Number.isFinite)&&r.interval[0]<=r.interval[1])
  const buckets=Array.from({length:10},(_,i)=>{const group=accepted.filter(r=>Math.min(9,Math.floor(r.probability*10))===i);return {from:i/10,to:(i+1)/10,n:group.length,predicted:group.length?mean(group.map(r=>r.probability)):null,observed:group.length?mean(group.map(r=>r.outcome)):null}})
  return {n,rejected,brier,logLoss,baselineN:baseline.length,pairedModelBrier:baseline.length?mean(baseline.map(r=>(r.probability-r.outcome)**2)):null,baselineBrier:baseline.length?mean(baseline.map(r=>(r.baselineProbability-r.outcome)**2)):null,buckets,
    seedMAE:seeds.length?mean(seeds.map(r=>Math.abs(r.expectedSeed-r.actualSeed))):null,intervalN:intervals.length,intervalCoverage:intervals.length?mean(intervals.map(r=>Number(r.actualSeed>=r.interval[0]&&r.actualSeed<=r.interval[1]))):null,
    claim:'Descriptive chronological metrics only; compare on the same event cohort before claiming improvement'}
}
export function validateCheckpoint(snapshot,recordedAt) {
  if(!snapshot?.stateHash||!snapshot.ready||!Array.isArray(snapshot.base)||!Number.isFinite(Date.parse(recordedAt)))throw new Error('A reconciled, timestamped official snapshot is required')
  if(snapshot.syncedAt && Date.parse(snapshot.syncedAt)>Date.parse(recordedAt)+60000)throw new Error('Checkpoint contains source information synchronized after capture')
  return {snapshot:structuredClone(snapshot),recordedAt,provenance:'Server-captured event state; later official results, corrections, ratings and scouting are excluded'}
}
