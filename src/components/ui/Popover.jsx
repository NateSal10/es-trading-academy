import { useEffect, useRef, useState } from 'react'

/** A button that opens a panel. `children` may be a function given `close`. */
export default function Popover({ label, button, className = 'btn btn-small', align = 'start', panelClass = '', children }) {
  const [open, setOpen] = useState(false)
  const host = useRef(null)
  const trigger = useRef(null)

  useEffect(() => {
    if (!open) return
    const button = trigger.current
    const onDown = (e) => { if (!host.current?.contains(e.target)) setOpen(false) }
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      setOpen(false)
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('keydown', onKey, true)
      // Focus was on something in the panel, which has gone.
      if (document.activeElement === document.body) button?.focus()
    }
  }, [open])

  return (
    // Tabbing out of the panel closes it, so it is never left covering the page.
    <div className="popover-host" ref={host} onBlur={(e) => { if (e.relatedTarget && !host.current.contains(e.relatedTarget)) setOpen(false) }}>
      <button ref={trigger} type="button" className={className} aria-label={label} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {button}
      </button>
      {open && (
        <div className={`popover ${panelClass}`} data-align={align} role="group" aria-label={label}>
          {typeof children === 'function' ? children(() => setOpen(false)) : children}
        </div>
      )}
    </div>
  )
}
