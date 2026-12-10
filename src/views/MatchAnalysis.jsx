import React from 'react'
import { useEventIntelligence, RefreshEvent } from './event-data.jsx'
import { Btn, Card, Empty, ErrorBox, Loading, Note } from '../components/ui.jsx'
import { navigate } from '../router.js'
import { Gate } from './AccessPanel.jsx'

export default function MatchAnalysis({ sku, team }) {
  return <Gate feature="scouting" title="Match analysis"><Analysis sku={sku} team={team} /></Gate>
}
function Analysis({ sku, team }) {
  const { data, error, loading, reload } = useEventIntelligence(sku, team, 'reviews')
  if (!sku || !team) return <Empty>Select your team and an event to analyze completed matches. <Btn onClick={() => navigate('events')}>Events</Btn></Empty>
  if (loading && !data) return <Loading label="Analyzing your alliance results…" />
  if (error) return <ErrorBox error={error} onRetry={reload} />
  return <div>
    <Card title={`Match analysis · ${team}`}><RefreshEvent sku={sku} onRefresh={reload} /><Note>Results describe your alliance. Improvement suggestions identify what to check in match video.</Note></Card>
    {!data?.reviews?.length && <Empty>Your team has no scored matches at this event yet. Check the selected team and event, then sync official results. Analysis uses published alliance scores; video is optional.</Empty>}
    {data?.reviews?.map(match => <Card key={match.key} title={`${match.roundLabel} ${match.matchnum} · ${match.score}–${match.opponent}`} subtitle={`Alliance ${match.red.includes(team) ? match.red.join(' + ') : match.blue.join(' + ')}`}>
      <h3>What went well</h3>
      {match.positives.length ? match.positives.map(text => <p key={text}>{text}</p>) : <p>Published scores alone do not establish a specific success to repeat.</p>}
      <h3>Prepare for the next round</h3>
      {match.improvements.map(text => <p key={text}>{text}</p>)}
      <Btn size="sm" onClick={() => navigate(`match-day?event=${encodeURIComponent(sku)}&view=matches&m=${encodeURIComponent(match.key)}`)}>Open match details</Btn>
    </Card>)}
  </div>
}
