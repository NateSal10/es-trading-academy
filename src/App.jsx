import { lazy, Suspense, useEffect, useState } from 'react'
import { useAuth } from './hooks/useAuth'
import { supabase } from './lib/supabase'
import { goTo, useTab } from './lib/hooks'
import useStore from './store'
import useDesk from './store/desk'
import Header from './components/Header'
import CommandPalette from './components/CommandPalette'
import TradeRunner from './components/TradeRunner'
import AccountsDialog from './components/accounts/AccountsDialog'
import Toasts from './components/ui/Toasts'
import ErrorBoundary from './components/ErrorBoundary'

const AuthPage = lazy(() => import('./components/auth/AuthPage'))
const DashboardPage = lazy(() => import('./components/dashboard/DashboardPage'))
const PracticePage = lazy(() => import('./components/practice/PracticePage'))
const BacktestPage = lazy(() => import('./components/backtest/BacktestPage'))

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
    if (userId) {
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
          ? <AuthPage recovering={auth.recovering} onRecovered={auth.doneRecovering} />
          : <Workspace auth={auth} userId={userId} />}
      </Suspense>
      <Toasts />
    </ErrorBoundary>
  )
}

function Workspace({ auth, userId }) {
  const tab = useTab()
  const owner = useStore((s) => s.owner)
  const ready = useStore((s) => s.ready)
  const loadError = useStore((s) => s.loadError)
  const [managing, setManaging] = useState(false)
  const retry = () => useStore.getState().hydrate(userId)

  // This device has nothing for this person yet, so there is nothing right to show until it loads.
  if (!ready && owner !== userId) {
    return loadError
      ? <Notice title="Your data didn’t load" action={<button type="button" className="btn btn-primary" onClick={retry}>Try again</button>}>Check your connection. Nothing has been changed.</Notice>
      : <main className="center"><p className="quiet">Loading your accounts…</p></main>
  }

  const manage = () => setManaging(true)
  return (
    <>
      <Header tab={tab} email={auth.user.email} onSignOut={auth.signOut} onManageAccounts={manage} />
      {loadError && (
        <div className="banner" role="alert">
          You’re working offline. New trades are kept on this device until your data loads.
          <button type="button" className="link" onClick={retry}>Try again</button>
        </div>
      )}
      <ErrorBoundary resetKey={tab}>
        <Suspense fallback={<main className="center"><p className="quiet">Loading…</p></main>}>
          {tab === 'dashboard' && <DashboardPage onManageAccounts={manage} />}
          {tab === 'practice' && <PracticePage />}
          {tab === 'backtest' && <BacktestPage />}
        </Suspense>
      </ErrorBoundary>
      <TradeRunner />
      <CommandPalette goTo={goTo} onManageAccounts={manage} onSignOut={auth.signOut} />
      {managing && <AccountsDialog onClose={() => setManaging(false)} />}
    </>
  )
}
