let automaticSeason = ''
export function getSelectedSeason() {
  try {
    const query = new URLSearchParams(window.location.hash.split('?')[1] || '')
    return query.get('season') || localStorage.getItem('override-lab:selected-season') || ''
  } catch { return '' }
}
export function getEffectiveSeason() { return getSelectedSeason() || automaticSeason }
export function setAutomaticSeason(id) {
  const next = id == null ? '' : String(id)
  if (next === automaticSeason) return
  automaticSeason = next
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('override-lab:season', { detail: getEffectiveSeason() }))
}
export function selectSeason(id) {
  try { localStorage.setItem('override-lab:selected-season', String(id || '')) } catch { /* preference is optional */ }
  window.dispatchEvent(new CustomEvent('override-lab:season', { detail: String(id || '') }))
}
