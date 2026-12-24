import { useEffect, useState } from 'react'
import '../../styles/auth.css'
import { linkError, supabase } from '../../lib/supabase'
import { catchFocus, useNow } from '../../lib/hooks'
import { inAppBrowser, isReturning, savedWait, saveWait } from '../../lib/browser'
import { useTheme } from '../../lib/theme'
import { Mark } from '../ui/Icon'
import { explain } from './explain'

const TEXT = {
  signin: { title: 'Sign in', button: 'Sign in', busy: 'Signing in…' },
  signup: { title: 'Create your account', button: 'Create account', busy: 'Creating account…' },
  forgot: { title: 'Reset your password', button: 'Send code', busy: 'Sending…' },
  recover: { title: 'Choose a new password', button: 'Save password', busy: 'Saving…' },
}

const app = inAppBrowser(navigator.userAgent, !!navigator.standalone)
const RESEND = 60 // seconds before Supabase will send the same person another email

export default function AuthPage({ recovering, onRecovered }) {
  const [chosen, setMode] = useState(() => (linkError || isReturning() ? 'signin' : 'signup'))
  const mode = recovering ? 'recover' : chosen
  const [sent, setSent] = useState(savedWait) // { kind, email, at } while there is a code to type in
  const waiting = recovering ? null : sent
  const [email, setEmail] = useState(sent?.email ?? '')
  const [password, setPassword] = useState('')
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(linkError)
  const [unconfirmed, setUnconfirmed] = useState(false)
  const text = TEXT[mode]
  const focusForm = () => catchFocus(() => document.querySelector('.auth-form input'))
  const wait = (next) => { setSent(next); saveWait(next); setUnconfirmed(false) }
  const go = (next) => { setMode(next); setError(null); wait(null); focusForm() }

  // Coming back from Google with the back button brings the page back as it was left, still busy.
  useEffect(() => {
    const back = (e) => { if (e.persisted) setBusy(false) }
    window.addEventListener('pageshow', back)
    return () => window.removeEventListener('pageshow', back)
  }, [])

  // The form goes away once an email is sent, and again once its code is typed in, and takes the focus with it.
  // On a phone it also leaves people below the line that says what to do next.
  useEffect(() => {
    if (!sent) return
    const heading = document.querySelector('.auth-form h2')
    const { top, bottom } = heading.getBoundingClientRect()
    if (top < 0 || bottom > window.innerHeight) heading.scrollIntoView()
    catchFocus(() => heading)
  }, [sent])
  useEffect(() => { if (recovering) focusForm() }, [recovering])

  const home = window.location.origin
  const mail = {
    signup: () => supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo: home } }),
    forgot: () => supabase.auth.resetPasswordForEmail(email, { redirectTo: home }),
  }
  const send = async (kind, action = mail[kind]) => {
    const result = await action()
    // No session means the address has to be confirmed first.
    if (!result.error && !result.data?.session) wait({ kind, email, at: Date.now() })
    return result
  }
  const actions = {
    signin: () => supabase.auth.signInWithPassword({ email, password }),
    signup: () => send('signup', () => supabase.auth.signUp({ email, password, options: { emailRedirectTo: home } })),
    forgot: () => send('forgot'),
    recover: async () => {
      const result = await supabase.auth.updateUser({ password })
      if (result.error) return result
      // Whoever else knew the old password is signed out with it.
      await supabase.auth.signOut({ scope: 'others' }).catch(() => {})
      onRecovered()
      return result
    },
  }

  const run = async (action) => {
    setBusy(true)
    setError(null)
    try {
      const { error: failure } = await action()
      if (failure) {
        setError(explain(failure, !app))
        setUnconfirmed(failure.code === 'email_not_confirmed' || /email not confirmed/i.test(failure.message))
      }
    } catch (failure) {
      setError(explain(failure, !app))
    } finally {
      setBusy(false)
    }
  }

  const creating = mode === 'signup' || mode === 'recover'
  const joining = mode === 'signin' || mode === 'signup'
  const check = (token) => run(() => supabase.auth.verifyOtp({ email, token, type: sent.kind === 'signup' ? 'email' : 'recovery' }))
  const form = (
    <section className="auth-form" aria-label={waiting ? 'Check your email' : text.title}>
      <h2 tabIndex={-1}>{waiting ? 'Check your email' : text.title}</h2>
      <div role="status">{waiting && <p>{waiting.kind === 'signup' ? <>We’ve sent a code to <b>{email}</b>. Type it in to finish signing up.</> : <>If <b>{email}</b> has an account, a code is on its way. Type it in to choose a new password.</>}</p>}</div>
      {waiting
        ? <Sent sent={waiting} busy={busy} error={error} onCode={check} onResend={() => run(() => send(sent.kind))} onChange={() => { wait(null); setError(null); focusForm() }} />
        : (
          <>
            {joining && (app
              ? <InApp app={app} />
              : (
                <button type="button" className="btn btn-wide" disabled={busy} onClick={() => run(() => supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: home } }))}>
                  Continue with Google
                </button>
              ))}
            {joining && !app && <p className="auth-or quiet small">or use your email</p>}
            <form onSubmit={(e) => { e.preventDefault(); run(actions[mode]) }}>
              {mode !== 'recover' && (
                <div className="field">
                  <label htmlFor="email">Email</label>
                  <input id="email" className="input" type="email" required maxLength={254} autoComplete="email" autoCapitalize="none" spellCheck="false" value={email} onChange={(e) => setEmail(e.target.value.trim())} />
                </div>
              )}
              {mode !== 'forgot' && (
                <div className="field auth-password">
                  <label htmlFor="password">{mode === 'recover' ? 'New password' : 'Password'}</label>
                  <input
                    id="password" className="input" type={visible ? 'text' : 'password'} required minLength={creating ? 8 : undefined} maxLength={72} autoCapitalize="none" spellCheck="false"
                    autoComplete={creating ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} aria-describedby={creating ? 'password-hint' : undefined}
                  />
                  <button type="button" className="link small" aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible((v) => !v)}>{visible ? 'Hide' : 'Show'}</button>
                  {creating && <span className="hint" id="password-hint">At least 8 characters.</span>}
                </div>
              )}
              {error && (
                <div className="notice" data-tone="down" role="alert">
                  <p>{error}</p>
                  {unconfirmed && <button type="button" className="btn btn-small" disabled={busy} onClick={() => { setError(null); wait({ kind: 'signup', email, at: 0 }) }}>Enter the code</button>}
                </div>
              )}
              <button className="btn btn-primary btn-wide" disabled={busy}>{busy ? text.busy : text.button}</button>
              {mode === 'signup' && <p className="hint">By creating an account you agree to the <a href="/terms.html">terms</a> and <a href="/privacy.html">privacy policy</a>, and confirm you’re at least 13.</p>}
            </form>
          </>
        )}
      <p className="auth-links">
        {mode === 'signin' && <><button type="button" className="link" onClick={() => go('signup')}>Create an account</button><button type="button" className="link" onClick={() => go('forgot')}>Forgot password?</button></>}
        {mode === 'signup' && <span>Already have an account? <button type="button" className="link" onClick={() => go('signin')}>Sign in</button></span>}
        {mode === 'forgot' && <button type="button" className="link" onClick={() => go('signin')}>Back to sign in</button>}
      </p>
    </section>
  )

  return (
    <div className="auth">
      <header className="brand"><Mark size={24} /><span>ShadowWick</span></header>
      {mode === 'recover'
        ? <main className="auth-alone"><h1 className="sr-only">ShadowWick</h1>{form}</main>
        : (
          <main className="auth-main">
            <div className="auth-lead">
              <h1>Practice trading futures without risking money</h1>
              <p>Real ES and NQ charts, a pretend $50,000 prop account, and the loss limits that would close a real one.</p>
            </div>
            {form}
            <Tour />
          </main>
        )}
      <footer className="auth-foot small quiet">
        <p>ShadowWick is a simulator. It never places real trades, isn’t financial advice, and isn’t connected to any broker, exchange or prop firm.</p>
        <p><a href="/terms.html">Terms</a><a href="/privacy.html">Privacy</a></p>
      </footer>
    </div>
  )
}

/** Waiting for the code in an email: somewhere to type it, and what to do if it doesn't turn up. */
function Sent({ sent, busy, error, onCode, onResend, onChange }) {
  const [code, setCode] = useState('')
  const [checking, setChecking] = useState(false)
  const joining = sent.kind === 'signup'
  const wait = Math.max(0, Math.ceil(RESEND - (useNow(1000) - sent.at / 1000)))
  const submit = async (e) => { e.preventDefault(); setChecking(true); await onCode(code); setChecking(false) }
  return (
    <>
      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="code">Code</label>
          <input
            id="code" className="input num auth-code" inputMode="numeric" autoComplete="one-time-code" required pattern="\d{6,}" title="The number in the email, 6 digits or more"
            value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 10))} aria-describedby="code-hint"
          />
          <span className="hint" id="code-hint">It can take a minute, and sometimes lands in spam.{joining && ' If you already have an account, sign in instead.'}</span>
        </div>
        {error && <p className="notice" data-tone="down" role="alert">{error}</p>}
        <button className="btn btn-primary btn-wide" disabled={busy}>{checking ? 'Checking…' : joining ? 'Finish signing up' : 'Choose a new password'}</button>
      </form>
      <button type="button" className="btn btn-wide num" disabled={busy || wait > 0} onClick={() => { setCode(''); onResend() }}>{wait > 0 ? `Send a new code in ${Math.min(wait, RESEND)}s` : 'Send a new code'}</button>
      <button type="button" className="link auth-change" onClick={onChange}>Use a different email</button>
    </>
  )
}

/** Google won't sign anyone in from a browser built into another app, so offer a way out of it. */
function InApp({ app: name }) {
  const [copied, setCopied] = useState(null)
  const copy = () => Promise.resolve().then(() => navigator.clipboard.writeText(window.location.origin)).then(() => setCopied(true), () => setCopied(false))
  return (
    <div className="notice">
      <p>Google sign-in doesn’t work inside {name}. Use your email below, or copy the link and open it in Safari or Chrome.</p>
      <button type="button" className="btn btn-small" onClick={copy}>{copied ? 'Link copied' : 'Copy link'}</button>
      {copied === false && <p className="auth-address">{window.location.host}</p>}
    </div>
  )
}

const POINTS = [
  ['Stops and targets', 'Market, limit and stop orders on ES, NQ and most US stocks. Prices run about 10 minutes behind.'],
  ['Replay missed days', 'Go back to an earlier session and trade it candle by candle, as if it were happening now.'],
  ['Limits you can see', 'What you can still lose today, and what’s left to reach the target, after every trade.'],
]

function Tour() {
  const theme = useTheme()
  return (
    <div className="auth-tour">
      <picture>
        <source media="(max-width: 56em)" srcSet={`/tour-phone-${theme}.webp`} width="780" height="1328" />
        <img src={`/tour-${theme}.webp`} width="1400" height="875" alt="The practice page: a one-minute ES chart with an open trade, its stop and target drawn on it, and the profit so far." />
      </picture>
      <ul>{POINTS.map(([title, body]) => <li key={title}><h3>{title}</h3><p className="quiet">{body}</p></li>)}</ul>
    </div>
  )
}
