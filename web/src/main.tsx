import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import './styles.css'
import './home.css'

window.addEventListener('pageshow', e => {
  if (e.persisted) location.reload()
})

createRoot(document.getElementById('root')!).render(<App/>)
import './studio.css'
import './surface.css'
