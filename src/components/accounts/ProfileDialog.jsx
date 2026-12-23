import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import useStore from '../../store'
import useDesk from '../../store/desk'
import { toast } from '../../store/toast'
import { plural } from '../../lib/format'
import { explain } from '../auth/explain'
import Modal from '../ui/Modal'
import { Disclosure } from '../ui/fields'

/** Who you are signed in as, and what you can do about it. */
export default function ProfileDialog({ user, onDeleted, onClose }) {
  const providers = user.app_metadata?.providers ?? ['email']
  return (
    <Modal title="Your profile" onClose={onClose} width={460}>
      <p className="profile-email">{user.email}</p>
      <div className="profile-rows">
        <Disclosure label="Change password">
          {providers.includes('email') ? <ChangePassword email={user.email} /> : <p className="quiet">You sign in with Google, so there’s no password here to change.</p>}
        </Disclosure>
        <Disclosure label="Download your data">
          <p className="quiet">Your sign-in details and every account, trade, drawing and setting, in one file.</p>
          <div><button type="button" className="btn btn-small" onClick={() => download(user)}>Download</button></div>
        </Disclosure>
        <Disclosure label="Delete your account">
          <DeleteAccount email={user.email} onDeleted={onDeleted} />
        </Disclosure>
      </div>
      <p className="small quiet profile-links"><a href="/terms.html" target="_blank" rel="noreferrer">Terms</a><a href="/privacy.html" target="_blank" rel="noreferrer">Privacy</a></p>
    </Modal>
  )
}

/** Run something that talks to the server, keeping track of whether it's busy and what went wrong. */
function useAttempt() {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(null)
  const attempt = async (work) => {
    setBusy(true)
    setProblem(null)
    try { setProblem(await work()) } catch (error) { setProblem(explain(error)) } finally { setBusy(false) }
  }
  return { busy, problem, attempt }
}

function ChangePassword({ email }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const { busy, problem, attempt } = useAttempt()

  const save = () => attempt(async () => {
    // Someone who finds this open on a borrowed computer shouldn't be able to take the account over.
    const check = await supabase.auth.signInWithPassword({ email, password: current })
    if (check.error) return check.error.code === 'invalid_credentials' || /invalid login/i.test(check.error.message) ? 'That isn’t your current password.' : explain(check.error)
    const { error } = await supabase.auth.updateUser({ password: next })
    if (error) return explain(error)
    await supabase.auth.signOut({ scope: 'others' }).catch(() => {})
    setCurrent('')
    setNext('')
    toast('Password changed. Any other devices have been signed out.')
    return null
  })

  return (
    <form onSubmit={(e) => { e.preventDefault(); save() }}>
      <input type="email" autoComplete="username" value={email} readOnly hidden />
      <div className="field">
        <label htmlFor="current-password">Current password</label>
        <input id="current-password" className="input" type="password" required maxLength={72} autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="next-password">New password</label>
        <input id="next-password" className="input" type="password" required minLength={8} maxLength={72} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} aria-describedby="next-password-hint" />
        <span className="hint" id="next-password-hint">At least 8 characters.</span>
      </div>
      {problem && <p className="error" role="alert">{problem}</p>}
      <div><button className="btn btn-primary btn-small" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button></div>
    </form>
  )
}

function download(user) {
  const { accounts, trades, drawings, watchlist, indicators, layers, sessions, magnet, openingBox } = useStore.getState()
  const data = { exported: new Date().toISOString(), email: user.email, signIn: { joined: user.created_at, with: user.app_metadata?.providers ?? [], details: user.user_metadata }, accounts, trades, drawings, settings: { watchlist, indicators, layers, sessions, magnet, openingBox } }
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  const link = Object.assign(document.createElement('a'), { href: url, download: `tradeforge-${data.exported.slice(0, 10)}.json` })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

function DeleteAccount({ email, onDeleted }) {
  const [typed, setTyped] = useState('')
  const { busy, problem, attempt } = useAttempt()
  const trades = useStore((s) => s.trades.length)

  const remove = () => attempt(async () => {
    const { error } = await supabase.rpc('delete_my_account')
    if (error) {
      console.error('Deleting the account failed', error)
      return 'Your account couldn’t be deleted, so nothing has changed. Try again in a few minutes.'
    }
    useStore.getState().forget()
    useDesk.getState().claim(null)
    await onDeleted()
    toast('Your account and everything in it has been deleted.', { ms: 15000 })
    return null
  })

  return (
    <form onSubmit={(e) => { e.preventDefault(); if (typed.trim().toLowerCase() === email.toLowerCase()) remove() }}>
      <p>This removes your sign-in{trades > 0 && `, ${plural(trades, 'trade')}`} and every setting for good. It can’t be undone.</p>
      <div className="field">
        <label htmlFor="delete-email">Type {email} to confirm</label>
        <input id="delete-email" className="input" type="text" inputMode="email" autoComplete="off" autoCapitalize="none" spellCheck="false" value={typed} onChange={(e) => setTyped(e.target.value)} />
      </div>
      {problem && <p className="error" role="alert">{problem}</p>}
      <div><button className="btn btn-danger btn-small" disabled={busy || typed.trim().toLowerCase() !== email.toLowerCase()}>{busy ? 'Deleting…' : 'Delete everything'}</button></div>
    </form>
  )
}
