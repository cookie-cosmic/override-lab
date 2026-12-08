import React, { useMemo, useState } from 'react'
import { useApi } from '../api.js'
import { Card, Btn, Field, Note, ErrorBox } from './ui.jsx'
const label = reference => reference.timestampBasis === 'schedule-estimate' ? 'Watch approximate timestamp' : reference.timestampBasis === 'user-alignment' ? 'Watch user-aligned timestamp' : reference.timestampBasis === 'source-link' ? 'Watch source timestamp' : 'Open linked video'
export default function RecordingFinder({ sku, matchKey = null, navigate, revision = 0 }) {
  const { data, loading, error, reload } = useApi(sku ? `/api/events/${encodeURIComponent(sku)}/recordings` : null, [revision])
  const [filter, setFilter] = useState(''), [page, setPage] = useState(0)
  const rows = useMemo(() => (data?.matches || []).filter(row => (!matchKey || row.matchKey === matchKey) && (!filter || `${row.teams.join(' ')} ${row.division || ''} ${row.field || ''} ${row.matchNumber}`.toLowerCase().includes(filter.toLowerCase()))), [data, filter, matchKey])
  if (!sku) return null
  return <Card title="Stream Finder" subtitle="Archived source links and timestamp provenance">
    <Note>Video coverage is limited. VEX Worlds recordings may be linked when published. Other events often have no recording in the archive: add a public YouTube stream in Video Review or review a local file in Match Replay. No video means no video analysis; published-score match analysis still works. Embedding may be blocked by the uploader; use the source link.</Note>
    {loading && !data ? <p role="status">Checking archived recording links…</p> : error ? <ErrorBox error={error} onRetry={reload} /> : <>
      <Note>{data?.coverage?.note} Video availability and rights must be checked at the source. Scheduled match times are approximate cues.</Note>
      {data?.coverage?.truncated && <Note tone="warn">Large event: this index is truncated. Open the official source for full coverage.</Note>}
      {!matchKey && <Field label="Filter recording matches by team, division, field or number"><input value={filter} onChange={e => { setFilter(e.target.value); setPage(0) }} /></Field>}
      <p className="tiny dim">{data?.coverage?.linked || 0} / {data?.coverage?.matches || 0} archived matches have explicit source associations. No verified match-start timestamps are available in this index.</p>
      {rows.slice(page * 50, (page + 1) * 50).map(row => <div key={row.matchKey} style={{ padding: '10px 0', borderBottom: '1px solid var(--line)', overflowWrap: 'anywhere' }}>
        <strong>{row.division || 'Match'} · round {row.round} · {row.matchNumber}</strong> <span className="tiny dim">{row.teams.join(', ')} · {row.field || 'field unknown'}</span>
        {!row.references.length ? <p className="tiny dim">No recording linked to this match. An event stream may be listed below.</p> : row.references.map((reference, i) => <p key={i} className="tiny"><a href={`${reference.url}${reference.timestampSeconds == null ? '' : `&t=${Math.floor(reference.timestampSeconds)}`}`} target="_blank" rel="noreferrer">{label(reference)}</a> · {reference.source} · {reference.timestampSeconds == null ? 'start unknown' : `${reference.timestampSeconds}s; not independently verified`}</p>)}
        {navigate && row.completed && <Btn size="sm" onClick={() => navigate(`simulation?${new URLSearchParams({ tab: 'replay', event: sku, match: row.matchKey })}`)}>Review observations</Btn>}
      </div>)}
      {!rows.length && <p className="dim">No matching archived matches.</p>}
      {rows.length > 50 && <div className="row" style={{ gap: 8 }}><Btn disabled={page === 0} onClick={() => setPage(p => p - 1)}>Previous recording matches</Btn><span>{page + 1} / {Math.ceil(rows.length / 50)}</span><Btn disabled={(page + 1) * 50 >= rows.length} onClick={() => setPage(p => p + 1)}>Next recording matches</Btn></div>}
      <details><summary>All linked event videos ({data?.candidates?.length || 0})</summary>{(data?.candidates || []).map(candidate => <p key={candidate.id} className="tiny"><a href={candidate.url} target="_blank" rel="noreferrer">{candidate.label}</a> · {candidate.sources.join(', ')} · {candidate.matchReferences} match references · availability unchecked</p>)}{!data?.candidates?.length && <p>No supported recording links are present in the archive.</p>}</details>
    </>}
  </Card>
}
