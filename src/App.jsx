import { lazy, Suspense, useEffect, useState } from 'react'
import { useAuth } from './hooks/useAuth'
import { supabase } from './lib/supabase'
import { goTo, manageAccounts, useTab } from './lib/hooks'
import { markReturning } from './lib/browser'
import useStore from './store'
import useDesk from './store/desk'
import { toast, useToasts } from './store/toast'
import Header from './components/Header'
import CommandPalette from './components/CommandPalette'
import TradeRunner from './components/TradeRunner'
import AccountsDialog from './components/accounts/AccountsDialog'
import ProfileDialog from './components/accounts/ProfileDialog'
import Toasts from './components/ui/Toasts'
import ErrorBoundary from './components/ErrorBoundary'

const AuthPage = lazy(() => import('./components/auth/AuthPage'))
const DashboardPage = lazy(() => import('./components/dashboard/DashboardPage'))
const PracticePage = lazy(() => import('./components/practice/PracticePage'))

function Notice({ title, children, action }) {
  return <main className="center"><div><h1>{title}</h1><p className="quiet">{children}</p>{action}</div></main>
}

export default function App() {
  const auth = useAuth()
  const userId = auth.user?.id
  const { loading } = auth

  useEffect(() => {
    // Wait until we know who, if anyone, is signed in. Clearing before that would wipe saved work.
    if (loading) return
    useToasts.getState().dropActions()
    if (userId) {
      markReturning()
      useDesk.getState().claim(userId)
      useStore.getState().hydrate(userId)
    } else useStore.getState().release()
  }, [loading, userId])

  if (!supabase) {
    return <Notice title="Sign-in isn’t set up">Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to the environment, then build again.</Notice>
  }
  if (loading) return <main className="center"><p className="quiet">Loading…</p></main>

  return (
    <ErrorBoundary resetKey={userId}>
      <Suspense fallback={<main className="center"><p className="quiet">Loading…</p></main>}>
        {!userId || auth.recovering
          ? <AuthPage recovering={auth.recovering && !!userId} onRecovered={auth.doneRecovering} />
          : <Workspace auth={auth} userId={userId} />}
      </Suspense>
      <Toasts />
    </ErrorBoundary>
  )
}

async function leave(signOut) {
  const saved = await useStore.getState().finishSaving()
  await signOut()
  if (!saved) toast('Signed out before everything was saved. Your changes are kept on this device and will be saved when you sign in here again.', { tone: 'warn', ms: 15000 })
}

function Workspace({ auth, userId }) {
  const tab = useTab()
  const owner = useStore((s) => s.owner)
  const ready = useStore((s) => s.ready)
  const loadError = useStore((s) => s.loadError)
  const [managing, setManaging] = useState(null) // { reset } names an account to start over
  const [profile, setProfile] = useState(false)
  const retry = () => useStore.getState().hydrate(userId)

  useEffect(() => {
    const open = (e) => setManaging(e.detail ?? {})
    window.addEventListener('manage-accounts', open)
    return () => window.removeEventListener('manage-accounts', open)
  }, [])

  // This device has nothing for this person yet, so there is nothing right to show until it loads.
  if (!ready && owner !== userId) {
    return loadError
      ? <Notice title="Your data didn’t load" action={<div className="modal-actions"><button type="button" className="btn btn-primary" onClick={retry}>Try again</button><button type="button" className="btn" onClick={() => leave(auth.signOut)}>Sign out</button></div>}>Check your connection. Nothing has been changed.</Notice>
      : <main className="center"><p className="quiet">Loading your accounts…</p></main>
  }

  const signOut = () => leave(auth.signOut)
  return (
    <>
      <Header tab={tab} email={auth.user.email} onSignOut={signOut} onManageAccounts={manageAccounts} onProfile={() => setProfile(true)} />
      {loadError && (
        <div className="banner" role="alert">
          Your saved data can’t be reached. New trades are kept on this device and saved once it can.
          <button type="button" className="link" onClick={retry}>Try again</button>
        </div>
      )}
      <ErrorBoundary resetKey={tab}>
        <Suspense fallback={<main className="center"><p className="quiet">Loading…</p></main>}>
          {tab === 'dashboard' && <DashboardPage />}
          {tab === 'practice' && <PracticePage />}
        </Suspense>
      </ErrorBoundary>
      <TradeRunner />
      <CommandPalette goTo={goTo} onManageAccounts={manageAccounts} onProfile={() => setProfile(true)} onSignOut={signOut} />
      {managing && <AccountsDialog reset={managing.reset} onClose={() => setManaging(null)} />}
      {profile && <ProfileDialog user={auth.user} onDeleted={auth.signOut} onClose={() => setProfile(false)} />}
    </>
  )
}
