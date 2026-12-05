export function getSelectedSeason() {
  try {
    const query = new URLSearchParams(window.location.hash.split('?')[1] || '')
    return query.get('season') || localStorage.getItem('override-lab:selected-season') || ''
  } catch { return '' }
}
export function selectSeason(id) {
  try { localStorage.setItem('override-lab:selected-season', String(id || '')) } catch { /* preference is optional */ }
  window.dispatchEvent(new CustomEvent('override-lab:season', { detail: String(id || '') }))
}
