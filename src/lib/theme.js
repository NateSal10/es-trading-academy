import { useSyncExternalStore } from 'react'

const KEY = 'tradeforge-theme'
const system = window.matchMedia('(prefers-color-scheme: dark)')
const listeners = new Set()

const read = () => {
  try { return localStorage.getItem(KEY) ?? 'system' } catch { return 'system' }
}
let choice = read()

const resolved = () => (choice === 'system' ? (system.matches ? 'dark' : 'light') : choice)

function apply() {
  document.documentElement.dataset.theme = resolved()
  listeners.forEach((l) => l())
}

system.addEventListener('change', apply)
apply()

export function setTheme(next) {
  choice = next
  try { localStorage.setItem(KEY, next) } catch { /* private browsing: applies to this visit only */ }
  apply()
}

const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l) }

/** The theme in use, 'light' or 'dark'. */
export const useTheme = () => useSyncExternalStore(subscribe, resolved)
/** What the person chose: 'system', 'light' or 'dark'. */
export const useThemeChoice = () => useSyncExternalStore(subscribe, () => choice)

/** Read a colour token, for canvas drawing where CSS variables don't reach. */
export const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim()
