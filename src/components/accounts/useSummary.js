import { useMemo } from 'react'
import useStore, { useActiveAccount } from '../../store'
import { summarize } from '../../lib/trading/account'
import { tradingDay } from '../../lib/time'
import { useNow } from '../../lib/hooks'

/** The active account with everything worked out from its trades. */
export function useSummary() {
  const account = useActiveAccount()
  const trades = useStore((s) => s.trades)
  const today = tradingDay(useNow(30000))
  return useMemo(() => summarize(account, trades, today), [account, trades, today])
}

/** Every account with its current balance. */
export function useBalances() {
  const accounts = useStore((s) => s.accounts)
  const trades = useStore((s) => s.trades)
  return useMemo(() => accounts.map((a) => ({ ...a, balance: summarize(a, trades).balance })), [accounts, trades])
}
