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
export const markReturning = () => safeStorage.setItem(RETURNING, '1')
