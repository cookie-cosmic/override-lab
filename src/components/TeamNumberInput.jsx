import React, { useEffect, useId, useRef, useState } from 'react'
import { cachedTeamNumbers, normalizeNumber } from '../team/history-cache.js'

// Typing offers local/event autocomplete. Exact history resolution is explicit.
export default function TeamNumberInput({ value, onChange, onCommit, label, loading, error, suggestions = [] }) {
  const id = useId()
  const [choices, setChoices] = useState([])
  const committed = useRef(null)
  useEffect(() => {
    committed.current = null
    const timer = setTimeout(() => {
      const prefix = normalizeNumber(value)
      setChoices([...new Set([...suggestions, ...cachedTeamNumbers()])].filter(n => prefix && n.startsWith(prefix)).slice(0, 12))
    }, 250)
    return () => clearTimeout(timer)
  }, [value, suggestions.join(',')])
  const commit = () => {
    const n = normalizeNumber(value)
    if (!n || committed.current === n) return
    committed.current = n
    onCommit(n)
  }
  return <div className="team-input">
    <label htmlFor={id} className="tiny dim">{label}</label>
    <div className="row" style={{ gap: 6 }}>
      <input id={id} value={value} list={`${id}-choices`} autoComplete="off" spellCheck={false}
        aria-describedby={`${id}-status`} aria-invalid={Boolean(error)} maxLength={8}
        placeholder="75019D" onChange={e => { committed.current = null; onChange(normalizeNumber(e.target.value)) }}
        onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commit() } }} />
      <button type="button" className="btn" onClick={() => { committed.current = null; commit() }} disabled={!value || loading}>{loading ? 'Loading…' : 'Load'}</button>
    </div>
    <datalist id={`${id}-choices`}>{choices.map(n => <option key={n} value={n} />)}</datalist>
    <span id={`${id}-status`} className={`tiny ${error ? 'bad' : 'dim'}`} role={error ? 'alert' : 'status'}>
      {error || (loading ? 'Loading season record…' : 'Select a suggestion, press Enter, or leave the field to load.')}
    </span>
  </div>
}
