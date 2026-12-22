import { useState } from 'react'
import useStore from '../../store'
import useDesk from '../../store/desk'
import { toast } from '../../store/toast'
import { isDefaultAccount, propRules } from '../../lib/trading/account'
import { money, plural } from '../../lib/format'
import Modal from '../ui/Modal'
import { NumberField, Segmented } from '../ui/fields'
import { useBalances } from './useSummary'

export default function AccountsDialog({ onClose }) {
  const accounts = useBalances()
  const [creating, setCreating] = useState(false)
  return (
    <Modal title={creating ? 'New account' : 'Accounts'} onClose={onClose}>
      {creating
        ? <CreateAccount onDone={() => setCreating(false)} />
        : (
          <>
            <ul className="account-list">{accounts.map((a) => <AccountRow key={a.id} account={a} />)}</ul>
            <div><button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>New account</button></div>
          </>
        )}
    </Modal>
  )
}

function describe(a) {
  if (a.type === 'paper') return 'Paper account with no loss limits'
  return `Prop account. Daily loss ${money(a.rules.dailyLoss)}, drawdown ${money(a.rules.maxDrawdown)}, target ${money(a.rules.profitTarget)}, up to ${plural(a.rules.maxContracts, 'contract')}`
}

function AccountRow({ account }) {
  const [mode, setMode] = useState(null) // 'rename' | 'reset' | 'delete'
  const [name, setName] = useState(account.name)
  const [start, setStart] = useState(account.startingBalance)
  const store = useStore.getState()
  const count = useStore((s) => s.trades.filter((t) => t.accountId === account.id).length)
  const busy = useDesk((s) => s.order?.accountId === account.id)

  const begin = (next) => {
    if (busy && next !== 'rename') { toast('Close the trade on this account first.', { tone: 'warn' }); return }
    setName(account.name)
    setStart(account.startingBalance)
    setMode(next)
  }

  return (
    <li>
      <div className="account-line">
        <div><strong>{account.name}</strong><p className="small quiet">{describe(account)}</p></div>
        <b className="num">{money(account.balance)}</b>
      </div>
      {!mode && (
        <div className="account-line">
          <button type="button" className="btn btn-small" onClick={() => begin('rename')}>Rename</button>
          <button type="button" className="btn btn-small" onClick={() => begin('reset')}>Reset</button>
          {!isDefaultAccount(account.id) && <button type="button" className="btn btn-small" onClick={() => begin('delete')}>Delete</button>}
        </div>
      )}
      {mode === 'rename' && (
        <form className="account-line" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { store.renameAccount(account.id, name.trim()); setMode(null) } }}>
          <input className="input" autoFocus aria-label="Account name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn btn-primary btn-small" disabled={!name.trim()}>Save</button>
          <button type="button" className="btn btn-small" onClick={() => setMode(null)}>Cancel</button>
        </form>
      )}
      {mode === 'reset' && (
        <form className="notice" data-tone="down" onSubmit={(e) => { e.preventDefault(); store.resetAccount(account.id, start); setMode(null); toast(`${account.name} is back to ${money(start)}.`) }}>
          <p>This removes {plural(count, 'trade')} from {account.name} for good and starts the balance again.</p>
          <NumberField label="Starting balance" value={start} onChange={setStart} step={1000} min={100} unit="$" invalid={!(start >= 100)} />
          <div className="account-line">
            <button className="btn btn-danger btn-small" disabled={!(start >= 100)}>Reset account</button>
            <button type="button" className="btn btn-small" onClick={() => setMode(null)}>Keep it</button>
          </div>
        </form>
      )}
      {mode === 'delete' && (
        <div className="notice" data-tone="down">
          <p>Delete {account.name} and its {plural(count, 'trade')}? This can’t be undone.</p>
          <div className="account-line">
            <button type="button" className="btn btn-danger btn-small" onClick={() => { store.deleteAccount(account.id); toast(`${account.name} deleted.`) }}>Delete account</button>
            <button type="button" className="btn btn-small" onClick={() => setMode(null)}>Keep it</button>
          </div>
        </div>
      )}
    </li>
  )
}

function CreateAccount({ onDone }) {
  const [name, setName] = useState('')
  const [type, setType] = useState('prop')
  const [startingBalance, setStart] = useState(50000)
  const [rules, setRules] = useState(() => propRules(50000))
  const setBalance = (n) => {
    setStart(n)
    if (n >= 100) setRules(propRules(n))
  }
  const rule = (key) => (n) => setRules((r) => ({ ...r, [key]: n }))
  const rulesOk = type === 'paper' || (Object.values(rules).every((n) => n > 0) && Number.isInteger(rules.maxContracts))
  const ok = name.trim() && startingBalance >= 100 && rulesOk
  return (
    <form onSubmit={(e) => {
      e.preventDefault()
      if (!ok) return
      const account = useStore.getState().createAccount({ name: name.trim(), type, startingBalance, rules: type === 'prop' ? rules : null })
      toast(`${account.name} created. It’s now your active account.`)
      onDone()
    }}
    >
      <div className="form-grid">
        <div className="field wide">
          <label htmlFor="new-account-name">Name</label>
          <input id="new-account-name" className="input" autoFocus maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="wide">
          <Segmented label="Type" value={type} onChange={setType} options={[{ value: 'prop', label: 'Prop, with limits' }, { value: 'paper', label: 'Paper, no limits' }]} />
        </div>
        <div className="wide"><NumberField label="Starting balance" value={startingBalance} onChange={setBalance} step={5000} min={100} unit="$" invalid={!(startingBalance >= 100)} /></div>
        {type === 'prop' && (
          <>
            <NumberField label="Daily loss limit" value={rules.dailyLoss} onChange={rule('dailyLoss')} step={100} min={1} unit="$" invalid={!(rules.dailyLoss > 0)} />
            <NumberField label="Max drawdown" value={rules.maxDrawdown} onChange={rule('maxDrawdown')} step={100} min={1} unit="$" invalid={!(rules.maxDrawdown > 0)} />
            <NumberField label="Profit target" value={rules.profitTarget} onChange={rule('profitTarget')} step={100} min={1} unit="$" invalid={!(rules.profitTarget > 0)} />
            <NumberField label="Most contracts" value={rules.maxContracts} onChange={rule('maxContracts')} min={1} invalid={!Number.isInteger(rules.maxContracts)} />
            <p className="hint wide">These follow the Alpha Futures Zero rules, scaled to your balance.</p>
          </>
        )}
        <div className="modal-actions wide">
          <button type="button" className="btn" onClick={onDone}>Back</button>
          <button className="btn btn-primary" disabled={!ok}>Create account</button>
        </div>
      </div>
    </form>
  )
}
