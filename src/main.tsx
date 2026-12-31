import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/fredoka/wght.css'
import '@fontsource-variable/nunito/wght.css'
import './styles.css'
import { App } from './ui/App.tsx'
import { Crash } from './ui/Crash.tsx'

declare global {
  interface Window { rematchReload?(): boolean }
}

// A page left open while a new version goes live asks for files that are gone. See public/recover.js.
window.addEventListener('vite:preloadError', (e) => {
  if (window.rematchReload?.()) e.preventDefault()
})

createRoot(document.getElementById('root')!).render(<StrictMode><Crash><App /></Crash></StrictMode>)
