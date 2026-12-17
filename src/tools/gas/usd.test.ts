import { test, expect, vi } from 'vitest'
import { encodeAbiParameters, toFunctionSelector, getAddress, toHex } from 'viem'
import {
  decodePrice,
  readPrice,
  manualPrice,
  usdFee,
  priceLifetime,
  roundCall,
  decimalsCall,
} from './usd'

const now = 1800000000000
const decimals = toHex(8n, { size: 32 })
function round(answer = 140099123456n, time = BigInt(now / 1000), id = 5n, answered = id) {
  return encodeAbiParameters(
    [
      { type: 'uint80' },
      { type: 'int256' },
      { type: 'uint256' },
      { type: 'uint256' },
      { type: 'uint80' },
    ],
    [id, answer, time, time, answered],
  )
}
test('Ethereum ETH/USD 代理与只读选择器，保留完整 8 位精度', () => {
  expect(roundCall.to).toBe(getAddress('0x5f4ec3df9cbd43714fe2740f5e3616155c5b8419'))
  expect(roundCall.data).toBe(toFunctionSelector('latestRoundData()'))
  expect(decimalsCall).toEqual({ to: roundCall.to, data: toFunctionSelector('decimals()') })
  expect(decodePrice(round(), decimals, now)).toEqual({ answer: 140099123456n, timestamp: now })
})
test('拒绝异常轮次、精度、时间和价格', () => {
  for (const raw of [
    '0x',
    undefined,
    round() + '00',
    round(-1n),
    round(0n),
    round(1n, 0n),
    round(1n, 1800000000n, 0n),
    round(1n, 1800000000n, 3n, 2n),
  ])
    expect(decodePrice(raw, decimals, now)).toBeUndefined()
  expect(decodePrice(round(), toHex(18n, { size: 32 }), now)).toBeUndefined()
  expect(decodePrice(round(), decimals, now + priceLifetime - 1)).toBeDefined()
  expect(decodePrice(round(), decimals, now + priceLifetime)).toBeUndefined()
  expect(decodePrice(round(), decimals, now - 31000)).toBeUndefined()
})
test('钱包节点行情请求超时后停止等待，保留 Gas 查询结果', async () => {
  vi.useFakeTimers()
  try {
    const price = readPrice(() => new Promise(() => {}), '0x1')
    await vi.advanceTimersByTimeAsync(4000)
    await expect(price).resolves.toBeUndefined()
  } finally {
    vi.useRealTimers()
  }
})
test('手动价格不允许截断、负数、指数或零', () => {
  expect(manualPrice(' 1400.99123456 ')).toBe(140099123456n)
  for (const value of ['', '0', '0.00', '-1', '1e3', '1.000000001', '1000000000', '1x'])
    expect(manualPrice(value)).toBeUndefined()
})
test('Wei 直接换算美元，仅在显示时舍入，极小费用不显示为零', () => {
  expect(usdFee(21000n * 100000000n, 140099000000n)).toBe('≈ $0.002942')
  expect(usdFee(1n, 140099000000n)).toBe('< $0.000001')
  expect(usdFee(10n ** 18n, 140099000000n)).toBe('≈ $1400.99')
  expect(usdFee(1005n * 10n ** 15n, 100000000n)).toBe('≈ $1.01')
  expect(usdFee(9007199254740993n * 10n ** 18n, 101000000n)).toBe('≈ $9097271247288402.93')
  expect(usdFee(10n ** 18n, 12345678n)).toBe('≈ $0.123457')
})
