// Links tapped inside TikTok, Instagram and the like open in a small browser built into that app.
// Google refuses to sign anyone in there, so the sign-up page has to know.

import { safeStorage } from './storage'

const APPS = [
  [/musical_ly|BytedanceWebview|TikTok|trill_/i, 'TikTok'],
  [/Instagram/i, 'Instagram'],
  [/FBAN|FBAV|FB_IAB/, 'Facebook'],
  [/Snapchat/i, 'Snapchat'],
  [/Twitter/i, 'X'],
  [/LinkedInApp/i, 'LinkedIn'],
  [/Pinterest/i, 'Pinterest'],
  [/\bLine\//i, 'LINE'],
]

/** The app whose built-in browser this is, 'this app' if it can't be named, or null in a normal browser. */
export function inAppBrowser(agent, standalone = false) {
  const known = APPS.find(([pattern]) => pattern.test(agent))
  if (known) return known[1]
  if (/; wv\)/.test(agent)) return 'this app'
  // Every real browser on an iPhone says Safari somewhere, and only a page saved to the home screen doesn't.
  if (/iPhone|iPad|iPod/.test(agent) && !/Safari\//.test(agent) && !standalone) return 'this app'
  return null
}

const RETURNING = 'tradeforge-returning'
/** Someone has signed in here before, so meet them with sign in rather than sign up. */
export const isReturning = () => !!safeStorage.getItem(RETURNING)
export const markReturning = () => { safeStorage.setItem(RETURNING, '1'); saveWait(null) }

// People leave to find the code we emailed them, and a browser built into another app may start
// again when they come back. So remember who is waiting for one, for as long as it works.
const WAITING = 'tradeforge-waiting'
const CODE_LASTS = 3600000
export const saveWait = (wait) => { if (wait) safeStorage.setItem(WAITING, JSON.stringify(wait)); else safeStorage.removeItem(WAITING) }
/** { kind, email, at } if a code was sent within the hour and hasn't been used, or null. */
export function savedWait() {
  try {
    const wait = JSON.parse(safeStorage.getItem(WAITING))
    if (wait?.email && Date.now() - wait.at < CODE_LASTS) return wait
  } catch { /* nothing we can use */ }
  saveWait(null)
  return null
}
