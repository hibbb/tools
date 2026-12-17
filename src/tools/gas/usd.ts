import { decodeAbiParameters, type Hex } from 'viem'
import type { Read } from '../../chain/read'

// Chainlink ETH / USD proxy on Ethereum mainnet. All prices retain 8 decimals.
const to = '0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419'
export const roundCall = { to, data: '0xfeaf968c' } as const // latestRoundData()
export const decimalsCall = { to, data: '0x313ce567' } as const // decimals()
export const priceLifetime = 75 * 60_000
export type EthPrice = { answer: bigint; timestamp: number }

export function decodePrice(
  raw: unknown,
  precision: unknown,
  now = Date.now(),
): EthPrice | undefined {
  if (
    precision !== '0x' + '8'.padStart(64, '0') ||
    typeof raw !== 'string' ||
    !/^0x[0-9a-f]{320}$/i.test(raw)
  )
    return
  try {
    const [round, answer, started, updated, answered] = decodeAbiParameters(
      [
        { type: 'uint80' },
        { type: 'int256' },
        { type: 'uint256' },
        { type: 'uint256' },
        { type: 'uint80' },
      ],
      raw as Hex,
    )
    if (!round || answer <= 0n || started > updated || !updated || answered < round) return
    const timestamp = Number(updated) * 1000
    if (
      !Number.isSafeInteger(timestamp) ||
      timestamp > now + 30_000 ||
      now - timestamp >= priceLifetime
    )
      return
    return { answer, timestamp }
  } catch {
    return
  }
}

// A missing or slow oracle must not prevent a wallet from quoting gas.
export async function readPrice(read: Read, tag: Hex) {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      Promise.all([read('eth_call', [roundCall, tag]), read('eth_call', [decimalsCall, tag])]).then(
        ([round, precision]) => decodePrice(round, precision),
      ),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), 4000)
      }),
    ])
  } catch {
    return
  } finally {
    clearTimeout(timer)
  }
}

export function manualPrice(input: string) {
  const text = input.trim()
  if (!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,8})?$/.test(text)) return
  const [whole, fraction = ''] = text.split('.')
  const value = BigInt(whole! + fraction.padEnd(8, '0'))
  return value > 0n ? value : undefined
}

export function usdFee(wei: bigint, answer: bigint) {
  // Wei has 18 decimals and the quote has 8. Round only the final display.
  const cost = wei * answer
  if (cost > 0n && cost < 10n ** 20n) return '< $0.000001'
  const digits = cost >= 10n ** 26n ? 2 : 6
  const divisor = 10n ** BigInt(26 - digits)
  const amount = (cost + divisor / 2n) / divisor
  const raw = amount.toString().padStart(digits + 1, '0')
  return '≈ $' + raw.slice(0, -digits) + '.' + raw.slice(-digits).replace(/0+$/, '').padEnd(2, '0')
}
