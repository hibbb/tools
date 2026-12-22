import { getAddress } from 'viem'
import { transactionStore } from '../../chain/transactionSession'
import type { Intent } from './rpc'

export function encodeIntent(intent: Intent) {
  return { ...intent, amount: intent.amount.toString() }
}
export function decodeIntent(raw: unknown): Intent {
  if (!raw || typeof raw !== 'object') throw Error()
  const value = raw as Record<string, unknown>
  if (
    typeof value.account !== 'string' ||
    !/^0x[0-9a-f]{40}$/i.test(value.account) ||
    (value.direction !== 'wrap' && value.direction !== 'unwrap') ||
    typeof value.amount !== 'string' ||
    !/^\d{1,78}$/.test(value.amount)
  )
    throw Error()
  const amount = BigInt(value.amount)
  if (amount <= 0n || amount >= 2n ** 256n) throw Error()
  function optionalQuantity(v: unknown) {
    if (v === undefined) return
    if (typeof v !== 'string' || !/^0x(?:0|[1-9a-f][0-9a-f]{0,15})$/.test(v)) throw Error()
    return v as `0x${string}`
  }
  return {
    account: getAddress(value.account),
    direction: value.direction,
    amount,
    after: optionalQuantity(value.after),
    nonce: optionalQuantity(value.nonce),
  }
}
export const wethSessions = transactionStore('weth', encodeIntent, decodeIntent)
