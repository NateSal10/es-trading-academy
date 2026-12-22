import { ChevronDown, Menu } from 'lucide-react'
import { TABS, goTo, setShortcuts, useNow, useShortcutsOn } from '../lib/hooks'
import { marketStatus } from '../lib/market'
import { duration, money, signedMoney } from '../lib/format'
import { shortSymbol } from '../lib/instruments'
import { setTheme, useThemeChoice } from '../lib/theme'
import { useBalances } from './accounts/useSummary'
import { useOpenProfit } from './practice/useOpenProfit'
import useStore from '../store'
import { safeStorage } from '../lib/storage'
import useDesk from '../store/desk'
import Popover from './ui/Popover'
import { Check, Segmented } from './ui/fields'
import { Mark } from './ui/Icon'

function Market() {
  const status = marketStatus(useNow(30000))
  return (
    <div className="market num" data-phase={status.phase}>
      <b>{status.label}</b>
      <span>{status.nextLabel} in {duration(status.minutesLeft)}</span>
    </div>
  )
}

/** Keeps an open trade in view while you are on another tab. */
function PositionChip() {
  const order = useDesk((s) => s.order)
  const open = useOpenProfit()
  if (!order) return null
  const side = order.side === 'LONG' ? 'Long' : 'Short'
  return (
    <button type="button" className="position-chip num" data-side={order.side} onClick={() => goTo('practice')}>
      {order.status === 'open'
        ? <>{side} {order.contracts} {shortSymbol(order.symbol)} <span>{open == null ? '' : signedMoney(open)}</span></>
        : <>{order.side === 'LONG' ? 'Buy' : 'Sell'} order waiting</>}
    </button>
  )
}

export function AccountSwitcher({ onManage }) {
  const accounts = useBalances()
  const activeId = useStore((s) => s.activeAccountId)
  const active = accounts.find((a) => a.id === activeId) ?? accounts[0]
  return (
    <Popover
      label="Switch account" className="account-button" align="end"
      button={<><span>{active.name}</span><b className="num">{money(active.balance)}</b><ChevronDown size={15} /></>}
    >
      {(close) => (
        <>
          <ul>
            {accounts.map((a) => (
              <li key={a.id}>
                <button type="button" className="menu-item account-row" aria-current={a.id === active.id} onClick={() => { useStore.getState().selectAccount(a.id); close() }}>
                  <span>{a.name}</span><span className="num">{money(a.balance)}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="menu-divider" />
          <button type="button" className="menu-item" onClick={() => { close(); onManage() }}>Manage accounts</button>
        </>
      )}
    </Popover>
  )
}

const SAVE_TEXT = {
  idle: 'Not saved to the cloud yet',
  saving: 'Saving…',
  saved: 'All changes saved',
  error: 'Couldn’t save. Changes are kept here and will be retried.',
}

export default function Header({ tab, email, onSignOut, onManageAccounts }) {
  const theme = useThemeChoice()
  const saveState = useStore((s) => s.saveState)
  const shortcuts = useShortcutsOn()
  return (
    <header className="header">
      <div className="brand"><Mark /><span>TradeForge</span></div>
      <nav className="tabs" aria-label="Main">
        {TABS.map((t) => <a key={t.id} href={`#${t.id}`} aria-current={t.id === tab ? 'page' : undefined}>{t.label}</a>)}
      </nav>
      <div className="header-right">
        {tab !== 'practice' && <PositionChip />}
        <Market />
        <AccountSwitcher onManage={onManageAccounts} />
        <Popover label="Menu" className="icon-btn" align="end" button={<Menu size={20} />}>
          {(close) => (
            <>
              <p className="save-state small quiet" data-testid="save-state">{email}<br />{saveState === 'error' && safeStorage.full ? 'Couldn’t save, and this browser’s storage is full. Keep this tab open until it can.' : SAVE_TEXT[saveState]}</p>
              <div className="menu-divider" />
              <Segmented
                label="Appearance" value={theme} onChange={setTheme}
                options={[{ value: 'system', label: 'Auto' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]}
              />
              <div className="menu-divider" />
              <div className="menu-check"><Check label="Single-key shortcuts" checked={shortcuts} onChange={setShortcuts} hint="B to buy, S to sell. In a replay, Space plays and the arrow keys step." /></div>
              <div className="menu-divider" />
              <button type="button" className="menu-item" onClick={() => { close(); window.dispatchEvent(new Event('open-palette')) }}>Search and commands</button>
              <button type="button" className="menu-item" onClick={onSignOut}>Sign out</button>
            </>
          )}
        </Popover>
      </div>
    </header>
  )
}
