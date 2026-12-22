import { X } from 'lucide-react'
import { useToasts } from '../../store/toast'

export default function Toasts() {
  const { toasts, dismiss } = useToasts()
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="toast" data-tone={t.tone}>
          <p className="num">{t.message}</p>
          {t.action && <button type="button" className="link" onClick={() => { t.action.run(); dismiss(t.id) }}>{t.action.label}</button>}
          <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => dismiss(t.id)}><X size={16} /></button>
        </div>
      ))}
    </div>
  )
}
