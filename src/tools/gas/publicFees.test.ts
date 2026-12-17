import { expect, test } from 'vitest'
import { publicFees, HeadChanged } from './fees'

const chain = { jsonrpc: '2.0', id: 1, result: '0x1' }
const result = {
  oldestBlock: '0x10',
  baseFeePerGas: Array.from({ length: 13 }, (_, i) => '0x' + (i + 1).toString(16)),
  reward: Array(12).fill(['0x1', '0x2', '0x3']),
}
const history = { jsonrpc: '2.0', id: 2, result }
const head = {
  jsonrpc: '2.0',
  id: 3,
  result: {
    number: '0x1b',
    timestamp: '0x1000',
    hash: '0x' + '11'.repeat(32),
    baseFeePerGas: '0xc',
  },
}
const now = 4096000
test('按 ID 读取乱序响应，下一块基础费不计入历史或最新高度', () => {
  const quote = publicFees([history, head, chain], now)
  expect(quote.number).toBe(27n)
  expect(quote.value.history).toHaveLength(12)
  expect(quote.value.base).toBe(12n)
  expect(quote.value.next).toBe(13n)
})

test('拒绝错误网络、重复 ID、RPC 错误和缺失的区块', () => {
  expect(() => publicFees([{ ...chain, result: '0x5' }, history, head], now)).toThrow()
  expect(() => publicFees([chain, chain, head], now)).toThrow()
  expect(() => publicFees([chain, { ...history, error: { code: -32000 } }, head], now)).toThrow()
  expect(() =>
    publicFees(
      [
        chain,
        head,
        {
          ...history,
          result: {
            ...result,
            baseFeePerGas: result.baseFeePerGas.slice(1),
            reward: result.reward.slice(1),
          },
        },
      ],
      now,
    ),
  ).toThrow()
})
test('拒绝时间失真、费用不一致与区块落后，仅相邻高度允许重新查询', () => {
  const batch = [history, chain, head]
  expect(() => publicFees(batch, now + 300000)).toThrow(/时间/)
  expect(() => publicFees(batch, now - 61000)).toThrow(/时间/)
  const check = (v: object) =>
    publicFees([chain, history, { ...head, result: { ...head.result, ...v } }], now)
  expect(() => check({ baseFeePerGas: '0xd' })).toThrow(/基础费/)
  expect(() => check({ number: '0x1c' })).toThrow(HeadChanged)
  expect(() => check({ number: '0x20' })).toThrow(/范围/)
})

test('价格读取失败时仍返回有效的 Gas 报价，拒绝重复的费用响应', () => {
  const rejected = { jsonrpc: '2.0', id: 4, error: { code: -32000 } }
  const precision = { jsonrpc: '2.0', id: 5, result: '0x' + '8'.padStart(64, '0') }
  const batch = [head, history, chain, rejected, precision]
  const quote = publicFees(batch, now)
  expect(quote.value.spot).toBeUndefined()
  expect(quote.value.next).toBe(13n)
  expect(() => publicFees([head, history, chain, history], now)).toThrow()
})
