import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/fredoka/wght.css'
import '@fontsource-variable/nunito/wght.css'
import './styles.css'
import { App } from './ui/App.tsx'

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
