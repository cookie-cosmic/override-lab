import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAccess } from '../access/AccessContext.jsx'
import { endpoints, jpost, useApi } from '../api.js'
import { Btn, Empty, ErrorBox, Loading, Table } from '../components/ui.jsx'
import { Gate } from './AccessPanel.jsx'

const time = value => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Time pending'
export default function Kiosk(props) {
  return <Gate feature="matchDay" title="Match-day kiosk"><Schedule {...props} /></Gate>
}
function Schedule({ sku, team, go }) {
  const { team: sessionTeam } = useAccess()
  team = sessionTeam || team
  const { data, loading, error, reload } = useApi(sku ? endpoints.matches(sku) : null)
  const [now, setNow] = useState(Date.now())
  const [syncError, setSyncError] = useState('')
  const [lastSync, setLastSync] = useState(null)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    const exit = event => { if (event.key === 'Escape') go(`match-day?event=${encodeURIComponent(sku || '')}`) }
    window.addEventListener('keydown', exit)
    return () => { clearInterval(timer); window.removeEventListener('keydown', exit) }
  }, [sku, go])
  useEffect(() => {
    if (!sku) return
    let alive = true
    let syncing = false
    const sync = async () => {
      if (syncing) return
      syncing = true
      try {
        await jpost(endpoints.refresh(sku), {})
        if (alive) { setSyncError(''); setLastSync(new Date()); reload() }
      } catch (error) { if (alive) setSyncError(error.message) }
      finally { syncing = false }
    }
    sync()
    const timer = setInterval(sync, 60000)
    return () => { alive = false; clearInterval(timer) }
  }, [sku, reload])
  if (!sku || !team) return <Empty>Select your team and an event before opening the kiosk. <Btn onClick={() => go('events')}>Events</Btn></Empty>
  const matches = (data?.matches || []).filter(match => Number(match.round) === 2 && !match.scored).sort((a, b) => String(a.scheduled || '9999').localeCompare(String(b.scheduled || '9999')) || Number(a.matchnum) - Number(b.matchnum))
  const own = matches.filter(match => [...match.red, ...match.blue].includes(team))
  const next = own[0]
  const seconds = next?.scheduled ? Math.ceil((Date.parse(next.scheduled) - now) / 1000) : null
  const countdown = seconds == null || !Number.isFinite(seconds) ? 'Time pending' : seconds <= 0 ? 'Awaiting posted result' : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  return createPortal(<section className="kiosk-screen" aria-label="Match-day kiosk">
    <header className="row wrap"><strong>{team} · Match-day kiosk</strong><span>{new Date(now).toLocaleTimeString()}</span><Btn onClick={() => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); go(`match-day?event=${encodeURIComponent(sku)}`) }}>Exit kiosk</Btn><Btn onClick={async () => { try { if (!document.documentElement.requestFullscreen) throw new Error('Full screen is unavailable in this browser. The kiosk still fills this window.'); await document.documentElement.requestFullscreen() } catch (error) { setSyncError(error.message) } }}>Full screen</Btn></header>
    {loading && !data && <Loading />}
    {error && <ErrorBox error={error} onRetry={reload} />}
    {syncError && <p role="alert">Official sync unavailable · {syncError}</p>}
    <p>{lastSync ? `Official results synced ${lastSync.toLocaleTimeString()}` : syncError ? 'Showing last available archive; automatic sync retries every minute.' : 'Syncing official results…'} · Countdown follows the published schedule, not a live field clock. Escape exits. This display does not lock the device.</p>
    <div className="kiosk-next"><span>YOUR NEXT QUALIFICATION</span><h1>{next ? `Q${next.matchnum}` : loading ? 'Loading schedule…' : error ? 'Schedule unavailable' : 'No remaining qualifications'}</h1><strong className="kiosk-clock">{next ? countdown : 'Schedule complete or unpublished'}</strong>{next && <p>{time(next.scheduled)} · {next.field || 'Field pending'} · Partners {next[next.red.includes(team) ? 'red' : 'blue'].filter(number => number !== team).join(', ')} · Opponents {next[next.red.includes(team) ? 'blue' : 'red'].join(', ')}</p>}</div>
    <div className="grid g2"><div><h2>Your next matches</h2><Table head={['Qualification', 'Time', 'Field']}>{own.slice(0, 6).map(match => <tr key={match.key}><td>Q{match.matchnum}</td><td>{time(match.scheduled)}</td><td>{match.field || 'Pending'}</td></tr>)}</Table></div><div><h2>Event queue</h2><Table head={['Qualification', 'Red', 'Blue']}>{matches.slice(0, 6).map(match => <tr key={match.key}><td>Q{match.matchnum}</td><td>{match.red.join(' + ')}</td><td>{match.blue.join(' + ')}</td></tr>)}</Table></div></div>
  </section>, document.body)
}
