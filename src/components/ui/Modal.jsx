import { useEffect, useId, useRef } from 'react'
import { X } from 'lucide-react'
import { useToasts } from '../../store/toast'

/** A native dialog: focus is trapped, Escape closes it, and focus returns to where it was. */
export default function Modal({ title, onClose, children, width }) {
  const ref = useRef(null)
  const heading = useId()
  useEffect(() => {
    const dialog = ref.current
    if (!dialog.open) dialog.showModal()
    useToasts.setState({ host: dialog })
    return () => useToasts.setState((s) => (s.host === dialog ? { host: null } : {}))
  }, [])
  // Close only on a press that both starts and ends on the backdrop, not a text selection that strays.
  const pressed = useRef(false)
  return (
    <dialog
      ref={ref} className="modal" aria-labelledby={heading} style={width && { width: `min(${width}px, calc(100vw - 24px))` }}
      onClose={onClose}
      onPointerDown={(e) => { pressed.current = e.target === ref.current }}
      onClick={(e) => { if (pressed.current && e.target === ref.current) ref.current.close() }}
    >
      <div className="modal-head">
        <h2 id={heading}>{title}</h2>
        <button type="button" className="icon-btn" aria-label="Close" onClick={() => ref.current.close()}><X size={18} /></button>
      </div>
      <div className="modal-body">{children}</div>
    </dialog>
  )
}

export function Confirm({ title, children, action, cancel = 'Cancel', onConfirm, onClose }) {
  return (
    <Modal title={title} onClose={onClose} width={440}>
      <div>{children}</div>
      <div className="modal-actions">
        <button type="button" className="btn" onClick={onClose}>{cancel}</button>
        <button type="button" className="btn btn-danger" onClick={() => { onConfirm(); onClose() }}>{action}</button>
      </div>
    </Modal>
  )
}
