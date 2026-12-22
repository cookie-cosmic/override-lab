import React, { useEffect, useMemo, useRef, useState } from 'react'
import Icon from './Icons.jsx'
import { navigate } from '../router.js'
import { useTeam } from '../team/TeamContext.jsx'
import { useAccess } from '../access/AccessContext.jsx'
import { TOOL_INDEX, useToolPins, toolAllowed } from './ToolFavorites.jsx'
import { api, endpoints, jpost } from '../api.js'
import { isValidTeamNumber, normalizeTeamNumber } from '../team/store.js'

const readPreference = key => { try { const value = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(value) ? value.filter(v => typeof v === 'string') : [] } catch { return [] } }
const TOOLS = TOOL_INDEX

/**
 * Ctrl/Cmd-K palette. Every row is a real destination: a tool, a saved team, an archived
 * event, or a verified team lookup that adds the team to this browser.
 */
export default function CommandPalette({ open, onClose, events = [] }) {
  const access = useAccess()
  const { can, isOwner, isTeam } = access
  const { teams, switchTeam, addTeam } = useTeam()
  const [query, setQuery] = useState('')
  const [pins, pin] = useToolPins()
  const [frequency, setFrequency] = useState(() => { try { const value=JSON.parse(localStorage.getItem('override-lab:tool-frequency') || '{}'); return value && typeof value==='object' && !Array.isArray(value) ? value : {} } catch { return {} } })
  const [discovery, setDiscovery] = useState({loading:false,rows:[],error:''})
  const [recent, setRecent] = useState(() => readPreference('override-lab:recent-tools'))
  const [cursor, setCursor] = useState(0)
  const [lookup, setLookup] = useState({ status: 'idle', record: null, error: null })
  const inputRef = useRef(null)
  const generation = useRef(0)

  useEffect(() => {
    if (!open) return
    const previous = document.activeElement
    generation.current++
    setQuery('')
    setCursor(0)
    setLookup({ status: 'idle', record: null, error: null })
    setDiscovery({loading:false,rows:[],error:''})
    const t = setTimeout(() => inputRef.current?.focus(), 20)
    return () => { clearTimeout(t); previous?.focus?.() }
  }, [open])

  const q = query.trim().toLowerCase()
  const number = normalizeTeamNumber(query)
  const looksLikeTeam = Boolean(number) && isValidTeamNumber(number)

  const toolRows = useMemo(
    () => TOOLS.filter(t => toolAllowed(t,access) && (!q || `${t.label} ${t.hint}`.toLowerCase().includes(q))),
    [q, can, isOwner, isTeam]
  )
  const teamRows = useMemo(
    () => teams.filter((t) => !q || `${t.number} ${t.name || ''} ${t.label || ''}`.toLowerCase().includes(q)),
    [teams, q]
  )
  const eventRows = useMemo(() => (q ? events.filter((e) => `${e.name} ${e.sku || ''}`.toLowerCase().includes(q)).slice(0, 5) : []), [events, q])

  const go = (to) => {
    const next = [to,...recent.filter(p => p !== to)].slice(0,6)
    setRecent(next)
    try { localStorage.setItem('override-lab:recent-tools',JSON.stringify(next)) } catch {}
    const counts = {...frequency, [to]:(Number(frequency[to]) || 0) + 1}
    setFrequency(counts)
    try {localStorage.setItem('override-lab:tool-frequency',JSON.stringify(counts))} catch {}
    onClose()
    const event = new URLSearchParams(location.hash.split('?')[1]).get('event')
    navigate(to + (event && !to.includes('event=') ? (to.includes('?') ? '&' : '?') + 'event=' + encodeURIComponent(event) : ''))
  }

  const runLookup = async () => {
    if (!looksLikeTeam) return
    const version=++generation.current
    setLookup({ status: 'loading', record: null, error: null })
    try {
      const out = await api(endpoints.teamLookup(number))
      const candidate = out?.candidates?.[0]
      if (out?.tokenRequired) throw new Error(out.notes?.[0] || 'Official team details need a RobotEvents token.')
      if (!candidate) throw new Error('No V5RC team matched that number this season.')
      if(version!==generation.current)return
      setLookup({ status: 'ready', record: candidate, error: null })
    } catch (e) {
      if(version!==generation.current)return
      setLookup({ status: 'error', record: null, error: e.message })
    }
  }

  const addVerified = () => {
    const c = lookup.record
    if (!c) return
    addTeam({
      number: c.number || number,
      name: c.name || null,
      org: c.org || null,
      city: c.city || null,
      region: c.region || null,
      country: c.country || null,
      program: c.program || null,
      teamId: c.id ?? null,
      verified: true,
      seasonStatus: c.schedule ? (c.schedule.total ? 'active' : 'none') : 'unknown',
      seasonLabel: '2026-27 Override'
    })
    go('dashboard')
  }

  const searchSeason = async () => {
    const version=++generation.current
    setDiscovery({loading:true,rows:[],error:''})
    try { const result = await jpost('/api/season/events',{q:query.trim(),scope:'season'}); if(version!==generation.current)return; setDiscovery({loading:false,rows:[...(result.upcoming||[]),...(result.completed||[])],error:''}) }
    catch(error){if(version===generation.current)setDiscovery({loading:false,rows:[],error:error.message})}
  }
  const openEvent = async event => {
    try {const result=await jpost('/api/resolve',{competition:event.sku||event.name,pick:event.sku||undefined});if(result.ambiguous||!result.sku)throw Error('Choose this event in Events & Data to resolve the matching tournament.');go(`match-day?event=${encodeURIComponent(result.sku)}&name=${encodeURIComponent(event.name||'')}`)} catch(error){setDiscovery(state=>({...state,error:error.message}))}
  }
  const rows = [
    ...toolRows.toSorted((a,b) => (pins.includes(b.to) ? 100000 : recent.includes(b.to) ? 10000 : Number(frequency[b.to])||0) - (pins.includes(a.to) ? 100000 : recent.includes(a.to) ? 10000 : Number(frequency[a.to])||0)).map((t) => ({ group: pins.includes(t.to) ? 'Pinned' : recent.includes(t.to) ? 'Recent' : frequency[t.to] ? 'Frequently used' : 'Tools', to:t.to, key: `tool-${t.to}`, icon: t.icon, label: t.label, hint: (pins.includes(t.to) ? 'Pinned · ' : recent.includes(t.to) ? 'Recent · ' : '') + t.hint, action: () => go(t.to) })),
    ...teamRows.map((t) => ({
      group: 'Your teams', key: `team-${t.number}`,
      icon: 'users',
      label: t.number,
      hint: t.name || 'saved team',
      action: () => {
        switchTeam(t.number)
        go('dashboard')
      }
    })),
    ...eventRows.map((e) => ({
      group: 'Tournaments', key: `event-${e.sku}`,
      icon: 'trophy',
      label: e.name,
      hint: e.sku || 'archived event',
      action: () => go(`overview/${e.sku}`)
    }))
  ]
  for(const event of discovery.rows.filter(e=>!eventRows.some(old=>old.sku===e.sku))) rows.push({group:'Season discovery',key:'discovered-'+event.sku,icon:'trophy',label:event.name||event.sku,hint:event.sku,action:()=>openEvent(event)})
  if(q.length>=3&&!looksLikeTeam) rows.push({group:'Search the season',key:'search-season',icon:'search',label:'Search all season events',hint:discovery.loading?'Searching official events…':'Search beyond the loaded archive',action:searchSeason})
  if(looksLikeTeam&&lookup.status!=='ready') rows.unshift({group:'Official team lookup',key:'team-lookup',icon:'search',label:`Look up ${number}`,hint:lookup.status==='loading'?'Checking official records…':'Verify this team before adding it',action:runLookup})
  if (lookup.status === 'ready') {
    rows.unshift({
      group:'Official lookup', key: 'lookup',
      icon: 'plus',
      label: `Add ${lookup.record.number}${lookup.record.name ? ` · ${lookup.record.name}` : ''}`,
      hint: 'verified RobotEvents record',
      action: addVerified
    })
  }

  if (!open) return null

  const onKeyDown = (e) => {
    if (e.key === 'Tab') {
      e.preventDefault()
      const focusable = [...inputRef.current.closest('[role=dialog]').querySelectorAll('input,button')]
      const current = focusable.indexOf(document.activeElement)
      focusable[(current + (e.shiftKey ? -1 : 1) + focusable.length) % focusable.length]?.focus()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setCursor((c) => Math.min(rows.length - 1, c + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setCursor((c) => Math.max(0, c - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (rows[cursor]) rows[cursor].action()
      else if (looksLikeTeam) runLookup()
    }
  }

  return (
    <div className="cmdk-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="cmdk" onKeyDown={e => { if(e.target !== inputRef.current && ['Tab','Escape'].includes(e.key)) onKeyDown(e) }} role="dialog" aria-modal="true" aria-label="Search Override Lab">
        <div className="cmdk-input">
          <Icon name="search" size={18} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              generation.current++
              setQuery(e.target.value)
              setCursor(0)
              setLookup({ status: 'idle', record: null, error: null })
              setDiscovery({loading:false,rows:[],error:''})
            }}
            onKeyDown={onKeyDown}
            placeholder="Find tools, teams or tournaments…"
            aria-label="Search tools, teams and events"
            autoComplete="off"
            role="combobox"
            aria-haspopup="grid"
            aria-autocomplete="list"
            aria-controls="cmd-results"
            aria-expanded="true"
            aria-activedescendant={rows[cursor] ? `cmd-result-${cursor}` : undefined}
          />
          <kbd>esc</kbd>
        </div>

        <div id="cmd-results" className="cmdk-list" role="grid" aria-label="Search results">

          {discovery.error && <p className="cmdk-note bad" role="alert">{discovery.error}</p>}
          {lookup.error && <p className="cmdk-note bad">{lookup.error}</p>}
          {rows.length === 0 && lookup.status !== 'loading' && !looksLikeTeam && (
            <p className="cmdk-note dim">No tool, saved team or archived event matches “{query}”.</p>
          )}
          {rows.map((row, i) => (
            <React.Fragment key={row.key}>{row.group !== rows[i-1]?.group && <div className="cmdk-group" role="row"><span role="columnheader">{row.group}</span></div>}<div className="cmdk-item" role="row" id={`cmd-result-${i}`} aria-selected={i===cursor}><div role="gridcell" className="cmdk-main-cell"><button
              key={row.key}
              type="button"
                className={`cmdk-row ${i === cursor ? 'active' : ''}`}
              onMouseEnter={() => setCursor(i)}
              onClick={row.action}
            >
              <span className="cmdk-ico"><Icon name={row.icon} size={16} /></span>
              <span>
                <strong>{row.label}</strong>
                <small>{row.hint}</small>
              </span>
              <Icon name="arrow" size={14} className="cmdk-go" />
            </button></div>{row.to && <div role="gridcell"><button className="cmdk-pin" aria-label={`Pin ${row.label}`} aria-pressed={pins.includes(row.to)} onClick={() => pin(row.to)}>{pins.includes(row.to) ? '★' : '☆'}</button></div>}</div></React.Fragment>
          ))}
        </div>

        <div className="cmdk-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
          <span><kbd>↵</kbd> open</span>
          <span><kbd>ctrl</kbd> <kbd>k</kbd> toggle</span>
          <span className="spacer" />
          <span className="dim">Verified data only · no invented results</span>
        </div>
      </div>
    </div>
  )
}
