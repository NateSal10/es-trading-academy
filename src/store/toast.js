import { create } from 'zustand'

let next = 1

export const useToasts = create((set) => ({
  toasts: [],
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}))

/** Show a short message. `tone` is 'info', 'up', 'down' or 'warn'. */
export function toast(message, { tone = 'info', action = null, ms = 5000 } = {}) {
  const id = next++
  useToasts.setState((s) => ({ toasts: [...s.toasts.filter((t) => t.message !== message), { id, message, tone, action }].slice(-3) }))
  setTimeout(() => useToasts.getState().dismiss(id), ms)
  return id
}
