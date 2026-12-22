import React, { useState } from 'react'
import { useApi, fmt } from '../api.js'
import { Btn, Card, Field, Note, Table } from '../components/ui.jsx'
import { navigate } from '../router.js'
export default function SeasonRankings() {
  const { data, loading, error, reload } = useApi('/api/rankings')
  const [region, setRegion] = useState(''), [grade, setGrade] = useState('')
  const [page, setPage] = useState(0)
  if (loading && !data) return <Card title="Season archive rankings"><p role="status">Reading season archive…</p></Card>
  if (error && !data) return <Card title="Season archive rankings"><Note tone="warn">{error}</Note><Btn onClick={reload}>Retry rankings</Btn></Card>
  if (!data) return null
  const rows = data.teams.filter(t => (!region || t.region === region) && (!grade || t.grade === grade))
  return <Card className="season-ranking-workspace" title="Season archive rankings" subtitle={`${data.season.name} · ${data.modelVersion}`}>
    {error&&<Note tone="warn">Refresh failed: {error} <Btn onClick={reload}>Retry rankings</Btn></Note>}
    <Note>{data.coverage}</Note>
    <div className="brief-grid"><Field label="Region"><select value={region} onChange={e => { setPage(0); setRegion(e.target.value) }}><option value="">All archived regions</option>{[...new Set(data.teams.map(t => t.region).filter(Boolean))].sort().map(r => <option key={r}>{r}</option>)}</select></Field><Field label="Grade"><select value={grade} onChange={e => { setPage(0); setGrade(e.target.value) }}><option value="">All recorded grades</option>{[...new Set(data.teams.map(t => t.grade).filter(Boolean))].sort().map(r => <option key={r}>{r}</option>)}</select></Field></div>
    <p className="tiny dim">{data.acceptedMatches} dated scored matches · {data.excludedMatches} excluded records · equal rounded ratings share an archive rank.</p>
    <Table head={['Archive rank', 'Team', 'Elo', 'Matches', 'Record', 'Region']} maxHeight={420}>{rows.slice(page * 100, (page + 1) * 100).map(t => <tr key={t.team}><td>{t.archiveRank}</td><td><Btn size="sm" variant="ghost" onClick={() => navigate(`public/${t.team}`)}>{t.team} {t.name || ''}</Btn></td><td>{t.elo}</td><td>{t.matches}</td><td>{t.wins}–{t.losses}–{t.ties}</td><td>{t.region || 'Unknown'}</td></tr>)}</Table>
    {rows.length > 100 && <div className="row" style={{ gap: 8 }}><Btn disabled={page === 0} onClick={() => setPage(p => p - 1)}>Previous 100 teams</Btn><span>Page {page + 1} of {Math.ceil(rows.length / 100)}</span><Btn disabled={(page + 1) * 100 >= rows.length} onClick={() => setPage(p => p + 1)}>Next 100 teams</Btn></div>}
    {!rows.length && <p>No supported archived matches for this filter.</p>}
    <details><summary>Regional archive evidence</summary><Table head={['Region', 'Teams', 'Median Elo', 'Upper quartile', 'Confidence']}>{data.regions.map(r => <tr key={r.region}><td>{r.region}</td><td>{r.teams}</td><td>{fmt(r.medianElo)}</td><td>{fmt(r.upperQuartileElo)}</td><td>{r.confidence}</td></tr>)}</Table></details>
    <details><summary>Chronological model check</summary><p>{data.backtest.matches} decisive matches · Brier {fmt(data.backtest.brier, 3)} · constant 50% baseline {fmt(data.backtest.baselineBrier, 3)} · log loss {fmt(data.backtest.logLoss, 3)}.</p><p className="tiny dim">{data.backtest.limitations}</p></details>
  </Card>
}
