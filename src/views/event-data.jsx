import React, { useEffect } from 'react'
import { useAccess } from '../access/AccessContext.jsx'
import { endpoints, jpost, useApi } from '../api.js'

export function useEventIntelligence(sku, team, mode = 'partners') {
  const { can } = useAccess()
  const canSync = can('matchDay')
  const result = useApi(sku ? `/api/events/${encodeURIComponent(sku)}/intelligence?team=${encodeURIComponent(team || '')}&mode=${mode}` : null)
  useEffect(() => {
    if (!sku) return
    let alive = true
    let running = false
    const sync = async () => {
      if (running) return
      running = true
      try { if (canSync) await jpost(endpoints.refresh(sku), {}) }
      catch { /* Keep the last results available; manual sync displays upstream errors. */ }
      finally { running = false; if (alive) result.reload() }
    }
    sync()
    const timer = setInterval(sync, 60000)
    return () => { alive = false; clearInterval(timer) }
  }, [sku, canSync, result.reload])
  return result
}

export function RefreshEvent({ sku, onRefresh }) {
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState('')
  return <div className="row wrap">
    <button type="button" className="btn ghost sm" disabled={busy} onClick={async () => {
      setBusy(true)
      setError('')
      try { await jpost(endpoints.refresh(sku), {}); onRefresh() }
      catch (error) { setError(error.message) }
      finally { setBusy(false) }
    }}>{busy ? 'Syncing official results…' : 'Sync official results'}</button>
    {error && <span role="alert">{error}</span>}
  </div>
}
