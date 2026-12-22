import React from 'react'
import { useEventIntelligence, RefreshEvent } from './event-data.jsx'
import { Btn, Card, Empty, ErrorBox, Loading, Note, Table } from '../components/ui.jsx'
import { navigate } from '../router.js'
import { fmt, pct } from '../api.js'

export default function AutoScouting({ sku, team }) {
  const { data, loading, error, reload } = useEventIntelligence(sku, team)
  if (!sku) return <Empty><Btn onClick={() => navigate('events')}>Choose an event for automatic scouting</Btn></Empty>
  if (loading && !data) return <Loading label="Reading match results and season history for the event roster…" />
  if (error && !data) return <ErrorBox error={error} onRetry={reload} />
  if (!data) return null
  return <div className="automatic-scouting-workspace">
    {error&&<ErrorBox error={error} onRetry={reload}/>}
    <Card title="Automatic scouting" subtitle={team ? `Partner recommendations for ${team}` : 'Choose your team to rank potential partners'}>
      <RefreshEvent sku={sku} onRefresh={reload} />
      <p className="small dim">Updated {new Date(data.generatedAt).toLocaleTimeString()}</p>
      <Note>{data.basis}</Note>
      <div className="scout-cards">
        {data.recommendations.map(row => <article className="team-card" key={row.team}>
          <header><strong className="mono">{row.team}</strong><span>{row.fit == null ? 'Awaiting results' : `Fit ${row.fit}/100`}</span></header>
          <span>{row.name}</span>
          <span>{row.matches} matches · {row.source} · {pct(row.winRate)} adjusted win rate</span>
          {row.reasons.map(reason => <p className="small" key={reason}>{reason}</p>)}
          {row.error && <p className="small" role="alert">{row.error}</p>}
          <Btn size="sm" onClick={() => navigate(`intelligence?event=${encodeURIComponent(sku)}&tab=strategy&opp=${row.team}`)}>Opponent card & strategy</Btn>
        </article>)}
      </div>
      {!data.teams.length && <Empty>The event roster has not been published yet.</Empty>}
    </Card>
    <Card title="Event team data">
      <Table head={['Team', 'Matches', 'Avg alliance points', 'Avg margin', 'Data source']}>
        {data.teams.map(row => <tr key={row.team}><td>{row.team}</td><td>{row.matches}</td><td>{fmt(row.avgScore)}</td><td>{fmt(row.avgMargin)}</td><td>{row.source}</td></tr>)}
      </Table>
    </Card>
  </div>
}
