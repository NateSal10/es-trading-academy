import { useState } from 'react'
import '../../styles/auth.css'
import { linkError, supabase } from '../../lib/supabase'
import { catchFocus } from '../../lib/hooks'
import { Mark } from '../ui/Icon'

const TEXT = {
  signin: { title: 'Sign in', button: 'Sign in', busy: 'Signing in…' },
  signup: { title: 'Create your account', button: 'Create account', busy: 'Creating account…' },
  forgot: { title: 'Reset your password', button: 'Send reset link', busy: 'Sending…' },
  recover: { title: 'Choose a new password', button: 'Save password', busy: 'Saving…' },
}

/** Say what actually went wrong, in words that help. */
function explain(error) {
  const message = error?.message ?? ''
  if (/invalid login credentials/i.test(message)) return 'That email and password don’t match.'
  if (/email not confirmed/i.test(message)) return 'Confirm your email first. The link is in your inbox.'
  if (/already registered/i.test(message)) return 'There’s already an account with that email. Try signing in.'
  if (/different from the old/i.test(message)) return 'Choose a password you haven’t used here before.'
  if (/rate limit|too many|only request this after/i.test(message) || error?.status === 429) return 'Too many tries. Wait a minute, then try again.'
  // It answered, but something behind it is down, so the connection here isn't the problem.
  if (error?.status >= 500) return `The sign-in service is having trouble (error ${error.status}). Wait a minute, then try again.`
  if (/fetch|network/i.test(message) || error?.name === 'AuthRetryableFetchError') return 'Couldn’t reach the server. Check your connection and try again.'
  return message || 'That didn’t work. Try again.'
}

export default function AuthPage({ recovering, onRecovered }) {
  const [chosen, setMode] = useState('signin')
  const mode = recovering ? 'recover' : chosen
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(linkError)
  const [message, setMessage] = useState(null)
  const text = TEXT[mode]
  const go = (next) => { setMode(next); setError(null); setMessage(null); catchFocus(() => document.querySelector('.auth-form input')) }

  const actions = {
    signin: () => supabase.auth.signInWithPassword({ email, password }),
    signup: async () => {
      const result = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin } })
      if (!result.error && !result.data.session) {
        // Supabase answers the same way for an address that already has an account, by design.
        setMessage(`Check ${email} for a link to finish. If you already have an account, sign in instead.`)
      }
      return result
    },
    forgot: async () => {
      const result = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })
      if (!result.error) setMessage(`If ${email} has an account, a reset link is on its way.`)
      return result
    },
    recover: async () => {
      const result = await supabase.auth.updateUser({ password })
      if (!result.error) onRecovered()
      return result
    },
  }

  const run = async (action) => {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const { error: failure } = await action()
      if (failure) setError(explain(failure))
    } catch (failure) {
      setError(explain(failure))
    } finally {
      setBusy(false)
    }
  }

  const creating = mode === 'signup' || mode === 'recover'
  return (
    <div className="auth">
      <main className="auth-form">
        <div className="brand"><Mark size={26} /><span>TradeForge</span></div>
        <div className="auth-inner">
          <h1>{message ? 'Check your email' : text.title}</h1>
          <div role="status">{message && <p className="auth-done">{message}</p>}</div>
          {!message && (
            <>
              <form onSubmit={(e) => { e.preventDefault(); run(actions[mode]) }}>
                {mode !== 'recover' && (
                  <div className="field">
                    <label htmlFor="email">Email</label>
                    <input id="email" className="input" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value.trim())} />
                  </div>
                )}
                {mode !== 'forgot' && (
                  <div className="field">
                    <div className="auth-label">
                      <label htmlFor="password">{mode === 'recover' ? 'New password' : 'Password'}</label>
                      <button type="button" className="link small" aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible((v) => !v)}>{visible ? 'Hide' : 'Show'}</button>
                    </div>
                    <input
                      id="password" className="input" type={visible ? 'text' : 'password'} required minLength={creating ? 8 : undefined}
                      autoComplete={creating ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} aria-describedby={creating ? 'password-hint' : undefined}
                    />
                    {creating && <span className="hint" id="password-hint">At least 8 characters.</span>}
                  </div>
                )}
                {error && <p className="notice" data-tone="down" role="alert">{error}</p>}
                <button className="btn btn-primary btn-wide" disabled={busy}>{busy ? text.busy : text.button}</button>
              </form>
              {(mode === 'signin' || mode === 'signup') && (
                <button type="button" className="btn btn-wide" disabled={busy} onClick={() => run(() => supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } }))}>
                  Continue with Google
                </button>
              )}
            </>
          )}
          <div className="auth-links">
            {mode === 'signin' && <><button type="button" className="link" onClick={() => go('signup')}>Create an account</button><button type="button" className="link" onClick={() => go('forgot')}>Forgot password?</button></>}
            {(mode === 'signup' || mode === 'forgot') && <button type="button" className="link" onClick={() => go('signin')}>Back to sign in</button>}
          </div>
        </div>
      </main>
      <aside className="auth-side">
        <div className="auth-cards" aria-hidden="true">
          <PitCard side="LONG" rows={[['2', 'MAR ES', '6,790.25', '9:34'], ['1', 'MAR ES', '6,784.50', '9:52'], ['3', 'MAR NQ', '24,960.00', '10:15']]} />
          <PitCard side="SHORT" rows={[['2', 'MAR ES', '6,804.75', '9:47'], ['1', 'MAR ES', '6,797.00', '10:08'], ['3', 'MAR NQ', '25,042.50', '11:02']]} />
        </div>
        <p>Practise index futures on live or replayed charts, keep to your account’s loss limits, and test your rules on past prices. No real money moves.</p>
      </aside>
    </div>
  )
}

/** A floor trader's card: buys are written on the blue side, sells on the red. */
function PitCard({ side, rows }) {
  return (
    <div className="pit-card" data-side={side}>
      <div className="pit-head"><b>{side === 'LONG' ? 'Bought' : 'Sold'}</b></div>
      <table>
        <thead><tr><th>Cars</th><th>Month</th><th>Price</th><th>Time</th></tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r[3]}>{r.map((cell, i) => <td key={i} className="num">{cell}</td>)}</tr>)}
          <tr><td>&nbsp;</td><td /><td /><td /></tr>
          <tr><td>&nbsp;</td><td /><td /><td /></tr>
        </tbody>
      </table>
    </div>
  )
}
