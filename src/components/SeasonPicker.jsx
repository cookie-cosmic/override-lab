import React from 'react'
import { useApi } from '../api.js'
import { getSelectedSeason, selectSeason } from '../season/context.js'
export default function SeasonPicker({ onChange }) {
  const { data, error, loading, reload } = useApi('/api/seasons')
  const selected = getSelectedSeason()
  const rows = data?.seasons || []
  return <div className="season-picker">
    <select aria-label="Competition season" value={selected} disabled={loading && !rows.length} title={error || (data?.stale ? 'Cached season metadata; upstream synchronization is unavailable' : 'Season context')} onChange={e => { selectSeason(e.target.value); onChange(e.target.value) }}>
      <option value="">{data?.activeCompetition?.name ? `Automatic · ${data.activeCompetition.name}` : 'Automatic season'}</option>
      {selected && !rows.some(s => String(s.id) === selected) && <option value={selected}>Season {selected} · unavailable</option>}
      {rows.map(s => <option key={s.registryId} value={s.id}>{s.name}</option>)}
    </select>
    {(error || data?.stale) && <button className="tiny" type="button" onClick={reload} title="Retry season discovery">Season data stale · retry</button>}
  </div>
}
