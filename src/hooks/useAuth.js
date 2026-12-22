import { useCallback, useEffect, useState } from 'react'
import { forgetSession, storedUser, supabase } from '../lib/supabase'

const RECOVERING = 'tradeforge-recovering'
const remembered = () => { try { return !!sessionStorage.getItem(RECOVERING) } catch { return false } }
const remember = (on) => { try { if (on) sessionStorage.setItem(RECOVERING, '1'); else sessionStorage.removeItem(RECOVERING) } catch { /* lasts until reload */ } }

// An emailed link or Google sign-in is about to say who this is, so don't guess.
const arriving = () => /[#&?](access_token|code)=/.test(window.location.hash + window.location.search)

export function useAuth() {
  // Start from the last known user so the app opens at once, with or without a connection. If the
  // server then says that sign-in is no longer good, SIGNED_OUT follows.
  const [user, setUser] = useState(() => (supabase && !arriving() ? storedUser() : null))
  const [loading, setLoading] = useState(!!supabase && !user)
  const [recovering, setRecovering] = useState(remembered)

  useEffect(() => {
    if (!supabase) return
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      // Following a reset link signs you in, but what you came for is a new password.
      if (event === 'PASSWORD_RECOVERY') { remember(true); setRecovering(true) }
      if (event === 'SIGNED_OUT') {
        remember(false)
        setRecovering(false)
        setUser(null)
      } else if (session) setUser((old) => (old?.id === session.user.id ? old : session.user))
      else setUser(storedUser()) // no answer from the server, which isn't the same as signed out
      setLoading(false)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  const signOut = useCallback(async () => {
    const failed = await Promise.race([
      supabase.auth.signOut().then(({ error }) => !!error, () => true),
      new Promise((done) => { setTimeout(() => done(true), 4000) }),
    ])
    if (!failed) return
    // Offline: the server can't be told, but this device can still forget.
    forgetSession()
    remember(false)
    setRecovering(false)
    setUser(null)
  }, [])

  const doneRecovering = useCallback(() => { remember(false); setRecovering(false) }, [])
  return { user, loading, recovering, doneRecovering, signOut }
}
