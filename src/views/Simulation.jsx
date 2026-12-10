import React, { lazy, Suspense, useEffect, useState } from 'react'
import { useTeam } from '../team/TeamContext.jsx'
import { useAccess } from '../access/AccessContext.jsx'
import { Gate } from './AccessPanel.jsx'
import { Badge, Btn, Loading, Note } from '../components/ui.jsx'
import { useApi } from '../api.js'
import { getSelectedSeason } from '../season/context.js'
const StrategyLab = lazy(() => import('./StrategyLab.jsx'))
const ReplayLab = lazy(() => import('./ReplayLab.jsx'))
const Field = lazy(() => import('./Field.jsx'))
const MatchSim = lazy(() => import('./MatchSim.jsx'))
const Testing = lazy(() => import('./Testing.jsx'))

const TABS = [
  { id: 'field', label: 'Field & Strategy', feature: 'fieldSimulator' },
  { id: 'match', label: 'Match Simulation', feature: 'simulation' },
  { id: 'strategy', label: 'Strategy Lab', feature: 'simulation' },
  { id: 'replay', label: 'Match Replay', feature: 'streamAnalysis' },
  { id: 'practice', label: 'Practice log', feature: 'robotTesting' }
]

export default function Simulation({ query, sku }) {
  const { can, team: authorizedTeam } = useAccess()
  const { activeNumber } = useTeam()
  const { data: registry } = useApi('/api/seasons')
  const selected = getSelectedSeason()
  const selectedRecord = selected ? registry?.seasons?.find(s => String(s.id) === selected) : registry?.activeCompetition
  const gamePending = !selectedRecord || !/\boverride\b/i.test(selectedRecord.name)
  const initial = TABS.some((t) => t.id === query?.get('tab')) ? query.get('tab') : 'field'
  const [tab, setTab] = useState(initial)
  const [sandbox, setSandbox] = useState(query?.get('sandbox') === 'override')
  useEffect(() => { setSandbox(query?.get('sandbox') === 'override') }, [selected, selectedRecord?.id])
  useEffect(() => { setTab(initial) }, [initial])

  const pick = (id) => {
    setTab(id)
    const q = new URLSearchParams(query?.toString() || '')
    q.set('tab', id)
    window.history.replaceState(null, '', `#/simulation?${q.toString()}`)
  }

  return (
    <div>
      <nav className="tabs" aria-label="Simulation sections">
        {TABS.map((t) => (
          <button key={t.id} type="button" className={`tab ${tab === t.id ? 'active' : ''}`} onClick={() => pick(t.id)}>
            {t.label}
            {!can(t.feature) && <span className="lock-dot" aria-label="requires approval"> ·</span>}
          </button>
        ))}
      </nav>
      {['field', 'strategy'].includes(tab) && gamePending && <Note>Game configuration pending for {selectedRecord?.name || 'this season'}. Team statistics, event browsing, private workspaces, Match Replay and statistical Match Simulation remain available. A reviewed game adapter is required for field simulation and tactical optimization.{tab === 'field' && <p><Btn onClick={() => setSandbox(value => !value)}>{sandbox ? 'Close Override sandbox' : 'Open Override 2D sandbox'}</Btn></p>}</Note>}
      {tab === 'practice' && <Gate feature="robotTesting" title="Practice log"><Suspense fallback={<Loading label="Opening practice log…" />}><Testing /></Suspense></Gate>}
      {tab === 'replay' && <Gate feature="streamAnalysis" title="Match Replay"><Suspense fallback={<Loading label="Opening replay workspace…" />}><ReplayLab key={`${authorizedTeam || activeNumber}:${selected || ''}:${sku || ''}`} sku={sku} matchKey={query?.get('match')} seasonId={selected || selectedRecord?.id || null} capabilityAdapter={/\boverride\b/i.test(selectedRecord?.name || '')} /></Suspense></Gate>}
      {tab === 'strategy' && !gamePending && <Gate feature="simulation" title="Strategy Lab"><Suspense fallback={<p role="status">Loading Strategy Lab…</p>}><StrategyLab key={`${authorizedTeam || activeNumber}:${query?.get('own') || ''}:${sku}:${query?.get('match') || ''}`} query={query} sku={sku} /></Suspense></Gate>}

      {tab === 'field' && (!gamePending || sandbox) && (
        <Gate feature="fieldSimulator" title="Field & Strategy simulator">
          <p className="tiny dim">Override planning sandbox · hypothetical scoring · plans stay on this device</p>
          <Suspense fallback={<Loading label="Setting up your field…" />}><Field key={`${authorizedTeam || activeNumber}:${selected || selectedRecord?.id}`} query={query} /></Suspense>
        </Gate>
      )}

      {tab === 'match' && (
        <>
          <div className="row" style={{ marginBottom: 8 }}>
            <Badge tone="warn">hypothetical</Badge>
            <span className="tiny dim">Simulation output is never an official result.</span>
          </div>
          <Gate feature="simulation" title="Match simulation">
            <Suspense fallback={<Loading label="Opening match simulator…" />}><MatchSim query={query} sku={sku} /></Suspense>
          </Gate>
        </>
      )}
    </div>
  )
}
