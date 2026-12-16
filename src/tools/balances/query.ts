import { encodeFunctionData, erc20Abi, zeroAddress, type Address } from 'viem'
import { account, word } from '../../chain/inputs'
import { quantity, QueryError, type Query } from '../../chain/read'

export function owners(raw: string) {
  if (raw.length > 20000) throw Error('地址列表过长，请分批查询。')
  const rows = raw
    .trim()
    .split(/[\s,，;；]+/)
    .filter(Boolean)
  const addresses = new Set<Address>()
  for (const [i, value] of rows.entries()) {
    try {
      addresses.add(account(value))
    } catch {
      throw Error(`第 ${i + 1} 个地址格式或校验和有误。`)
    }
  }
  if (!addresses.size || addresses.size > 100) throw Error('请提供 1 到 100 个不同的地址。')
  return { list: [...addresses], duplicates: rows.length - addresses.size }
}
export function tokenAddress(raw: string) {
  const token = account(raw)
  if (token === zeroAddress) throw Error('代币合约不能是零地址。')
  return token
}
type Row = { owner: Address; amount?: bigint }
type Balances = { rows: Row[]; decimals?: number; sum: bigint; failed: number }

export function balances(list: Address[], token?: Address): Query<Balances> {
  return async (read, block, signal) => {
    async function call(data: string) {
      const result = await read('eth_call', [{ to: token, data }, block.tag])
      if (typeof result !== 'string' || result.length !== 66)
        throw new QueryError('合约返回数据无效。')
      return BigInt(word(result))
    }
    let decimals: number | undefined = 18
    if (token) {
      try {
        const n = await call(encodeFunctionData({ abi: erc20Abi, functionName: 'decimals' }))
        decimals = n <= 255n ? Number(n) : undefined
      } catch {
        signal.throwIfAborted()
        decimals = undefined
      }
    }
    const rows: Row[] = list.map((owner) => ({ owner }))
    let next = 0
    async function worker() {
      while (next < rows.length) {
        signal.throwIfAborted()
        const row = rows[next++]!
        try {
          row.amount = token
            ? await call(
                encodeFunctionData({ abi: erc20Abi, functionName: 'balanceOf', args: [row.owner] }),
              )
            : quantity(await read('eth_getBalance', [row.owner, block.tag]))
        } catch {
          signal.throwIfAborted()
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(rows.length, 4) }, worker))
    const failed = rows.filter((r) => r.amount === undefined).length
    if (failed === rows.length) throw new QueryError('所有余额查询均失败，请核对节点和代币合约。')
    return { rows, decimals, failed, sum: rows.reduce((sum, row) => sum + (row.amount ?? 0n), 0n) }
  }
}
