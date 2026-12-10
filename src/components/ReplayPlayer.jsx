import React, { useEffect, useRef, useState } from 'react'
import { approvedVideo, positionAt, replayLabel } from '../../shared/replay.js'
import { Btn, Note } from './ui.jsx'
export default function ReplayPlayer({ replay, localVideo = null, onObserve = null }) {
  const [time, setTime] = useState(0), [playing, setPlaying] = useState(false), [speed, setSpeed] = useState(1), [selected, setSelected] = useState('all'), [trails, setTrails] = useState(true), [heat, setHeat] = useState(false)
  const video = useRef(null)
  useEffect(() => { setPlaying(false); setTime(0) }, [replay.durationSeconds])
  useEffect(() => {
    if (!playing) return undefined
    let frame, previous = performance.now()
    const tick = now => { const delta = (now - previous) / 1000 * speed; previous = now; setTime(t => { if (t + delta >= replay.durationSeconds) { setPlaying(false); return replay.durationSeconds } return t + delta }); frame = requestAnimationFrame(tick) }
    frame = requestAnimationFrame(tick); return () => cancelAnimationFrame(frame)
  }, [playing, speed, replay.durationSeconds])
  const robots = replay.robots.filter(r => selected === 'all' || r.id === selected)
  const sx = x => 30 + x / replay.field.width * 540, sy = y => 570 - y / replay.field.height * 540
  const external = replay.source.videoUrl ? approvedVideo(replay.source.videoUrl) : null
  const [recording, setRecording] = useState(false)
  const observe = event => {
    if (!recording || !onObserve) return
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(event.currentTarget.getScreenCTM().inverse())
    if (p.x < 30 || p.x > 570 || p.y < 30 || p.y > 570) return
    setPlaying(false)
    onObserve({ t: Number(time.toFixed(3)), x: (p.x - 30) / 540 * replay.field.width, y: (570 - p.y) / 540 * replay.field.height })
  }
  return <div>
    <Note tone={replay.source.kind === 'simulated' ? 'warn' : undefined}>{replayLabel(replay)}. Missing positions remain unknown. Interpolation is limited to gaps of one second.</Note>
    <p className="tiny dim">Season {replay.seasonId || 'unscoped'} · rules {replay.rulesVersion} · field definition {replay.gameDefinitionVersion} · {replay.field.width} × {replay.field.height} {replay.field.units}. Imported field geometry is not certified by this renderer.</p>
    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
      <Btn onClick={() => setPlaying(p => !p)}>{playing ? 'Pause replay' : 'Play replay'}</Btn>
      <Btn onClick={() => { setPlaying(false); setTime(0) }}>Restart replay</Btn>
      <select aria-label="Replay speed" value={speed} onChange={e => setSpeed(Number(e.target.value))}>{[0.25, 0.5, 1, 2, 4].map(s => <option key={s} value={s}>{s}×</option>)}</select>
      <select aria-label="Replay robot selection" value={selected} onChange={e => setSelected(e.target.value)}><option value="all">All robots</option>{replay.robots.map(r => <option key={r.id} value={r.id}>{r.team || r.id}</option>)}</select>
      <label><input type="checkbox" checked={trails} onChange={e => setTrails(e.target.checked)} /> Observed trails</label>
      <label><input type="checkbox" checked={heat} onChange={e => setHeat(e.target.checked)} /> Sample density</label>
    </div>
    {onObserve && <p><Btn aria-pressed={recording} onClick={() => { setPlaying(false); setRecording(r => !r) }}>{recording ? 'Finish placing positions' : 'Place a robot on the field'}</Btn><span className="tiny dim"> {recording ? 'Choose the robot below, set the replay time, then tap its observed location. Numeric entry is also available.' : 'Record a position with a tap.'}</span></p>}
    <svg viewBox="0 0 600 600" style={{ width: '100%', maxWidth: 520, display: 'block', margin: 'auto', cursor: recording ? 'crosshair' : undefined }} role="img" aria-label="Replay coordinate frame with known robot positions" onClick={observe}>
      <rect x="30" y="30" width="540" height="540" fill="var(--bg)" stroke="currentColor" />
      {robots.map(robot => {
        const points = robot.positions.filter(p => p.x != null && p.t <= time), current = positionAt(robot.positions, time)
        const recent = robot.positions.filter(p => p.t <= time).slice(-256)
        const path = recent.slice(1).map((p, i) => { const before = recent[i]; return p.x != null && before.x != null && p.t - before.t <= 1 ? `M${sx(before.x)},${sy(before.y)} L${sx(p.x)},${sy(p.y)}` : '' }).join(' ')
        return <g key={robot.id}>
          {heat && points.filter((_, i) => i % Math.max(1, Math.ceil(points.length / Math.max(1, 500 / robots.length))) === 0).map((p, i) => <circle key={i} cx={sx(p.x)} cy={sy(p.y)} r="12" fill={`var(--${robot.alliance})`} opacity="0.04" />)}
          {trails && <path d={path} fill="none" stroke={`var(--${robot.alliance})`} opacity="0.4" />}
          {current && <g><circle cx={sx(current.x)} cy={sy(current.y)} r="13" fill={`var(--${robot.alliance})`} /><text x={sx(current.x)} y={sy(current.y) - 18} textAnchor="middle" fill="currentColor" fontSize="12">{robot.team || robot.id}{current.interpolated ? ' ~' : ''}</text></g>}
        </g>
      })}
    </svg>
    <p className="tiny dim">{robots.map(r => `${r.team || r.id}: ${positionAt(r.positions, time) ? 'known/interpolated' : 'unknown at this time'}`).join(' · ')}</p>
    {trails && <p className="tiny dim">Trails show up to the latest 256 samples per robot; gaps remain disconnected.</p>}
    {heat && <p className="tiny dim">Sample density is not normalized for sampling frequency or observation duration.</p>}
    <input type="range" aria-label="Replay timeline" min="0" max={replay.durationSeconds} step="0.05" value={time} onChange={e => { setPlaying(false); setTime(Number(e.target.value)); if (video.current) video.current.currentTime = Math.max(0, Number(e.target.value) + (replay.source.videoOffsetSeconds || 0)) }} style={{ width: '100%' }} />
    <p className="tiny">{time.toFixed(1)} / {replay.durationSeconds} s · {(replay.phases || []).filter(p => p.start <= time).at(-1)?.label || 'Phase not supplied'}</p>
    {(replay.events || []).filter(e => Math.abs(e.t - time) < 0.5).map((e, i) => <p key={i} className="tiny">{e.type} · {e.robotId || 'field'} · {e.t}s</p>)}
    {localVideo && <video ref={video} controls preload="metadata" src={localVideo} style={{ width: '100%' }} onTimeUpdate={e => { setPlaying(false); setTime(Math.max(0, Math.min(replay.durationSeconds, e.currentTarget.currentTime - (replay.source.videoOffsetSeconds || 0)))) }} />}
    {external && <div><a href={`${external.url}&t=${Math.max(0, Math.floor(time + (replay.source.videoOffsetSeconds || 0)))}`} target="_blank" rel="noreferrer">Open source video at selected time</a><details><summary>Load authorized embedded source</summary><iframe title="Replay source video" loading="lazy" src={external.embed} allowFullScreen style={{ width: '100%', aspectRatio: '16 / 9', border: 0 }} /></details><p className="tiny dim">External player timing is independent; the timestamp link applies the supplied offset. No scheduled-time match start is assumed.</p></div>}
  </div>
}
