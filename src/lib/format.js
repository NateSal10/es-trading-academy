const MINUS = '\u2212'

/** $1,250 or −$1,250. Pass sign to get +$1,250 as well. Cents appear only when there are some. */
export function money(n, { sign = false, cents = 'auto' } = {}) {
  if (n == null || !Number.isFinite(n)) return '–'
  const rounded = Math.round(n * 100) / 100
  const abs = Math.abs(rounded)
  const digits = cents === 'auto' ? (Number.isInteger(abs) ? 0 : 2) : cents ? 2 : 0
  const text = abs.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
  if (/^[0.,]+$/.test(text)) return `$${text}`
  return `${rounded < 0 ? MINUS : sign ? '+' : ''}$${text}`
}

export const signedMoney = (n, options) => money(n, { sign: true, ...options })

export function price(n, digits = 2) {
  if (n == null || !Number.isFinite(n)) return '–'
  return n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

export function signed(n, digits = 2) {
  if (n == null || !Number.isFinite(n)) return '–'
  const text = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
  if (/^[0.,]+$/.test(text)) return text
  return `${n < 0 ? MINUS : '+'}${text}`
}

export const rMultiple = (r) => (r == null || !Number.isFinite(r) ? '–' : `${signed(r, 1)}R`)
export const percent = (n, digits = 0) => (n == null || !Number.isFinite(n) ? '–' : `${n.toFixed(digits)}%`)
export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

/** Class name for a value where the sign carries meaning. */
export const tone = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : 'flat')

export function duration(minutes) {
  const m = Math.max(0, Math.round(minutes))
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`
  const d = Math.floor(h / 24)
  return h % 24 ? `${d}d ${h % 24}h` : `${d}d`
}
