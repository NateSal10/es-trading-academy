import { useId, useRef, useState } from 'react'
import { price } from '../../lib/format'

const show = (value, grouped, asPrice) => {
  if (value == null || Number.isNaN(value)) return ''
  if (asPrice) return price(value)
  return grouped ? value.toLocaleString('en-US', { maximumFractionDigits: 2 }) : String(value)
}

/**
 * A number you can type or step. Reports NaN while empty or unreadable, so the form that owns it
 * can say what is wrong instead of silently using an old value. `error` is shown under the field;
 * `invalid` marks it when the message is somewhere else.
 */
export function NumberField({ label, value, onChange, step = 1, min, max, unit, invalid, error, hint, digits = 2, disabled, onCommit, asPrice }) {
  const [text, setText] = useState(null)
  const id = useId()
  const dollars = unit === '$'
  const clamp = (n) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n))
  const nudge = (d) => {
    const from = Number.isFinite(value) ? value : (min ?? 0)
    const next = +clamp(Math.round(from / step) * step + d * step).toFixed(digits)
    setText(null)
    onChange(next)
    onCommit?.(next)
  }
  const outside = !disabled && value != null && !(value >= (min ?? -Infinity) && value <= (max ?? Infinity))
  const wrong = !!(invalid || error || outside)
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="number" data-invalid={wrong}>
        {dollars && <span className="number-unit" aria-hidden="true">$</span>}
        <input
          id={id} className="num" type="text" inputMode="decimal" autoComplete="off" disabled={disabled}
          value={text ?? show(value, dollars, asPrice)} aria-invalid={wrong}
          aria-describedby={[error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ') || undefined}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            const raw = e.target.value
            setText(raw)
            const n = raw.trim() === '' ? NaN : Number(raw.replace(/[,$\s]/g, ''))
            onChange(Number.isFinite(n) ? n : NaN)
          }}
          onBlur={() => { if (text !== null) onCommit?.(value); setText(null) }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') { e.preventDefault(); nudge(1) }
            if (e.key === 'ArrowDown') { e.preventDefault(); nudge(-1) }
            if (e.key === 'Enter' && onCommit) onCommit(value)
          }}
        />
        {unit && !dollars && <span className="number-unit">{unit}</span>}
        <button type="button" tabIndex={-1} aria-label={`Lower ${label.toLowerCase()}`} disabled={disabled || (min != null && value <= min)} onClick={() => nudge(-1)}>−</button>
        <button type="button" tabIndex={-1} aria-label={`Raise ${label.toLowerCase()}`} disabled={disabled || (max != null && value >= max)} onClick={() => nudge(1)}>+</button>
      </div>
      {error && <span className="error" id={`${id}-error`} role="alert">{error}</span>}
      {hint && <span className="hint num" id={`${id}-hint`}>{hint}</span>}
    </div>
  )
}

/** A row of choices where exactly one is on. Arrow keys move between them. */
export function Segmented({ label, value, options, onChange, className = 'segmented' }) {
  const ref = useRef(null)
  const move = (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!step) return
    e.preventDefault()
    const i = options.findIndex((o) => o.value === value)
    const next = (i + step + options.length) % options.length
    onChange(options[next].value)
    ref.current.children[next].focus()
  }
  return (
    <div className={className} role="radiogroup" aria-label={label} ref={ref} onKeyDown={move}>
      {options.map((o, i) => (
        <button
          key={o.value} type="button" role="radio" aria-checked={o.value === value} title={o.title} data-shortcut={o.shortcut}
          tabIndex={o.value === value || (i === 0 && !options.some((x) => x.value === value)) ? 0 : -1}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Check({ label, checked, onChange, disabled, hint }) {
  const id = useId()
  return (
    <>
      <label className="check">
        <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-describedby={hint ? id : undefined} />
        {label}
      </label>
      {hint && <p className="hint check-hint" id={id}>{hint}</p>}
    </>
  )
}

export function Select({ label, value, onChange, options, hideLabel, ...rest }) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id} className={hideLabel ? 'sr-only' : undefined}>{label}</label>
      <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value)} {...rest}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  )
}
