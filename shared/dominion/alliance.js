// Evidence-only coordination. Alliance scores never establish a robot's actions or routes.
export const BRIEFING_VERSION = 'dominion-briefing-1'
const text = (v, max = 300) => String(v || '').trim().slice(0,max)
const sources = ['user-confirmed', 'direct-scouting', 'reviewed-replay']
export function identifyAlliance(matches, team, key = null) {
  const mine = matches.filter(m => [...m.red,...m.blue].includes(team))
  const stage = {2:0,6:1,3:2,4:3,5:4,15:4}
  const order = (a,b) => { const x=Date.parse(a.scheduled||''),y=Date.parse(b.scheduled||''); return (Number.isFinite(x)&&Number.isFinite(y)?x-y:0) || (stage[a.round]??9)-(stage[b.round]??9) || a.matchnum-b.matchnum }
  const ordered=[...mine].sort(order)
  const match = key ? mine.find(m => m.key === key) : ordered.filter(m => !m.completed && !m.scored)[0] || ordered.at(-1)
  if (!match) return null
  const side = match.red.includes(team) ? 'red' : 'blue'
  return { match, side, alliance: match[side], partners: match[side].filter(t => t !== team), opponents: match[side === 'red' ? 'blue' : 'red'] }
}
export function validateCapability(input, now = Date.now()) {
  if (!input || !/^[0-9]{1,5}[A-Z]?$/.test(input.team || '') || !text(input.revision,80) || !sources.includes(input.source) || !Number.isFinite(Date.parse(input.at)) || Date.parse(input.at) > now + 60000) throw new Error('Capability needs a valid team, revision, evidence source and nonfuture timestamp')
  if (!Array.isArray(input.actions) || input.actions.length > 16) throw new Error('At most 16 confirmed actions per robot')
  const ids = new Set()
  const actions = input.actions.map(a => {
    if (typeof a.id !== 'string' || !text(a.id,80) || ids.has(text(a.id,80)) || !text(a.label,80) || a.confirmed !== true) throw new Error('Only distinct explicitly confirmed actions can be assigned')
    ids.add(text(a.id,80))
    return { id: text(a.id,80), label: text(a.label,80), confirmed: true, role: text(a.role,80), zone: text(a.zone,80).toLowerCase(), backup: a.backup === true }
  })
  const auto = input.auto || {}
  if (!Array.isArray(auto.occupancy || []) || (auto.occupancy || []).length > 64) throw new Error('Invalid autonomous occupancy')
  const occupancy = (auto.occupancy || []).map(o => {
    if (!text(o.zone,80) || !Number.isFinite(o.from) || !Number.isFinite(o.to) || o.from < 0 || o.to <= o.from || o.to > 120) throw new Error('Autonomous occupancy needs a zone and valid time interval')
    return { zone: text(o.zone,80).toLowerCase(), resource: text(o.resource,80).toLowerCase(), from: o.from, to: o.to }
  })
  if (auto.confirmed !== true && (occupancy.length || auto.start)) throw new Error('Confirm autonomous evidence before recording a path or start')
  return { team: input.team, revision: text(input.revision,80), source: input.source, at: input.at, reference: text(input.reference,300), actions,
    auto: { confirmed: auto.confirmed === true, routine: text(auto.routine,80), start: text(auto.start,80).toLowerCase(), occupancy }, limitations: text(input.limitations,500) }
}
export function assessAlliance(context, capabilities = [], assignments = []) {
  if (!context || context.alliance.length !== 2) throw new Error('A two-robot alliance is required for coordination analysis')
  const profiles = context.alliance.map(t => capabilities.filter(c => c.team === t).sort((a,b) => Date.parse(b.at)-Date.parse(a.at))[0] || null)
  const conflicts = [], questions = [], evidence = [], suggestions = []
  profiles.forEach((p,i) => {
    const t = context.alliance[i]
    if (!p || !p.actions.length) questions.push({ team: t, topic: 'capabilities', question: `Which scoring and recovery actions can ${t} reliably perform with its current robot revision?` })
    if (!p?.auto.confirmed) questions.push({ team: t, topic: 'autonomous', question: `What confirmed autonomous routine, starting position and backup can ${t} use?` })
    else if (!p.auto.start || !p.auto.occupancy.length) questions.push({ team: t, topic: 'path', question: `Confirm ${t}'s autonomous start, timed route and shared resources; overlap is unknown.` })
    if (p) evidence.push({ team:t, revision:p.revision, source:p.source, at:p.at, reference:p.reference, limitations:p.limitations })
    questions.push({ team:t, topic:'readiness', question:`Has ${t}'s robot condition changed since the ${p?.revision || 'last'} observations, and which role does the drive team prefer?` })
  })
  const [a,b] = profiles
  if (a?.auto.confirmed && b?.auto.confirmed) {
    if (a.auto.start && a.auto.start === b.auto.start) conflicts.push({ type:'start', severity:'critical', message:`Both robots report starting position ${a.auto.start}. Agree distinct legal positions.` })
    for (const x of a.auto.occupancy) for (const y of b.auto.occupancy) if (x.from < y.to && y.from < x.to) {
      if (x.zone === y.zone) conflicts.push({ type:'autonomous-overlap', severity:'critical', message:`Both routes occupy ${x.zone} during ${Math.max(x.from,y.from)}–${Math.min(x.to,y.to)} s. Review timing or a confirmed backup.` })
      if (x.resource && x.resource === y.resource) conflicts.push({ type:'resource', severity:'warning', message:`Both routines use ${x.resource} in overlapping time windows.` })
    }
  }
  const assigned = new Set()
  for (const assignment of assignments) {
    if (!context.alliance.includes(assignment.team) || assigned.has(assignment.team)) throw new Error('Assign each alliance robot once')
    assigned.add(assignment.team)
    const p = profiles.find(p => p?.team === assignment.team), action = p?.actions.find(a => a.id === assignment.action)
    if (!action) throw new Error(`Action for ${assignment.team} is not supported by confirmed capability evidence`)
    if ((assignment.confirmed || assignment.locked) && (assignment.revision !== p.revision || assignment.evidenceAt !== p.at)) throw new Error(`Reconfirm ${assignment.team}'s responsibility against the current robot revision and capability evidence`)
    if (assignment.confirmed !== true) questions.push({ team: assignment.team, topic:'agreement', question:`Confirm ${assignment.team}'s proposed responsibility: ${action.label}.` })
  }
  if (assignments.length === 2) {
    const actions = assignments.map(x => profiles.find(p => p?.team === x.team).actions.find(a => a.id === x.action))
    if (actions[0].zone && actions[0].zone === actions[1].zone) conflicts.push({ type:'field-zone', severity:'warning', message:`Both primary responsibilities use ${actions[0].zone}; agree access order and escape space.` })
  }
  // Enumerate feasible combinations; prefer disjoint confirmed zones. No invented skill score.
  if (a && b) for (const x of a.actions) for (const y of b.actions) {
    if (assignments.some(lock => lock.locked && (lock.team === a.team ? lock.action !== x.id : lock.team === b.team && lock.action !== y.id))) continue
    suggestions.push({ assignments:[{team:a.team,action:x.id},{team:b.team,action:y.id}], overlap: Boolean(x.zone && x.zone===y.zone), explanation: x.zone && y.zone && x.zone !== y.zone ? 'Confirmed actions use different zones; execution quality remains unknown.' : 'Confirm resource access and timing before agreeing to these actions.' })
  }
  suggestions.sort((x,y) => Number(x.overlap)-Number(y.overlap))
  return { profiles, evidence, conflicts, questions, suggestions: suggestions.slice(0,8), coverage: { robotsWithActions: profiles.filter(p => p?.actions.length).length, robotsWithTimedAuto: profiles.filter(p => p?.auto.confirmed && p.auto.start && p.auto.occupancy.length).length },
    factors: [ { label:'Scoring complementarity', status: a?.actions.length && b?.actions.length ? 'confirmed action options; performance comparison unavailable' : 'unknown' }, { label:'Autonomous compatibility', status: profiles.every(p => p?.auto.confirmed && p.auto.start && p.auto.occupancy.length) ? conflicts.some(c => ['start','autonomous-overlap','resource'].includes(c.type)) ? 'conflict detected' : 'no overlap in recorded windows; incomplete paths can miss conflicts' : 'unknown' }, { label:'Reliability and recovery', status:'Use reviewed performance observations; no reliability inference from alliance scores' } ] }
}
export function buildBriefing(context, capabilities, plan = {}) {
  const assignments = plan.assignments || [], assessment = assessAlliance(context,capabilities,assignments)
  const responsibilities = assignments.map(a => {
    const p = assessment.profiles.find(p => p?.team===a.team), action = p.actions.find(x => x.id===a.action)
    return { team:a.team, action:action.label, zone:action.zone || 'unconfirmed', confirmed:a.confirmed===true, locked:a.locked===true, evidence:{source:p.source,at:p.at,revision:p.revision} }
  })
  const contingencies = []
  for (const p of assessment.profiles.filter(Boolean)) {
    const primary = assignments.find(a => a.team === p.team)?.action
    const backup = p.actions.find(a => a.backup && a.id !== primary)
    if (backup) contingencies.push(`If ${p.team}'s primary action becomes unavailable, use its confirmed backup: ${backup.label}${backup.zone ? ` in ${backup.zone}` : ''}.`)
  }
  if (assessment.profiles.some(p => !p?.auto.confirmed)) contingencies.push('If a routine cannot be confirmed before queueing, agree a legal noninterfering start with the partner; no backup routine is assumed.')
  const own = assessment.profiles[0], confirmedActions = own?.actions.map(a=>a.label).join(', ')
  return { version:BRIEFING_VERSION, eventSku:context.sku || null, matchKey:context.match.key, matchNumber:context.match.matchnum, scheduled:context.match.scheduled || null, alliance:context.side, teams:context.alliance,
    objective:text(plan.objective,200) || 'Agree a feasible shared objective before queueing.', responsibilities,
    autonomous:assessment.profiles.map((p,i)=>({ team:context.alliance[i], status:p?.auto.confirmed ? 'reported confirmed' : 'unknown', routine:p?.auto.routine || 'unknown', start:p?.auto.start || 'unknown' })),
    signals:text(plan.signals,200), endgame:text(plan.endgame,200), contingencies:contingencies.slice(0,3), questions:assessment.questions, conflicts:assessment.conflicts, evidence:assessment.evidence,
    opener:`We are ${context.alliance[0]}. ${confirmedActions ? `Our confirmed actions are ${confirmedActions}.` : 'Let’s confirm what each robot can do today.'} What autonomous position do you prefer, and how should we divide responsibilities? Let’s agree a shared objective and a backup.`,
    privateNotes:text(plan.privateNotes,2000), postMatch:null }
}
export const SHARE_FIELDS = ['objective','responsibilities','autonomous','signals','endgame','contingencies']
export function shareableBriefing(briefing, fields) {
  if (!Array.isArray(fields) || fields.length === 0 || new Set(fields).size !== fields.length || fields.some(f => !SHARE_FIELDS.includes(f))) throw new Error('Explicitly select approved coordination fields')
  const out = { eventSku:briefing.eventSku, matchNumber:briefing.matchNumber, alliance:briefing.alliance, teams:briefing.teams }
  for (const field of fields) {
    if (field==='responsibilities') out[field]=(briefing.responsibilities || []).filter(r=>r.confirmed).map(({team,action,zone})=>({team,action,zone}))
    else out[field]=briefing[field]
  }
  return out
}
export function validateReview(review, briefing) {
  if (!review || !text(review.observation,2000) || !sources.includes(review.source) || !Number.isFinite(Date.parse(review.at)) || Date.parse(review.at)>Date.now()+60000) throw new Error('A factual observation, provenance and nonfuture timestamp are required')
  return { briefingId:briefing.id, matchKey:briefing.matchKey, observation:text(review.observation,2000), source:review.source, at:review.at, reference:text(review.reference,300), assessment:'Team-reviewed observation; intent is not inferred from result' }
}
