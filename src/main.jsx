import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/hanken-grotesk/wght.css'
import './styles/base.css'
import './styles/shell.css'
import './lib/theme'
import App from './App'

// Each release has new file names. A tab opened before one asks for files that are gone, so fetch the
// new page, but only once a minute in case something else is wrong.
window.addEventListener('vite:preloadError', (event) => {
  const KEY = 'tradeforge-refreshed'
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY)) < 60000) return
    sessionStorage.setItem(KEY, Date.now())
  } catch { return }
  event.preventDefault()
  window.location.reload()
})

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>)
