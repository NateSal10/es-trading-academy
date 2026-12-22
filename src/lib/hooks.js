import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'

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
