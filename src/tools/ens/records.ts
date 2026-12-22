import { base58 } from '@scure/base'
import { decodeAddress, mainnetBitcoin } from '../../chain/bitcoin'
import { getAddress, zeroAddress, type Address } from 'viem'
import { account } from '../../chain/inputs'
import { QueryError } from '../../chain/read'

export const textKeys = [
  'avatar',
  'header',
  'name',
  'description',
  'url',
  'location',
  'email',
  'com.twitter',
  'com.discord',
  'com.github',
  'org.telegram',
  'com.youtube',
]
export const chains = new Map([
  [60, { label: 'ETH', id: 'eth' }],
  [2147492101, { label: 'Base', id: 'base' }],
  [2147525809, { label: 'Arbitrum', id: 'arb1' }],
  [2147483658, { label: 'Optimism', id: 'op' }],
  [2147483785, { label: 'Polygon', id: 'matic' }],
  [2147525868, { label: 'Celo', id: 'celo' }],
  [0, { label: 'Bitcoin', id: 'btc' }],
  [501, { label: 'Solana', id: 'sol' }],
])
export type Fields = { label: string; value: string; unverified?: boolean }[]
export type Records = {
  texts: Fields
  addresses: Fields
  resolver?: Address
  content?: string
  failed: number
}
export type Profile = Records & { name: string; hash: string; address?: Address; reverse: boolean }
export function emptyRecords(): Records {
  return { texts: [], addresses: [], failed: 0 }
}
export function recordText(raw: unknown) {
  if (
    typeof raw !== 'string' ||
    !raw.trim() ||
    raw.length > 8192 ||
    /[\u202a-\u202e\u2066-\u2069\ud800-\udfff]|(?![\r\n\t])\p{Cc}/u.test(raw)
  )
    throw new QueryError('记录格式无效。')
  return raw
}
export function recordAddress(raw: unknown) {
  if (typeof raw !== 'string' || !/^0x[a-f0-9]{40}$/i.test(raw))
    throw new QueryError('地址记录格式有误。')
  const checksum = account(raw)
  if (checksum === zeroAddress) throw new QueryError('地址记录为空。')
  return checksum
}
function networkAddress(coin: number, value: string) {
  if (coin === 0) {
    const decoded = decodeAddress(value)
    if (decoded.network === 'Mainnet') return decoded.address
  }
  if (
    coin === 501 &&
    value.length >= 32 &&
    value.length <= 44 &&
    base58.decode(value).length === 32
  )
    return value
  throw new QueryError('地址与网络格式不符。')
}

export function addChain(result: Records, coin: number, value: string, rawBytes = false) {
  const chain = chains.get(coin)
  if (!chain || coin === 60) return
  const evm = coin >= 0x80000000
  if (evm && rawBytes && value === zeroAddress) return
  if (rawBytes && !evm) {
    const valid = coin === 0 ? mainnetBitcoin(value) : /^0x[0-9a-f]{64}$/i.test(value)
    if (!valid) {
      result.failed++
      result.addresses.push({
        label: chain.label + ' · Hex',
        value: recordText(value),
        unverified: true,
      })
      return
    }
  }
  result.addresses.push({
    label: chain.label + (!evm && rawBytes ? ' · Hex' : ''),
    value: evm
      ? recordAddress(rawBytes ? getAddress(value) : value)
      : rawBytes
        ? recordText(value)
        : networkAddress(coin, value),
  })
}
