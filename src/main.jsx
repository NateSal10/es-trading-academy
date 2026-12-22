import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/hanken-grotesk/wght.css'
import './styles/base.css'
import './styles/shell.css'
import './lib/theme'
import App from './App'

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>)
