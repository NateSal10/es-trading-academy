import { createClient } from '@supabase/supabase-js'
import { safeStorage } from './storage'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

const storageKey = url && `sb-${new URL(url).hostname.split('.')[0]}-auth-token`

// Supabase keeps the sign-in in localStorage, but gives up on reading it too when there is no room to
// write. This carries on with what is there, and holds anything that doesn't fit until the tab closes.
const memory = new Map()
const storage = {
  getItem: (key) => memory.get(key) ?? safeStorage.getItem(key),
  setItem: (key, value) => { if (safeStorage.setItem(key, value)) memory.delete(key); else memory.set(key, value) },
  removeItem: (key) => { memory.delete(key); safeStorage.removeItem(key) },
}

/** Why an emailed link didn't work, if one brought us here. Read before Supabase clears the address. */
export const linkError = readLinkError()

function readLinkError() {
  if (typeof window === 'undefined') return null
  const hash = new URLSearchParams(window.location.hash.slice(1))
  const params = hash.has('error') ? hash : new URLSearchParams(window.location.search)
  if (!params.has('error')) return null
  window.history.replaceState(null, '', window.location.pathname)
  return /expired|invalid/i.test(`${params.get('error_code')} ${params.get('error_description')}`)
    ? 'That link has expired or was already used. Sign in below, or sign up again to get a code.'
    : params.get('error_description') || 'That link didn’t work. Sign in below, or sign up again to get a code.'
}

// Without these the app can't sign anyone in. App.jsx checks for null and says so, because
// createClient would otherwise throw and leave a blank page.
export const supabase = url && key ? createClient(url, key, { auth: { storageKey, storage } }) : null

/** The user this device was last signed in as, even if the server can't be reached to confirm it. */
export function storedUser() {
  try { return JSON.parse(storage.getItem(storageKey))?.user ?? null } catch { return null }
}

export function forgetSession() {
  for (const suffix of ['', '-code-verifier', '-user']) storage.removeItem(storageKey + suffix)
}
