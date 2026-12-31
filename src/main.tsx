import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/fredoka/wght.css'
import '@fontsource-variable/nunito/wght.css'
import './styles.css'
import { App } from './ui/App.tsx'

// A page left open while a new version goes live asks for files that are gone. Loading it again gets the new ones.
// At most once a minute, so a real outage doesn't reload forever.
window.addEventListener('vite:preloadError', (e) => {
  const last = Number(sessionStorage.getItem('reloaded'))
  if (Date.now() - last < 60_000) return
  sessionStorage.setItem('reloaded', String(Date.now()))
  e.preventDefault()
  location.reload()
})

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
