import { useCallback, useEffect, useState } from 'react'
import { getEffectiveSeason } from './season/context.js'

// The UI can be served from a different origin than the API: Firebase Hosting carries the
// static build while the Node server answers /api elsewhere. Same-origin builds leave this
// empty, so those requests stay relative and unchanged.
// Firebase Hosting only serves files, so a build published there has no /api of its own and
// must call the Node server directly. The deployment hostname that does run the server is the
// default for that case; same-origin hosts (the Node server itself, Vite's dev proxy) stay
// relative, and VITE_API_BASE still overrides everything.
const STATIC_HOST = /(^|\.)(web\.app|firebaseapp\.com)$/i.test(typeof location === 'undefined' ? '' : location.hostname)
const FALLBACK_API = 'https://override-lab.onrender.com'
const API_BASE = (import.meta.env.VITE_API_BASE || (STATIC_HOST ? FALLBACK_API : '')).replace(/\/+$/, '')

// A key the user pasted themselves. It stays in this browser and rides along as a header on
// every request, so a deployment whose own token is missing or rejected still works.
const TOKEN_KEY = 'vex-api-token'

// An opaque, revocable device session. It is not a credential: it can be revoked server-side
// at any time, and the database stores only its hash. No chapter code, team PIN or owner code
// is ever written to browser storage.
const SESSION_KEY = 'override-lab:session'

export function getSession() {
  try {
    return localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY) || ''
  } catch {
    return ''
  }
}

/**
 * Stores the opaque session token. "Remember this device" puts it in persistent storage; without
 * it the token lives only for this tab, so closing the browser ends the authorization. The token
 * itself is never a credential and can be revoked server-side.
 */
export function setSession(token, remember = true) {
  try {
    if (!token || token !== getSession()) {
      for (const key of Object.keys(localStorage)) if (key.startsWith('override-lab:dominion-encrypted:')) localStorage.removeItem(key)
    }
    if (!token) {
      localStorage.removeItem(SESSION_KEY)
      sessionStorage.removeItem(SESSION_KEY)
      return
    }
    if (remember) {
      localStorage.setItem(SESSION_KEY, token)
      sessionStorage.removeItem(SESSION_KEY)
    } else {
      sessionStorage.setItem(SESSION_KEY, token)
      localStorage.removeItem(SESSION_KEY)
    }
  } catch {
    /* private mode: the session lasts for this tab only */
  }
}

export function getApiToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || ''
  } catch {
    return ''
  }
}

export function setApiToken(value) {
  try {
    if (value) localStorage.setItem(TOKEN_KEY, value)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    /* private mode can refuse storage; the key simply is not remembered */
  }
}

let ownerWorkspaceTeam = null
export function setOwnerWorkspaceTeam(team) {
  ownerWorkspaceTeam = team || null
}

export async function api(path, opts = {}) {
  if (ownerWorkspaceTeam && /^\/api\/(events\/|scouting(?:\?|$))/.test(path)) {
    const [pathname, query = ''] = path.split('?')
    const params = new URLSearchParams(query)
    if (!params.has('workspaceTeam')) params.set('workspaceTeam', ownerWorkspaceTeam)
    path = `${pathname}?${params}`
  }
  const season = getEffectiveSeason()
  if (season && (/^\/api\/(history|rankings|teams\/(?:lookup|dossier)|season(?:\/|$)|find|resolve|ingest|workspace\/(?:strategies|strategy-observations|replays))(?:\b|\/)/.test(path) || /^\/api\/events(?:\?|$)/.test(path))) {
    const [pathname, query = ''] = path.split('?')
    const params = new URLSearchParams(query)
    if (!params.has('season')) params.set('season', season)
    path = `${pathname}?${params}`
  }
  if (ownerWorkspaceTeam && path.startsWith('/api/workspace/')) {
    const [pathname, query = ''] = path.split('?')
    const params = new URLSearchParams(query)
    if (!params.has('team')) params.set('team', ownerWorkspaceTeam)
    path = pathname + '?' + params.toString()
  }
  const token = getApiToken()
  const session = getSession()
  const res = await fetch(API_BASE + path, {
    ...opts,
    headers: {
      'content-type': 'application/json',
      ...(token ? { 'x-robotevents-token': token } : {}),
      ...(session ? { 'x-ol-session': session } : {}),
      ...(opts.headers || {})
    }
  })
  const type = res.headers.get('content-type') || ''
  const payload = type.includes('json') ? await res.json().catch(() => null) : await res.text()
  if (!res.ok) {
    const msg = payload && typeof payload === 'object' ? payload.error || payload.hint : payload
    const error = new Error(msg || `Request failed (${res.status})`)
    // The code is what the UI uses to tell "you need access" apart from "this failed".
    if (payload && typeof payload === 'object') {
      error.code = payload.code || null
      error.feature = payload.feature || null
      error.hint = payload.hint || null
    }
    error.status = res.status
    throw error
  }
  return payload
}

export const jpost = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body) })
export const jput = (path, body) => api(path, { method: 'PUT', body: JSON.stringify(body) })
export const jdel = (path) => api(path, { method: 'DELETE' })

const enc = encodeURIComponent

export const endpoints = {
  events: () => '/api/events',
  teamLookup: (number) => `/api/teams/lookup?number=${enc(number)}`,
  summary: (sku) => `/api/events/${enc(sku)}/summary`,
  matches: (sku) => `/api/events/${enc(sku)}/matches`,
  match: (sku, key) => `/api/events/${enc(sku)}/match?key=${enc(key)}`,
  team: (sku, team, vs) => `/api/events/${enc(sku)}/team?team=${enc(team)}${vs ? `&vs=${enc(vs)}` : ''}`,
  opponent: (sku, team, own) => `/api/events/${enc(sku)}/opponent?team=${enc(team)}${own ? `&own=${enc(own)}` : ''}`,
  onsite: (sku, team) => `/api/events/${enc(sku)}/onsite?team=${enc(team)}`,
  sim: (sku, team) => `/api/events/${enc(sku)}/sim?team=${enc(team)}`,
  history: (team, fresh) => `/api/history?team=${enc(team)}${fresh ? '&fresh=1' : ''}`,
  meta: (sku) => `/api/events/${enc(sku)}/meta`,
  videos: (sku) => `/api/events/${enc(sku)}/videos`,
  report: (sku, team) => `/api/events/${enc(sku)}/report${team ? `?team=${enc(team)}` : ''}`,
  refresh: (sku) => `/api/events/${enc(sku)}/refresh`,
  tokenCheck: () => '/api/token/check'
}

export function useApi(path, deps = []) {
  const sessionScope = getSession()
  const [state, setState] = useState({ path, sessionScope, data: null, error: null, loading: Boolean(path) })
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    if (!path) {
      setState({ path, sessionScope, data: null, error: null, loading: false })
      return
    }
    let alive = true
    setState((s) => ({ path, sessionScope, data: s.path === path && s.sessionScope === sessionScope ? s.data : null, loading: true, error: null }))
    api(path)
      .then((data) => alive && setState({ path, sessionScope, data, error: null, loading: false }))
      .catch((error) => alive && setState(s => ({ path, sessionScope, data: s.path === path && s.sessionScope === sessionScope ? s.data : null, error: error.message, loading: false })))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, sessionScope, nonce, ...deps])

  const reload = useCallback(() => setNonce((n) => n + 1), [])

  // A competition device is often left open on another screen while someone else changes the
  // data. Coming back to the tab re-reads it, so what is on screen is current rather than as
  // stale as the last time this tab was looked at.
  useEffect(() => {
    if (!path) return undefined
    const bump = () => {
      if (document.visibilityState === 'visible') setNonce((n) => n + 1)
    }
    window.addEventListener('focus', bump)
    window.addEventListener('override-lab:season', bump)
    document.addEventListener('visibilitychange', bump)
    return () => {
      window.removeEventListener('focus', bump)
      window.removeEventListener('override-lab:season', bump)
      document.removeEventListener('visibilitychange', bump)
    }
  }, [path])

  const visible = state.path === path && state.sessionScope === sessionScope ? state : { data: null, error: null, loading: Boolean(path) }
  const { sessionScope: _privateScope, ...view } = visible
  return { ...view, reload }
}

export const fmt = (v, d = 1) => {
  if (v === null || v === undefined || Number.isNaN(v)) return '—'
  const n = Number(v)
  return Number.isInteger(n) ? String(n) : n.toFixed(d)
}
export const pct = (v, d = 0) => (v === null || v === undefined ? '—' : `${(Number(v) * 100).toFixed(d)}%`)
export const sign = (v, d = 1) => {
  if (v === null || v === undefined) return '—'
  const n = Number(v)
  return `${n > 0 ? '+' : ''}${fmt(n, d)}`
}
export const clock = (s) => {
  if (s === null || s === undefined) return '—'
  const t = Math.max(0, Math.round(Number(s)))
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
}
export const dateTime = (iso) => {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
