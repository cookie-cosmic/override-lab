// Hash router shared by every page. Keeping it here (instead of inside App.jsx) means a view
// can link to another without importing the whole app shell.
import { getSelectedSeason } from './season/context.js'

export function parseHash() {
  const raw = window.location.hash.replace(/^#\/?/, '')
  const [path, query] = raw.split('?')
  const segs = path.split('/').filter(Boolean)
  return { segs, q: new URLSearchParams(query || '') }
}

export function navigate(path) {
  const season = getSelectedSeason()
  if (season) {
    const [pathname, query = ''] = String(path || '').split('?')
    const q = new URLSearchParams(query)
    if (!q.has('season')) q.set('season', season)
    path = `${pathname}?${q}`
  }
  const target = `#/${String(path || '').replace(/^#?\/?/, '')}`
  if (window.location.hash === target) return
  window.location.hash = target
}

export function href(path) {
  const [pathname, query = ''] = String(path || '').replace(/^#?\/?/, '').split('?')
  const q = new URLSearchParams(query), season = getSelectedSeason()
  if (season && !q.has('season')) q.set('season', season)
  return `#/${pathname}${q.size ? '?' + q : ''}`
}
