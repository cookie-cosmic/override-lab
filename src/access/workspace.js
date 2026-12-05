import { useCallback, useEffect, useRef, useState } from 'react'
import { useTeam } from '../team/TeamContext.jsx'
import { useAccess } from './AccessContext.jsx'
import { api, jdel, jpost } from '../api.js'

/**
 * Reads and writes one private workspace collection.
 *
 * The server derives the team from the session, so this hook never passes (and cannot fake) a
 * team number. `event` narrows the list to one tournament; the server keeps the record even
 * when it is filtered out.
 */
export function useWorkspace(collection, event = null, season = null) {
  const { active } = useTeam()
  const access = useAccess()
  const team = active?.number
  const [state, setState] = useState({ records: [], loading: true, error: null })
  const params = new URLSearchParams()
  if (event) params.set('event', event)
  if (season != null) params.set('season', String(season))
  const endpoint = `/api/workspace/${collection}${params.size ? `?${params}` : ''}`
  const scope = `${access.access.kind}:${access.team || ''}:${team || ''}:${endpoint}`
  const current = useRef(scope), sequence = useRef(0)
  current.current = scope

  const load = useCallback(async ({ quiet = false } = {}) => {
    const request = ++sequence.current
    if (!quiet && current.current === scope) setState((s) => ({ ...s, records: s.scope === scope ? s.records : [], scope, loading: true, error: null }))
    try {
      const out = await api(endpoint)
      if (current.current === scope && request === sequence.current) setState({ scope, records: out.records || [], loading: false, error: null })
    } catch (e) {
      // A background refresh that fails must not wipe what is already on screen.
      if (!quiet && current.current === scope && request === sequence.current) setState({ scope, records: [], loading: false, error: e.message })
    }
  }, [endpoint, scope])

  useEffect(() => {
    load()
    return () => { sequence.current++ }
  }, [load])

  // Team records are shared: every device signed in to this team writes to the same rows. A
  // quiet poll is what makes one member's change appear on the others' devices without anyone
  // pressing reload in the middle of a competition day.
  useEffect(() => {
    const id = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') load({ quiet: true })
    }, 12000)
    return () => clearInterval(id)
  }, [load])

  const add = useCallback(
    async (data) => {
      const out = await jpost(endpoint, { ...data, eventSku: event || data.eventSku || null })
      await load()
      return out.record
    },
    [endpoint, event, load]
  )

  const patch = useCallback(
    async (id, data) => {
      const out = await api(`/api/workspace/${collection}/${id}`, { method: 'PATCH', body: JSON.stringify(data) })
      await load()
      return out.record
    },
    [collection, load]
  )

  const drop = useCallback(
    async (id) => {
      await jdel(`/api/workspace/${collection}/${id}`)
      await load()
    },
    [collection, load]
  )

  return { ...(state.scope === scope ? state : { records: [], loading: true, error: null }), add, patch, drop, reload: load }
}

export const TASK_PRIORITIES = ['high', 'normal', 'low']
export const BATTERY_STATES = [
  ['ready', 'Ready'],
  ['in_robot', 'In robot'],
  ['charging', 'Charging'],
  ['depleted', 'Depleted']
]

export const DEFAULT_EVENT_CHECKLIST = [
  'Robot passes inspection',
  'Batteries charged and labelled',
  'Tools and spare parts packed',
  'Brain and controller verified',
  'Autonomous routines tested',
  'Driver practice completed',
  'Interview preparation reviewed',
  'Engineering notebook submitted where required'
]

export const DEFAULT_MATCH_CHECKLIST = [
  'Correct autonomous selected',
  'Battery checked and charged',
  'Robot mechanically inspected',
  'Alliance partner contacted',
  'Opponent intelligence reviewed',
  'Match strategy discussed',
  'Robot ready to queue'
]

export const JUDGING_QUESTIONS = [
  ['Engineering design process', 'Walk us through how your team moved from the game reveal to this robot. What alternatives did you build or reject, and why?'],
  ['Mechanical design', 'Which mechanism gave you the most trouble, and what evidence told you the final version was better?'],
  ['Programming', 'Describe a bug that cost you real match points. How did you find it, and what changed afterwards?'],
  ['Testing and iteration', 'Show us a measurement. What did you change because of that number, and what happened next?'],
  ['Teamwork', 'How are decisions made when the drive team and the build team disagree?'],
  ['Game strategy', 'What is your role in a qualification alliance, and how does it change in eliminations?'],
  ['Autonomous', 'How do you decide whether an autonomous routine is reliable enough to run in a match?'],
  ['Sustainability', 'What would you change about this robot with two more weeks, and what stops you now?']
]

export const CYCLE_MINUTES = 6
