import { useRef, useState } from 'react'
import useStore from '../../store'
import useDesk from '../../store/desk'
import { toast } from '../../store/toast'
import { isDefaultAccount, propRules } from '../../lib/trading/account'
import { catchFocus } from '../../lib/hooks'
import { money, plural } from '../../lib/format'
import Modal from '../ui/Modal'
import { NumberField, Segmented } from '../ui/fields'
import { useBalances } from './useSummary'

export default function AccountsDialog({ onClose, reset }) {
  const accounts = useBalances()
  const [creating, setCreating] = useState(false)
  return (
    <Modal title={creating ? 'New account' : 'Accounts'} onClose={onClose}>
      {creating
        ? <CreateAccount onDone={() => { setCreating(false); catchFocus(() => document.querySelector('[data-new]')) }} />
        : (
          <>
            <ul className="account-list">{accounts.map((a) => <AccountRow key={a.id} account={a} start={a.id === reset ? 'reset' : null} />)}</ul>
            <div><button type="button" className="btn btn-primary" data-new onClick={() => setCreating(true)}>New account</button></div>
          </>
        )}
    </Modal>
  )
}

function describe(a) {
  if (a.type === 'paper') return 'No loss limits'
  return `Lose up to ${money(a.rules.dailyLoss)} a day or ${money(a.rules.maxDrawdown)} in all, to make ${money(a.rules.profitTarget)}`
}

const taken = (name, except) => useStore.getState().accounts.some((a) => a.id !== except && a.name.trim().toLowerCase() === name.trim().toLowerCase())
const nameProblem = (name, except) => (!name.trim() ? 'Give the account a name.' : taken(name, except) ? 'You already have an account with that name.' : null)

const BUSY = 'Close the trade on this account first.'

function AccountRow({ account, start: opening }) {
  const row = useRef(null)
  const busy = useDesk((s) => [s.order, s.parked.order].some((o) => o?.accountId === account.id))
  const [mode, setModeNow] = useState(busy ? null : opening) // 'rename' | 'reset' | 'delete'
  const [problem, setProblem] = useState(busy && opening ? BUSY : null)
  // Opening a form puts focus in it, and closing it puts focus back on the button that opened it.
  const setMode = (next) => {
    const from = mode
    setProblem(null)
    setModeNow(next)
    catchFocus(() => row.current?.querySelector(next ? 'input, [data-cancel]' : `[data-mode=${from}]`) ?? document.querySelector('[data-new]'))
  }
  const [name, setName] = useState(account.name)
  const [balance, setStart] = useState(account.startingBalance)
  const store = useStore.getState()
  const count = useStore((s) => s.trades.filter((t) => t.accountId === account.id).length)
  const active = useStore((s) => s.activeAccountId === account.id)

  const begin = (next) => {
    if (busy && next !== 'rename') { setProblem(BUSY); return }
    setName(account.name)
    setStart(account.startingBalance)
    setMode(next)
  }

  return (
    <li ref={row}>
      <div className="account-line">
        <div><strong>{account.name}</strong>{active && <span className="small quiet"> in use</span>}<p className="small quiet">{describe(account)}</p></div>
        <b className="num">{money(account.balance)}</b>
      </div>
      {!mode && (
        <div className="account-line">
          <button type="button" className="btn btn-small" data-mode="rename" onClick={() => begin('rename')}>Rename<span className="sr-only"> {account.name}</span></button>
          <button type="button" className="btn btn-small" data-mode="reset" onClick={() => begin('reset')}>Reset<span className="sr-only"> {account.name}</span></button>
          {!isDefaultAccount(account.id) && <button type="button" className="btn btn-small" data-mode="delete" onClick={() => begin('delete')}>Delete<span className="sr-only"> {account.name}</span></button>}
        </div>
      )}
      {mode === 'rename' && (
        <form className="account-line" onSubmit={(e) => {
          e.preventDefault()
          const wrong = nameProblem(name, account.id)
          setProblem(wrong)
          if (wrong) return
          if (name.trim() !== account.name) store.renameAccount(account.id, name.trim())
          setMode(null)
        }}
        >
          <input className="input" autoFocus aria-label="Account name" maxLength={40} value={name} aria-invalid={!!problem} onChange={(e) => { setName(e.target.value); setProblem(null) }} />
          <button className="btn btn-primary btn-small">Save</button>
          <button type="button" className="btn btn-small" data-cancel onClick={() => setMode(null)}>Cancel</button>
        </form>
      )}
      {problem && <p className="error" role="alert">{problem}</p>}
      {mode === 'reset' && (
        <form className="notice" data-tone="down" onSubmit={(e) => { e.preventDefault(); if (busy) { setMode(null); setProblem(BUSY); return } store.resetAccount(account.id, balance); setMode(null); toast(`${account.name} is back to ${money(balance)}.`) }}>
          <p>{count ? `This removes ${plural(count, 'trade')} from ${account.name} for good and starts the balance again.` : `${account.name} has no trades. This only sets its starting balance.`}</p>
          <NumberField label="Starting balance" value={balance} onChange={setStart} step={1000} min={100} unit="$" error={balance >= 100 ? null : 'Enter at least $100.'} />
          <div className="account-line">
            <button className="btn btn-danger btn-small" disabled={!(balance >= 100)}>Reset account</button>
            <button type="button" className="btn btn-small" data-cancel onClick={() => setMode(null)}>Cancel</button>
          </div>
        </form>
      )}
      {mode === 'delete' && (
        <div className="notice" data-tone="down">
          <p>Delete {account.name}{count > 0 && ` and its ${plural(count, 'trade')}`}? This can’t be undone.</p>
          <div className="account-line">
            <button type="button" className="btn btn-danger btn-small" onClick={() => { if (busy) { setMode(null); setProblem(BUSY); return } store.deleteAccount(account.id); toast(`${account.name} deleted.`); catchFocus(() => document.querySelector('[data-new]')) }}>Delete account</button>
            <button type="button" className="btn btn-small" data-cancel onClick={() => setMode(null)}>Cancel</button>
          </div>
        </div>
      )}
    </li>
  )
}

function CreateAccount({ onDone }) {
  const [name, setName] = useState('')
  const [tried, setTried] = useState(false)
  const [type, setType] = useState('prop')
  const [startingBalance, setStart] = useState(50000)
  const [rules, setRules] = useState(() => propRules(50000))
  const setBalance = (n) => {
    setStart(n)
    if (n >= 100) setRules(propRules(n))
  }
  const rule = (key) => (n) => setRules((r) => ({ ...r, [key]: n }))
  const positive = (key) => (rules[key] > 0 ? null : 'Enter an amount above zero.')
  const wrong = tried && nameProblem(name)
  const rulesOk = type === 'paper' || (Object.values(rules).every((n) => n > 0) && Number.isInteger(rules.maxContracts))
  return (
    <form onSubmit={(e) => {
      e.preventDefault()
      setTried(true)
      if (nameProblem(name) || !(startingBalance >= 100) || !rulesOk) return
      const account = useStore.getState().createAccount({ name: name.trim(), type, startingBalance, rules: type === 'prop' ? rules : null })
      toast(`${account.name} created. It’s now your active account.`)
      onDone()
    }}
    >
      <div className="form-grid">
        <div className="field wide">
          <label htmlFor="new-account-name">Name</label>
          <input id="new-account-name" className="input" autoFocus maxLength={40} value={name} aria-invalid={!!wrong} aria-describedby={wrong ? 'new-account-problem' : undefined} onChange={(e) => setName(e.target.value)} />
          {wrong && <span className="error" id="new-account-problem" role="alert">{wrong}</span>}
        </div>
        <div className="wide">
          <Segmented label="Type" value={type} onChange={setType} options={[{ value: 'prop', label: 'Prop, with limits' }, { value: 'paper', label: 'Paper, no limits' }]} />
        </div>
        <div className="wide"><NumberField label="Starting balance" value={startingBalance} onChange={setBalance} step={5000} min={100} unit="$" error={startingBalance >= 100 ? null : 'Enter at least $100.'} /></div>
        {type === 'prop' && (
          <>
            <NumberField label="Daily loss limit" value={rules.dailyLoss} onChange={rule('dailyLoss')} step={100} min={1} unit="$" error={positive('dailyLoss')} />
            <NumberField label="Max drawdown" value={rules.maxDrawdown} onChange={rule('maxDrawdown')} step={100} min={1} unit="$" error={positive('maxDrawdown')} />
            <NumberField label="Profit target" value={rules.profitTarget} onChange={rule('profitTarget')} step={100} min={1} unit="$" error={positive('profitTarget')} />
            <NumberField label="Contract limit" value={rules.maxContracts} onChange={rule('maxContracts')} min={1} digits={0} error={Number.isInteger(rules.maxContracts) && rules.maxContracts > 0 ? null : 'Enter a whole number.'} />
            <p className="hint wide">These follow the Alpha Futures Zero rules, scaled to your balance.</p>
          </>
        )}
        <div className="modal-actions wide">
          <button type="button" className="btn" onClick={onDone}>Back</button>
          <button className="btn btn-primary">Create account</button>
        </div>
      </div>
    </form>
  )
}
