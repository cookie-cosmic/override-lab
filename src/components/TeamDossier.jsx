import React, { useEffect, useRef, useState } from 'react'
import { api, useApi, fmt, pct } from '../api.js'
import { Btn, Card, Field, Note, Stat, Table } from './ui.jsx'
import { Line } from './charts.jsx'
import { navigate } from '../router.js'
import { getSelectedSeason } from '../season/context.js'

function Shape({ dossiers }) {
  const axes = dossiers[0]?.shape || [], n = axes.length, size = 340, c = size / 2, r = 110
  const point = (i, value) => { const angle = i * Math.PI * 2 / n - Math.PI / 2; return [c + r * value / 100 * Math.cos(angle), c + r * value / 100 * Math.sin(angle)] }
  if (!n) return <p>No supported metrics available.</p>
  return <svg viewBox={`0 0 ${size} ${size}`} style={{ width: '100%', maxWidth: 390, display: 'block', margin: 'auto' }} role="img" aria-label="Performance Shape percentiles; missing metrics are gaps, not average values">
    {[25, 50, 75, 100].map(level => <polygon key={level} points={axes.map((a, i) => point(i, level).join(',')).join(' ')} fill="none" stroke="var(--line)" strokeDasharray={level === 50 ? '4 3' : undefined} />)}
    {axes.map((axis, i) => { const end = point(i, 100), label = point(i, 123); return <g key={axis.id}><line x1={c} y1={c} x2={end[0]} y2={end[1]} stroke="var(--line)" /><text x={label[0]} y={label[1]} textAnchor="middle" fill="currentColor" fontSize="10">{axis.label}</text></g> })}
    {dossiers.map((dossier, k) => { const color = ['var(--blue)', 'var(--red)', '#e0bd51', '#7ddbaa', '#b7a0f1', '#65cad3'][k % 6]; return <g key={dossier.team}>
      {dossier.shape.every(a => a.percentile != null) && <polygon points={dossier.shape.map((a, i) => point(i, a.percentile).join(',')).join(' ')} fill={color} fillOpacity="0.08" />}
      {dossier.shape.map((axis, i) => { if (axis.percentile == null) return null; const p = point(i, axis.percentile), next = dossier.shape[(i + 1) % n], end = next?.percentile == null ? null : point((i + 1) % n, next.percentile); return <g key={axis.id}>{end && <line x1={p[0]} y1={p[1]} x2={end[0]} y2={end[1]} stroke={color} strokeWidth="2" />}<circle cx={p[0]} cy={p[1]} r="4" fill={color}><title>{dossier.team} · {axis.label}: {axis.percentile}th percentile; raw {fmt(axis.raw, 2)}; n={axis.cohortSize}</title></circle></g> })}
    </g> })}
  </svg>
}

export default function TeamDossier({ team }) {
  const { data, error, loading, reload } = useApi(team ? `/api/teams/dossier?team=${encodeURIComponent(team)}` : null)
  const [tab, setTab] = useState('shape'), [scope, setScope] = useState('season'), [awardType, setAwardType] = useState(''), [awardEvent, setAwardEvent] = useState('')
  const [view, setView] = useState('percentile'), [numbers, setNumbers] = useState(team || ''), [compared, setCompared] = useState([]), [compareError, setCompareError] = useState(null), [comparing, setComparing] = useState(false)
  const controller = useRef(null)
  useEffect(() => () => controller.current?.abort(), [])
  if (!team) return null
  if (loading && !data) return <Card title="Team intelligence dossier"><p role="status">Reading archived season evidence…</p></Card>
  if (error) return <Card title="Team intelligence dossier"><Note tone="warn">{error}</Note><Btn onClick={reload}>Retry dossier</Btn></Card>
  if (!data) return null
  const all = tab === 'compare' && compared.length ? compared : [data]
  const awards = (data.awards || []).filter(a => (scope === 'lifetime' || a.season === data.season.name) && (!awardType || a.name === awardType) && (!awardEvent || a.sku === awardEvent))
  const selected = numbers.split(/[\s,]+/).map(n => n.trim().toUpperCase()).filter(Boolean)
  const compare = async () => {
    controller.current?.abort(); const job = new AbortController(); controller.current = job
    if (selected.length < 2 || selected.length > 6 || new Set(selected).size !== selected.length || selected.some(n => !/^[0-9]{1,5}[A-Z]?$/.test(n))) { setCompareError('Enter two to six distinct V5RC team numbers.'); return }
    setComparing(true); setCompareError(null)
    try {
      const rows = await Promise.all(selected.map(n => api(`/api/teams/dossier?team=${encodeURIComponent(n)}`, { signal: job.signal })))
      if (!job.signal.aborted) setCompared(rows)
    } catch (e) { if (!job.signal.aborted) setCompareError(e.message) } finally { if (!job.signal.aborted) setComparing(false) }
  }
  const simulate = strategy => {
    const q = new URLSearchParams({ tab: strategy ? 'strategy' : 'match', red: selected.slice(0, 2).join(','), blue: selected.slice(2, 4).join(',') })
    const season = getSelectedSeason(); if (season) q.set('season', season)
    navigate(`simulation?${q}`)
  }
  return <Card title="Team intelligence dossier" subtitle={`${data.season.name} · ${data.team}`}>
    {data.identity && <p><strong>{data.identity.name || team}</strong> · {data.identity.organization || 'Organization unavailable'} · {[data.identity.region, data.identity.country].filter(Boolean).join(', ')} · {data.identity.grade || 'Grade unavailable'}{data.identity.sourceSeason !== data.season.name ? ` (identity from ${data.identity.sourceSeason})` : ''}</p>}
    <Note>{data.coverage.note}</Note>
    {data.stale && <p className="tiny dim">Cached evidence may be stale. Last profile update: {data.updatedAt ? new Date(data.updatedAt).toLocaleString() : 'unavailable'}.</p>}
    {data.highlight && <p><strong>Latest verified achievement:</strong> {data.highlight.text} · {data.highlight.event}</p>}
    <div className="stat-grid"><Stat label="Best archived combined skills" value={fmt(data.skills.combined)} /><Stat label="Driver skills" value={fmt(data.skills.driver)} /><Stat label="Autonomous skills" value={fmt(data.skills.autonomous)} /><Stat label="Verified selected-season awards" value={data.awards.filter(a => a.verified && a.season === data.season.name).length} sub="Imported coverage only" /></div>
    <nav className="tabs" aria-label="Team intelligence dossier sections">{[['shape', 'Performance Shape'], ['awards', 'Trophy Shelf'], ['trends', 'Trends'], ['compare', 'Compare']].map(([id, label]) => <button type="button" key={id} className={`tab ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>{label}</button>)}</nav>
    {(tab === 'shape' || tab === 'compare') && <>
      {tab === 'compare' && <><Field label="Teams to compare (comma separated)"><input aria-label="Teams to compare (comma separated)" value={numbers} onChange={e => { controller.current?.abort(); setComparing(false); setCompared([]); setNumbers(e.target.value); setCompareError(null) }} placeholder={`${team}, partner, opponent`} /></Field><div className="row" style={{ gap: 8, flexWrap: 'wrap' }}><Btn disabled={comparing} onClick={compare}>{comparing ? 'Comparing…' : 'Compare teams'}</Btn><Btn disabled={selected.length !== 4 || new Set(selected).size !== 4 || !compared.length} onClick={() => simulate(false)}>Send four teams to Match Simulation</Btn><Btn disabled={selected.length !== 4 || new Set(selected).size !== 4 || !compared.length} onClick={() => simulate(true)}>Send four teams to Strategy Lab</Btn></div>{compareError && <Note tone="warn">{compareError}</Note>}</>}
      <p className="tiny dim">{data.cohort.label}. Comparison population: {data.cohort.teams} cached teams. Percentiles need at least five supported cohort values. No mechanical or individual scoring capability is inferred.</p>
      <Field label="Performance display"><select value={view} onChange={e => setView(e.target.value)}><option value="percentile">Percentile shape and metrics</option><option value="raw">Raw metrics and definitions</option></select></Field>
      {view === 'percentile' && <Shape dossiers={all} />}
      <Table head={['Team', 'Metric', 'Raw', 'Percentile', 'Cohort n', 'Confidence']}>
        {all.flatMap(d => d.shape.map(axis => <tr key={`${d.team}:${axis.id}`} title={axis.definition}><td>{d.team}</td><td>{axis.label}<div className="tiny dim">{view === 'raw' ? axis.definition : axis.status}</div></td><td>{fmt(axis.raw, 2)}</td><td>{axis.percentile == null ? 'Unavailable' : `${axis.percentile}%`}</td><td>{axis.cohortSize}</td><td>{axis.confidence}</td></tr>))}
      </Table>
    </>}
    {tab === 'awards' && <>
      <div className="brief-grid"><Field label="Award history"><select value={scope} onChange={e => setScope(e.target.value)}><option value="season">Selected season</option><option value="lifetime">All archived seasons</option></select></Field><Field label="Award type"><select value={awardType} onChange={e => setAwardType(e.target.value)}><option value="">All award names</option>{[...new Set(data.awards.map(a => a.name))].map(name => <option key={name}>{name}</option>)}</select></Field><Field label="Award event"><select value={awardEvent} onChange={e => setAwardEvent(e.target.value)}><option value="">All events</option>{[...new Map(data.awards.map(a => [a.sku, a])).values()].map(a => <option key={a.sku} value={a.sku}>{a.event}</option>)}</select></Field></div>
      {!awards.length && <p>No awards imported for this filter. This is not a claim of no official awards.</p>}
      <div className="brief-grid">{awards.map(a => <article className="confirm-card" key={a.key}><svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true"><path d="M10 4h12v10c0 5-12 5-12 0zM10 6H5v5c0 4 5 5 5M22 6h5v5c0 4-5 5-5 5M16 19v7M10 28h12" fill="none" stroke="currentColor" strokeWidth="2" /></svg><strong>{a.name}</strong><p>{a.event} · {a.season}</p><p className="tiny dim">{a.date || 'Date unavailable'} · {a.verified ? 'Imported from official API' : 'Archive source unverified'}</p><Btn size="sm" disabled={a.seasonId == null} title={a.seasonId == null ? 'The archive season must be identified by season discovery before opening this deep link.' : undefined} onClick={() => navigate(`match-day?event=${encodeURIComponent(a.sku)}&season=${encodeURIComponent(a.seasonId)}`)}>Open archived event</Btn></article>)}</div>
    </>}
    {tab === 'trends' && <>
      <p className="tiny dim">Selected-season alliance results, not individual robot scoring. Raw scores from different games are never overlaid.</p>
      <Line series={[{ name: 'Alliance average score', color: 'var(--blue)', points: (data.snapshot?.events || []).filter(e => Number.isFinite(Date.parse(e.start)) && Number.isFinite(e.avgScore)).map(e => ({ x: Date.parse(e.start), y: e.avgScore, label: e.name })) }]} xFormat={v => new Date(v).toLocaleDateString()} yLabel="Alliance score" />
      <Table head={['Event', 'Matches', 'Win rate', 'Average margin']}>
        {(data.snapshot?.events || []).map(e => <tr key={`${e.sku}:${e.division || ''}`}><td><Btn size="sm" variant="ghost" onClick={() => navigate(`match-day?event=${encodeURIComponent(e.sku)}&season=${data.season.id}`)}>{e.name || e.sku}</Btn></td><td>{e.matches}</td><td>{e.matches ? pct((e.wins + e.ties * 0.5) / e.matches) : 'Unavailable'}</td><td>{e.avgScore != null && e.avgOpp != null ? fmt(e.avgScore - e.avgOpp) : 'Unavailable'}</td></tr>)}
      </Table>
    </>}
  </Card>
}
