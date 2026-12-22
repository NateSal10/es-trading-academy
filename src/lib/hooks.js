import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { safeStorage } from './storage'

/** Current unix time in seconds, refreshed every `ms`. */
export function useNow(ms = 30000) {
  const [now, setNow] = useState(() => Date.now() / 1000)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() / 1000), ms)
    return () => clearInterval(id)
  }, [ms])
  return now
}

/** [ref, width] for an element, kept current as it resizes. */
export function useWidth() {
  const [width, setWidth] = useState(0)
  const ref = useCallback((node) => {
    if (!node) return
    setWidth(node.clientWidth)
    const observer = new ResizeObserver(() => setWidth(node.clientWidth))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  return [ref, width]
}

const onHash = (l) => { window.addEventListener('hashchange', l); return () => window.removeEventListener('hashchange', l) }

export const TABS = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'practice', label: 'Practice' },
  { id: 'backtest', label: 'Backtest' },
]

/** The open tab lives in the address, so reload, back and bookmarks all work. */
export function useTab() {
  const hash = useSyncExternalStore(onHash, () => window.location.hash.slice(1))
  return TABS.some((t) => t.id === hash) ? hash : 'dashboard'
}
export const goTo = (tab) => { window.location.hash = tab }

/** True while someone is typing or has a dialog open, when shortcuts should stay out of the way. */
export function isBusy(event) {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return true
  if (document.querySelector('dialog[open]')) return true
  return !!event.target.closest?.('input, select, textarea, [contenteditable]')
}

/** Open the accounts dialog, optionally straight at resetting one of them. */
export const manageAccounts = (reset) => window.dispatchEvent(new CustomEvent('manage-accounts', { detail: { reset: typeof reset === 'string' ? reset : null } }))

// Breakpoints are in em, so someone who has set larger text gets the roomier layout.
export const PHONE = '(max-width: 47.5em)'
export const NARROW = '(max-width: 60em)'

export function useMedia(query) {
  const subscribe = useCallback((l) => {
    const media = window.matchMedia(query)
    media.addEventListener('change', l)
    return () => media.removeEventListener('change', l)
  }, [query])
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches)
}

/** Bring something into view, gliding there unless the person has asked for less motion. */
export function reveal(element, block = 'nearest') {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  element?.scrollIntoView({ block, behavior: still ? 'auto' : 'smooth' })
}

// Whether the last thing pressed was a key. Used to put focus somewhere useful when the control that
// had it goes away, without stealing it from people using a mouse or a finger.
let keyboard = false
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', () => { keyboard = true }, true)
  window.addEventListener('pointerdown', () => { keyboard = false }, true)
}
export function catchFocus(find) {
  if (!keyboard) return
  requestAnimationFrame(() => {
    if (!document.activeElement || document.activeElement === document.body || !document.activeElement.isConnected) find()?.focus()
  })
}

/** After a click, let go of the button so the arrow keys go back to stepping the replay. */
export const releaseFocus = () => { if (!keyboard) document.activeElement?.blur() }

// ── Single-key shortcuts, which can be turned off ────────────────────────────
const KEYS = 'tradeforge-shortcuts'
const watchers = new Set()
let shortcuts = safeStorage.getItem(KEYS) !== 'off'
export const setShortcuts = (on) => {
  shortcuts = on
  safeStorage.setItem(KEYS, on ? 'on' : 'off')
  watchers.forEach((l) => l())
}
export const useShortcutsOn = () => useSyncExternalStore((l) => { watchers.add(l); return () => watchers.delete(l) }, () => shortcuts)
