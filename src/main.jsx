import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import { applyTheme, getTheme } from './theme.js'
import './styles.css'
import './styles-platform.css'
import './styles-redesign.css'
import './styles-workspace.css'
import './styles-design.css'
import './styles-dashboard.css'
import './styles-tools.css'
import './styles-apex.css'
import './styles-apex-layouts.css'
import { applyMotion, getMotion } from './motion.js'

// Apply the stored theme and motion preference before the first paint so the app never flashes
// the wrong skin or animates for someone who asked for reduced motion.
applyTheme(getTheme())
applyMotion(getMotion())

createRoot(document.getElementById('root')).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
)

// The worker provides an offline message without caching deployment assets. An old HTML shell
// referencing removed Vite chunks previously left returning visitors on a blank screen.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* installability simply stays unavailable */
    })
  })
}
