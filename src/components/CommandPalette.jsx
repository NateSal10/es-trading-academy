import { useEffect, useRef, useState } from 'react'
import { TABS } from '../lib/hooks'
import { FUTURES, parseSymbol } from '../lib/instruments'
import { setTheme } from '../lib/theme'
import useStore from '../store'
import useDesk from '../store/desk'

/** Ctrl/⌘ K: jump to a page, a symbol or an account. */
export default function CommandPalette(props) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((o) => !o && !document.querySelector('dialog[open]'))
      }
    }
    const show = () => setOpen(true)
    window.addEventListener('keydown', onKey)
    window.addEventListener('open-palette', show)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('open-palette', show)
    }
  }, [])
  return open ? <Palette {...props} onClose={() => setOpen(false)} /> : null
}

function Palette({ goTo, onManageAccounts, onProfile, onSignOut, onClose }) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const accounts = useStore((s) => s.accounts)
  const dialog = useRef(null)
  const list = useRef(null)

  useEffect(() => { if (!dialog.current.open) dialog.current.showModal() }, [])
  useEffect(() => { list.current?.children[index]?.scrollIntoView({ block: 'nearest' }) }, [index])

  const openSymbol = (symbol) => () => { if (useDesk.getState().setSymbol(symbol)) goTo('practice') }
  const commands = [
    ...TABS.map((t) => ({ label: t.label, kind: 'Page', run: () => goTo(t.id) })),
    ...Object.entries(FUTURES).map(([symbol, f]) => ({ label: `${f.root}, ${f.name}`, kind: 'Chart', run: openSymbol(symbol) })),
    ...accounts.map((a) => ({ label: a.name, kind: 'Switch account', run: () => useStore.getState().selectAccount(a.id) })),
    { label: 'Manage accounts', kind: 'Action', run: onManageAccounts },
    { label: 'Your profile', kind: 'Action', run: onProfile },
    { label: 'Light appearance', kind: 'Action', run: () => setTheme('light') },
    { label: 'Dark appearance', kind: 'Action', run: () => setTheme('dark') },
    { label: 'Sign out', kind: 'Action', run: onSignOut },
  ]
  const q = query.trim().toLowerCase()
  const matches = commands.filter((c) => `${c.label} ${c.kind}`.toLowerCase().includes(q))
  const symbol = parseSymbol(query)
  if (symbol && !matches.length) matches.push({ label: `Open ${symbol} chart`, kind: 'Chart', run: openSymbol(symbol) })
  const chosen = Math.min(index, matches.length - 1)

  const run = (command) => {
    if (!command) return
    dialog.current.close()
    command.run()
  }
  return (
    <dialog ref={dialog} className="palette" aria-label="Search and commands" onClose={onClose} onClick={(e) => { if (e.target === dialog.current) dialog.current.close() }}>
      <input
        autoFocus type="text" role="combobox" aria-expanded="true" aria-controls="palette-list" aria-activedescendant={matches.length ? `palette-${chosen}` : undefined}
        aria-label="Search" placeholder="Find a page, symbol or account" value={query}
        onChange={(e) => { setQuery(e.target.value); setIndex(0) }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setIndex(Math.min(chosen + 1, matches.length - 1)) }
          if (e.key === 'ArrowUp') { e.preventDefault(); setIndex(Math.max(chosen - 1, 0)) }
          if (e.key === 'Enter') { e.preventDefault(); run(matches[chosen]) }
        }}
      />
      {matches.length
        ? (
          <ul id="palette-list" role="listbox" ref={list} aria-label="Results">
            {matches.map((c, i) => (
              <li key={c.kind + c.label} id={`palette-${i}`} role="option" aria-selected={i === chosen} className="menu-item" onPointerMove={() => setIndex(i)} onClick={() => run(c)}>
                <span>{c.label}</span><span>{c.kind}</span>
              </li>
            ))}
          </ul>
        )
        : <p className="hint">Nothing matches. Try a ticker such as NQ or AAPL.</p>}
    </dialog>
  )
}
