import { quantity, QueryError, type Query } from '../../chain/read'

type Prices = { base: bigint; next?: bigint; tips: bigint[]; history: bigint[]; fallback?: string }
export function prices(raw: unknown, number: bigint, base: bigint): Prices {
  const h = raw as { oldestBlock: unknown; baseFeePerGas: unknown; reward: unknown }
  const rewards = h?.reward
  const fees = h?.baseFeePerGas
  if (
    !Array.isArray(rewards) ||
    !rewards.length ||
    rewards.length > 12 ||
    !Array.isArray(fees) ||
    fees.length !== rewards.length + 1 ||
    quantity(h.oldestBlock) + BigInt(rewards.length) - 1n !== number
  )
    throw new QueryError('节点返回的历史区块范围异常。')
  const history = fees.map(quantity)
  const next = history.pop()!
  if (history.at(-1) !== base) throw new QueryError('历史基础费与区块不一致，请刷新。')
  const samples = rewards.map((row) => {
    if (!Array.isArray(row) || row.length !== 3) throw new QueryError('优先费样本不完整。')
    const [a, b, c] = row.map(quantity) as [bigint, bigint, bigint]
    if (a > b || b > c) throw new QueryError('优先费分位数异常。')
    return [a, b, c]
  })
  const tips = [0, 1, 2].map((i) => {
    const data = samples.map((row) => row[i]!).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    const mid = Math.floor(data.length / 2)
    return data.length % 2 ? data[mid]! : (data[mid - 1]! + data[mid]!) / 2n
  })
  return { base, next, tips, history }
}
export const readFees: Query<Prices> = async (read, block, signal) => {
  const base = quantity(block.baseFee)
  let raw
  try {
    raw = await read('eth_feeHistory', ['0xc', block.tag, [10, 50, 90]])
  } catch {
    signal.throwIfAborted()
    let tip
    try {
      tip = await read('eth_maxPriorityFeePerGas')
    } catch {
      signal.throwIfAborted()
      const gas = quantity(await read('eth_gasPrice'))
      if (gas < base) throw new QueryError('节点报价低于区块基础费，请刷新。')
      return { base, tips: [gas - base], history: [], fallback: 'eth_gasPrice' }
    }
    return { base, tips: [quantity(tip)], history: [], fallback: 'eth_maxPriorityFeePerGas' }
  }
  return prices(raw, block.number, base)
}
