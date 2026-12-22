import { create } from 'zustand'

let next = 1

export const useToasts = create((set) => ({
  toasts: [],
  host: null, // the open dialog, if any: nothing outside it can be clicked
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  /** Undo buttons mean nothing once someone else is signed in. */
  dropActions: () => set((s) => ({ toasts: s.toasts.filter((t) => !t.action) })),
}))

/** Show a short message. `tone` is 'info', 'up', 'down' or 'warn'. Ones with a button stay longer.
 * `fill` marks news of an order, which the practice page already shows, so there it is only read out. */
export function toast(message, { tone = 'info', action = null, fill = false, ms = action ? 20000 : 5000 } = {}) {
  const id = next++
  useToasts.setState((s) => ({
    toasts: [...s.toasts.filter((t) => t.action || t.message !== message), { id, message, tone, action, fill, ms }].slice(-3),
  }))
  return id
}
