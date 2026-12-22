import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { catchFocus } from '../../lib/hooks'
import { useToasts } from '../../store/toast'

export default function Toasts() {
  const toasts = useToasts((s) => s.toasts)
  const host = useToasts((s) => s.host)
  const list = (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => <Toast key={t.id} toast={t} />)}
    </div>
  )
  return host ? createPortal(list, host) : list
}

function Toast({ toast: t }) {
  const { dismiss } = useToasts.getState()
  const from = useRef(null) // what had focus before this did
  const leave = () => {
    dismiss(t.id)
    catchFocus(() => (from.current?.isConnected ? from.current : document.querySelector('dialog[open] button, main button, main a')))
  }
  const [held, setHeld] = useState(false) // don't take it away while someone is reading or reaching for it
  useEffect(() => {
    if (held) return
    const timer = setTimeout(() => dismiss(t.id), t.ms)
    return () => clearTimeout(timer)
  }, [held, t, dismiss])
  return (
    <div
      className="toast" data-tone={t.tone} data-fill={t.fill || undefined}
      onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={(e) => { setHeld(true); if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) from.current = e.relatedTarget }} onBlur={() => setHeld(false)}
    >
      <p className="num">{t.message}</p>
      {t.action && <button type="button" className="link" onClick={() => { t.action.run(); leave() }}>{t.action.label}</button>}
      <button type="button" className="icon-btn" aria-label="Dismiss" onClick={leave}><X size={16} /></button>
    </div>
  )
}
