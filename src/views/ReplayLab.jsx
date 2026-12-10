import React, { useEffect, useState } from 'react'
import { useWorkspace } from '../access/workspace.js'
import { endpoints, jpost, useApi } from '../api.js'
import { PRIORS } from '../strategy/capabilities.js'
import { validateReplay } from '../../shared/replay.js'
import ReplayPlayer from '../components/ReplayPlayer.jsx'
import RecordingFinder from '../components/RecordingFinder.jsx'
import { Card, Btn, Field, Note } from '../components/ui.jsx'

export default function ReplayLab({ sku, matchKey, seasonId, capabilityAdapter = false }) {
  const history = useWorkspace('replays', sku, seasonId)
  const { data: event } = useApi(sku ? endpoints.matches(sku) : null)
  const [replay, setReplay] = useState(null), [original, setOriginal] = useState(null)
  const [title, setTitle] = useState('Match review'), [error, setError] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false)
  const [video, setVideo] = useState(null), [duration, setDuration] = useState(''), [teamInput, setTeamInput] = useState(''), [selectedMatch, setSelectedMatch] = useState(matchKey || '')
  const [annotation, setAnnotation] = useState({ robot: '', t: '', x: '', y: '', unknown: false }), [sourceUrl, setSourceUrl] = useState('')
  const [evidence, setEvidence] = useState({ metric: 'cycleSeconds', start: '', end: '', outcome: '1', revision: 'current', observedAt: '' })
  const [playbackKey, setPlaybackKey] = useState(0)
  const archivedMatch = replay?.matchKey ? event?.matches?.find(m => m.key === replay.matchKey) : null
  useEffect(() => () => { if (video) URL.revokeObjectURL(video) }, [video])
  const accept = (value, record = null) => {
    const parsed = validateReplay(value)
    const parsedSeason = parsed.seasonId == null ? null : String(parsed.seasonId).replace(/^V5RC:/, '')
    if (parsedSeason !== (seasonId == null ? null : String(seasonId))) throw new Error('Select the replay’s season before importing it.')
    if (sku && parsed.eventSku !== sku) throw new Error('Replay belongs to a different event. Open that event or import without an event selected.')
    setReplay(parsed); setPlaybackKey(key => key+1); setOriginal(record); setError(''); setMessage(''); setVideo(null); setAnnotation(a => ({ ...a, robot: parsed.robots[0]?.id || '' }))
  }
  const attempt = action => { try { action(); setError('') } catch (e) { setError(e.message) } }
  const exportReplay = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(replay, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a'); link.href = url; link.download = 'override-lab-replay.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const createDraft = () => attempt(() => {
    const match = event?.matches?.find(m => m.key === selectedMatch)
    const robots = match ? [...(match.red || []).map(team => ({ team, alliance: 'red' })), ...(match.blue || []).map(team => ({ team, alliance: 'blue' }))] : teamInput.split(',').map(t => t.trim().toUpperCase()).filter(Boolean).map((team, i) => ({ team, alliance: i < 2 ? 'red' : 'blue' }))
    if (!robots.length || robots.length > (match ? 6 : 4) || new Set(robots.map(r => r.team)).size !== robots.length) throw new Error('Choose a match or enter up to four distinct teams (two red first, then blue).')
    accept({ formatVersion: 1, seasonId: seasonId == null ? null : String(seasonId), ...(sku ? { eventSku: sku } : {}), ...(match ? { matchKey: match.key } : {}), durationSeconds: Number(duration), field: { width: 1, height: 1, units: 'normalized' }, rulesVersion: 'unverified', gameDefinitionVersion: 'manual-normalized-v1', source: { kind: 'manual', reviewed: false, ...(sourceUrl.trim() ? { videoUrl: sourceUrl.trim() } : {}) }, robots: robots.map((r, i) => ({ ...r, id: `robot-${i + 1}`, positions: [] })), events: [], phases: [] })
  })
  const addPoint = () => attempt(() => {
    if (replay.source.kind === 'simulated' || replay.source.kind === 'actual-video') throw new Error('Import a manual or observed replay to annotate positions.')
    if (!annotation.robot || annotation.t === '' || (!annotation.unknown && (annotation.x === '' || annotation.y === ''))) throw new Error('Supply a robot, timestamp and coordinates, or mark the position unknown.')
    const point = { t: Number(annotation.t), x: annotation.unknown ? null : Number(annotation.x), y: annotation.unknown ? null : Number(annotation.y), confidence: null }
    const next = { ...replay, source: { ...replay.source, reviewed: false }, robots: replay.robots.map(r => r.id === annotation.robot ? { ...r, positions: [...r.positions.filter(p => p.t !== point.t), point].sort((a, b) => a.t - b.t) } : r) }
    setReplay(validateReplay(next)); setMessage('Observation added locally. Save a revision to share it with your team.')
  })
  const addEvidence = () => attempt(() => {
    if (!capabilityAdapter || !['manual', 'observed', 'telemetry'].includes(replay.source.kind)) throw new Error('A supported adapter and real observed source are required.')
    const start = Number(evidence.start), end = Number(evidence.end), prior = PRIORS[evidence.metric]
    if (evidence.start === '' || evidence.end === '' || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start || end > replay.durationSeconds || !evidence.observedAt || !Number.isFinite(Date.parse(evidence.observedAt)) || Date.parse(evidence.observedAt) > Date.now() + 60000 || !annotation.robot || !evidence.revision.trim()) throw new Error('Supply an observed interval, robot, build revision and non-future observation date.')
    const value = prior.family === 'beta' ? Number(evidence.outcome) : end - start
    if (prior.family !== 'beta' && (value <= 0 || value > 120)) throw new Error('Measured durations must be greater than zero and at most 120 seconds.')
    const marker = { type: 'capability-observation', observationId: crypto.randomUUID(), robotId: annotation.robot, t: end, metric: evidence.metric, value, revision: evidence.revision.trim(), startSeconds: start, endSeconds: end, observedAt: new Date(evidence.observedAt).toISOString() }
    setReplay(validateReplay({ ...replay, source: { ...replay.source, reviewed: false }, events: [...(replay.events || []), marker] })); setMessage('Capability evidence added locally. Review and save a revision before promoting it.')
  })
  return <div className="replay-lab">
    {sku && <RecordingFinder key={sku} sku={sku} matchKey={matchKey} />}
    <Card title="Match Replay" subtitle="Private observations and portable replay files">
      <Note>Import telemetry or observations, review authorized footage, or annotate positions manually. No reconstruction is inferred from alliance scores. Local video stays on this device.</Note>
      <Field label="Import replay JSON"><input type="file" accept="application/json,.json" onChange={async e => { const file = e.target.files?.[0]; if (!file) return; try { if (file.size > 2 * 1024 * 1024) throw new Error('Replay files must be at most 2 MiB.'); accept(JSON.parse(await file.text())) } catch (err) { setError(err.message) } e.target.value = '' }} /></Field>
      <details><summary>Start a manual observation</summary>
        <div className="brief-grid">
          <Field label="Match to observe"><select value={selectedMatch} onChange={e => setSelectedMatch(e.target.value)}><option value="">Enter teams manually</option>{(event?.matches || []).map(m => <option key={m.key} value={m.key}>{m.roundLabel} {m.matchnum}</option>)}</select></Field>
          {!selectedMatch && <Field label="Teams (red first, comma separated)"><input value={teamInput} onChange={e => setTeamInput(e.target.value)} maxLength={80} /></Field>}
          <Field label="Observed match duration (seconds)"><input type="number" min="0.1" max="3600" step="0.1" value={duration} onChange={e => setDuration(e.target.value)} /></Field>
          <Field label="Authorized YouTube source (optional)"><input value={sourceUrl} onChange={e => setSourceUrl(e.target.value)} /></Field>
        </div>
        <p className="tiny dim">Coordinates run from 0 to 1 on each axis, with origin at bottom left. Supply observed duration; game timing and field assets are not assumed.</p>
        <Btn onClick={createDraft}>Create empty observation</Btn>
      </details>
      {(error || history.error) && <Note tone="warn">{error || history.error}</Note>}
      {message && <p role="status">{message}</p>}
    </Card>
    {replay && <Card title="Replay review">
      {archivedMatch && <p>Archived match result: {archivedMatch.redScore ?? '—'} red · {archivedMatch.blueScore ?? '—'} blue. Imported observations do not change the archived result.</p>}
      {replay.officialResult && <Note tone="warn">This file includes a user-supplied result. It is unverified and is not used for scoring or ratings.</Note>}
      <ReplayPlayer key={playbackKey} replay={replay} localVideo={video} onObserve={['manual','observed','telemetry'].includes(replay.source.kind) ? point => attempt(() => {
        if (!annotation.robot) throw new Error('Select the robot to observe.')
        setReplay(validateReplay({ ...replay, source: { ...replay.source, reviewed: false }, robots: replay.robots.map(robot => robot.id === annotation.robot ? { ...robot, positions: [...robot.positions.filter(p => p.t !== point.t), { ...point, confidence: null }].sort((a,b) => a.t-b.t) } : robot) }))
        setAnnotation(a => ({ ...a, ...Object.fromEntries(Object.entries(point).map(([key,value]) => [key,String(value)])) })); setMessage('Position recorded. Save a revision when finished.')
      }) : null} />
      <Field label="Robot to place on the field"><select value={annotation.robot} onChange={e => setAnnotation(a => ({ ...a, robot:e.target.value }))}>{replay.robots.map(r => <option key={r.id} value={r.id}>{r.team || r.id}</option>)}</select></Field>
      <Field label="Open a local video you own or may review"><input type="file" accept="video/*" onChange={e => { const file = e.target.files?.[0]; if (file) setVideo(URL.createObjectURL(file)); e.target.value = '' }} /></Field>
      <details><summary>Add a position observation</summary>
        <div className="brief-grid">
          <Field label="Observed replay robot"><select value={annotation.robot} onChange={e => setAnnotation(a => ({ ...a, robot: e.target.value }))}>{replay.robots.map(r => <option key={r.id} value={r.id}>{r.team || r.id}</option>)}</select></Field>
          {['t', 'x', 'y'].map(key => <Field key={key} label={key === 't' ? 'Observation time (seconds)' : `Observed ${key}`}><input type="number" step="any" disabled={key !== 't' && annotation.unknown} value={annotation[key]} onChange={e => setAnnotation(a => ({ ...a, [key]: e.target.value }))} /></Field>)}
        </div>
        <label><input type="checkbox" checked={annotation.unknown} onChange={e => setAnnotation(a => ({ ...a, unknown: e.target.checked }))} /> Position is unknown at this timestamp</label>
        <p><Btn onClick={addPoint}>Add observation</Btn></p>
      </details>
      <details><summary>Reviewed capability evidence</summary>
        <Note>Only measured real observations can update the private experimental strategy model. Review source footage and robot identity. Simulation output cannot train capability estimates.</Note>
        {!capabilityAdapter ? <p>Capability promotion is pending a supported game adapter for this season.</p> : <>
          <div className="brief-grid">
            <Field label="Capability observation robot"><select value={annotation.robot} onChange={e => setAnnotation(a => ({ ...a, robot: e.target.value }))}>{replay.robots.map(r => <option key={r.id} value={r.id}>{r.team || r.id}</option>)}</select></Field>
            <Field label="Capability metric"><select value={evidence.metric} onChange={e => setEvidence(v => ({ ...v, metric: e.target.value }))}>{Object.keys(PRIORS).map(metric => <option key={metric}>{metric}</option>)}</select></Field>
            <Field label="Attempt starts at (seconds)"><input type="number" step="any" value={evidence.start} onChange={e => setEvidence(v => ({ ...v, start: e.target.value }))} /></Field>
            <Field label="Attempt ends at (seconds)"><input type="number" step="any" value={evidence.end} onChange={e => setEvidence(v => ({ ...v, end: e.target.value }))} /></Field>
            {PRIORS[evidence.metric].family === 'beta' && <Field label="Observed attempt outcome"><select value={evidence.outcome} onChange={e => setEvidence(v => ({ ...v, outcome: e.target.value }))}><option value="1">Occurred / successful (1)</option><option value="0">Did not occur / failed (0)</option></select></Field>}
            <Field label="Observed robot build revision"><input maxLength={80} value={evidence.revision} onChange={e => setEvidence(v => ({ ...v, revision: e.target.value }))} /></Field>
            <Field label="Observation date and time"><input type="datetime-local" value={evidence.observedAt} onChange={e => setEvidence(v => ({ ...v, observedAt: e.target.value }))} /></Field>
          </div>
          <Btn onClick={addEvidence}>Add measured capability</Btn>
        </>}
        {(replay.events || []).filter(event => event.type === 'capability-observation').map((event, index) => <p key={event.observationId || index} className="tiny">{event.robotId} · {event.metric}: {event.value} · build {event.revision} · {event.startSeconds}–{event.endSeconds}s <Btn size="sm" onClick={() => setReplay(r => ({ ...r, source: { ...r.source, reviewed: false }, events: r.events.filter(marker => marker !== event) }))}>Remove evidence</Btn></p>)}
      </details>
      <Field label="Private replay title"><input value={title} maxLength={160} onChange={e => setTitle(e.target.value)} /></Field>
      {replay.source.kind !== 'simulated' && <label><input type="checkbox" checked={replay.source.reviewed === true} onChange={e => setReplay(r => ({ ...r, source: { ...r.source, reviewed: e.target.checked } }))} /> Our team reviewed these observations; this does not certify scoring.</label>}
      <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginTop: 12 }}><Btn disabled={busy || history.loading} onClick={async () => { setBusy(true); setError(''); try { const saved = await history.add({ title, replay, correctionOf: original?.id || null }); setOriginal(saved); if (saved.replay) setReplay(saved.replay); setMessage('Replay revision saved privately to your team workspace.') } catch (e) { setError(e.message) } finally { setBusy(false) } }}>{busy ? 'Saving…' : 'Save replay revision'}</Btn><Btn onClick={exportReplay}>Export replay JSON</Btn>
        {capabilityAdapter && <Btn disabled={busy || original?.review?.status !== 'team-reviewed' || JSON.stringify(original?.replay) !== JSON.stringify(replay)} onClick={async () => { setBusy(true); setError(''); try { const result = await jpost(`/api/workspace/replays/${encodeURIComponent(original.id)}/promote`, {}); setMessage(`${result.created} reviewed capability observations promoted; ${result.superseded} earlier observations superseded. No official scoring was changed.`) } catch (e) { setError(e.message) } finally { setBusy(false) } }}>Promote saved reviewed evidence</Btn>}
      </div>
      {original && <p className="tiny dim">Revision follows {original.id}. Earlier observations remain preserved.</p>}
    </Card>}
    <Card title="Saved private replays">
      {history.loading ? <p role="status">Loading private replays…</p> : !history.records.length ? <p className="dim">No replays saved for this season and event.</p> : history.records.map(record => <div key={record.id} className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 8 }}><Btn onClick={() => attempt(() => { accept(record.replay, record); setTitle(record.title || 'Match review') })}>{record.title || 'Replay'} · {record.createdAt?.slice(0, 10)}</Btn><span className="tiny dim">{record.replay?.source?.kind} · {record.review?.status || 'unreviewed'}{record.correctionOf ? ' · correction' : ''}</span></div>)}
    </Card>
  </div>
}
