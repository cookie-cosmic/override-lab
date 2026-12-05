import React, { useEffect, useState } from 'react'
import { useWorkspace } from '../access/workspace.js'
import { endpoints, useApi } from '../api.js'
import { validateReplay } from '../../shared/replay.js'
import ReplayPlayer from '../components/ReplayPlayer.jsx'
import RecordingFinder from '../components/RecordingFinder.jsx'
import { Card, Btn, Field, Note } from '../components/ui.jsx'

export default function ReplayLab({ sku, matchKey, seasonId }) {
  const history = useWorkspace('replays', sku, seasonId)
  const { data: event } = useApi(sku ? endpoints.matches(sku) : null)
  const [replay, setReplay] = useState(null), [original, setOriginal] = useState(null)
  const [title, setTitle] = useState('Match review'), [error, setError] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false)
  const [video, setVideo] = useState(null), [duration, setDuration] = useState(''), [teamInput, setTeamInput] = useState(''), [selectedMatch, setSelectedMatch] = useState(matchKey || '')
  const [annotation, setAnnotation] = useState({ robot: '', t: '', x: '', y: '', unknown: false }), [sourceUrl, setSourceUrl] = useState('')
  const archivedMatch = replay?.matchKey ? event?.matches?.find(m => m.key === replay.matchKey) : null
  useEffect(() => () => { if (video) URL.revokeObjectURL(video) }, [video])
  const accept = (value, record = null) => {
    const parsed = validateReplay(value)
    const parsedSeason = parsed.seasonId == null ? null : String(parsed.seasonId).replace(/^V5RC:/, '')
    if (parsedSeason !== (seasonId == null ? null : String(seasonId))) throw new Error('Select the replay’s season before importing it.')
    if (sku && parsed.eventSku !== sku) throw new Error('Replay belongs to a different event. Open that event or import without an event selected.')
    setReplay(parsed); setOriginal(record); setError(''); setMessage(''); setVideo(null); setAnnotation(a => ({ ...a, robot: parsed.robots[0]?.id || '' }))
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
      <ReplayPlayer replay={replay} localVideo={video} />
      <Field label="Open a local video you own or may review"><input type="file" accept="video/*" onChange={e => { const file = e.target.files?.[0]; if (file) setVideo(URL.createObjectURL(file)); e.target.value = '' }} /></Field>
      <details><summary>Add a position observation</summary>
        <div className="brief-grid">
          <Field label="Observed replay robot"><select value={annotation.robot} onChange={e => setAnnotation(a => ({ ...a, robot: e.target.value }))}>{replay.robots.map(r => <option key={r.id} value={r.id}>{r.team || r.id}</option>)}</select></Field>
          {['t', 'x', 'y'].map(key => <Field key={key} label={key === 't' ? 'Observation time (seconds)' : `Observed ${key}`}><input type="number" step="any" disabled={key !== 't' && annotation.unknown} value={annotation[key]} onChange={e => setAnnotation(a => ({ ...a, [key]: e.target.value }))} /></Field>)}
        </div>
        <label><input type="checkbox" checked={annotation.unknown} onChange={e => setAnnotation(a => ({ ...a, unknown: e.target.checked }))} /> Position is unknown at this timestamp</label>
        <p><Btn onClick={addPoint}>Add observation</Btn></p>
      </details>
      <Field label="Private replay title"><input value={title} maxLength={160} onChange={e => setTitle(e.target.value)} /></Field>
      {replay.source.kind !== 'simulated' && <label><input type="checkbox" checked={replay.source.reviewed === true} onChange={e => setReplay(r => ({ ...r, source: { ...r.source, reviewed: e.target.checked } }))} /> Our team reviewed these observations; this does not certify scoring.</label>}
      <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginTop: 12 }}><Btn disabled={busy || history.loading} onClick={async () => { setBusy(true); setError(''); try { const saved = await history.add({ title, replay, correctionOf: original?.id || null }); setOriginal(saved); setMessage('Replay revision saved privately to your team workspace.') } catch (e) { setError(e.message) } finally { setBusy(false) } }}>{busy ? 'Saving…' : 'Save replay revision'}</Btn><Btn onClick={exportReplay}>Export replay JSON</Btn></div>
      {original && <p className="tiny dim">Revision follows {original.id}. Earlier observations remain preserved.</p>}
    </Card>}
    <Card title="Saved private replays">
      {history.loading ? <p role="status">Loading private replays…</p> : !history.records.length ? <p className="dim">No replays saved for this season and event.</p> : history.records.map(record => <div key={record.id} className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 8 }}><Btn onClick={() => attempt(() => { accept(record.replay, record); setTitle(record.title || 'Match review') })}>{record.title || 'Replay'} · {record.createdAt?.slice(0, 10)}</Btn><span className="tiny dim">{record.replay?.source?.kind} · {record.review?.status || 'unreviewed'}{record.correctionOf ? ' · correction' : ''}</span></div>)}
    </Card>
  </div>
}
