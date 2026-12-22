import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

export function useAuth() {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(!!supabase)
  const [recovering, setRecovering] = useState(false)

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession()
      .then(({ data }) => setSession(data?.session ?? null))
      .catch(() => setSession(null))
      .finally(() => setLoading(false))
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      // Following a reset link signs you in, but what you came for is a new password.
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
      if (event === 'SIGNED_OUT') setRecovering(false)
      // Token refreshes hand back a new object every hour; keep the old one if the user is the same.
      setSession((old) => (old?.user?.id === next?.user?.id && old ? old : next))
    })
    return () => data.subscription.unsubscribe()
  }, [])

  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut()
    // Offline or already expired: still forget the session on this device.
    if (error) await supabase.auth.signOut({ scope: 'local' })
  }, [])

  return { session, user: session?.user ?? null, loading, recovering, doneRecovering: () => setRecovering(false), signOut }
}
