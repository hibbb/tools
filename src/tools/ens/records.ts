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
  [60, 'ETH'],
  [2147492101, 'Base'],
  [2147525809, 'Arbitrum'],
  [2147483658, 'Optimism'],
  [2147483785, 'Polygon'],
  [2147525868, 'Celo'],
  [0, 'Bitcoin'],
  [501, 'Solana'],
])
export type Fields = { label: string; value: string }[]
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
export function addChain(result: Records, coin: number, value: string, rawBytes = false) {
  const chain = chains.get(coin)
  if (!chain || coin === 60) return
  const evm = coin >= 0x80000000
  if (evm && rawBytes && value === zeroAddress) return
  result.addresses.push({
    label: chain + (!evm && rawBytes ? ' · Hex' : ''),
    value: evm ? recordAddress(rawBytes ? getAddress(value) : value) : recordText(value),
  })
}
