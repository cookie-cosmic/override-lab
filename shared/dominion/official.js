// Preserve published facts; never derive draft seeds from qualification ranks,
// colors or assumed bracket permutations. The match endpoint supplies no draft order.
const stages = [{round:6,label:'Round of 16'},{round:3,label:'Quarterfinal'},{round:4,label:'Semifinal'},{round:5,label:'Final'}]
export function importOfficialEliminations(matches) {
  const known = new Map(stages.map((s,i)=>[s.round,i]))
  const rows = matches.filter(m=>Number(m.round)>2)
  const warnings = [], seen = new Set(), alliances = new Map(), normalized = []
  for (const m of rows) {
    if (!m.key || seen.has(m.key)) { warnings.push('Duplicate or missing official match identity was excluded.'); continue }
    seen.add(m.key)
    const red = Array.isArray(m.red) ? [...m.red] : [], blue = Array.isArray(m.blue) ? [...m.blue] : []
    const complete = Boolean(m.completed) && [m.redScore,m.blueScore].every(n=>Number.isFinite(n)&&n>=0)
    const valid = red.length===2 && blue.length===2 && new Set([...red,...blue]).size===4
    if (!valid) warnings.push(`Incomplete or unsupported alliance composition in ${m.key}; no missing team was invented.`)
    for (const side of [red,blue]) if (side.length===2 && new Set(side).size===2) {
      const id=[...side].sort().join('+')
      if(!alliances.has(id)) alliances.set(id,{id,teams:[...side].sort(),seed:null,source:'published elimination match composition'})
    }
    normalized.push({key:m.key,round:Number(m.round),instance:m.instance??null,matchnum:m.matchnum??null,scheduled:m.scheduled??null,field:m.field??null,red,blue,
      completed:complete,redScore:complete?m.redScore:null,blueScore:complete?m.blueScore:null,
      result:complete?(m.redScore===m.blueScore?'tie':m.redScore>m.blueScore?'red':'blue'):null,compositionKnown:valid})
  }
  normalized.sort((a,b)=>(known.get(a.round)??99)-(known.get(b.round)??99)||(a.instance??0)-(b.instance??0)||(a.matchnum??0)-(b.matchnum??0)||a.key.localeCompare(b.key))
  const rounds=[...stages,...[...new Set(normalized.filter(m=>!known.has(m.round)).map(m=>m.round))].sort((a,b)=>a-b).map(round=>({round,label:`Published round ${round} (format unverified)`}))]
    .map(s=>({...s,matches:normalized.filter(m=>m.round===s.round)})).filter(s=>s.matches.length)
  return {source:'official event match archive',rounds,alliances:[...alliances.values()],warnings:[...new Set(warnings)],seedsKnown:false,
    coverage:'Published matches only; later rounds and byes may be unpublished. A match result does not establish a series winner or tournament champion.'}
}
