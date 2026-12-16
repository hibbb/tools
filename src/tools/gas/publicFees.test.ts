import { expect, test } from 'vitest'
import { publicFees } from './fees'

const chain = { jsonrpc: '2.0', id: 1, result: '0x1' }
const result = {
  oldestBlock: '0x10',
  baseFeePerGas: Array.from({ length: 13 }, (_, i) => '0x' + (i + 1).toString(16)),
  reward: Array(12).fill(['0x1', '0x2', '0x3']),
}
const history = { jsonrpc: '2.0', id: 2, result }

test('按 ID 读取乱序响应，下一块基础费不计入历史或最新高度', () => {
  const quote = publicFees([history, chain])
  expect(quote.number).toBe(27n)
  expect(quote.value.history).toHaveLength(12)
  expect(quote.value.base).toBe(12n)
  expect(quote.value.next).toBe(13n)
})

test('拒绝错误网络、重复 ID、RPC 错误和缺失的区块', () => {
  expect(() => publicFees([{ ...chain, result: '0x5' }, history])).toThrow()
  expect(() => publicFees([chain, chain])).toThrow()
  expect(() => publicFees([chain, { ...history, error: { code: -32000 } }])).toThrow()
  expect(() =>
    publicFees([
      chain,
      {
        ...history,
        result: {
          ...result,
          baseFeePerGas: result.baseFeePerGas.slice(1),
          reward: result.reward.slice(1),
        },
      },
    ]),
  ).toThrow()
})
