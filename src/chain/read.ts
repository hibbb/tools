import type { Provider } from '../wallet/provider'
import type { Hex } from 'viem'

export class QueryError extends Error {}
const allowed = new Set([
  'eth_chainId',
  'eth_getBlockByNumber',
  'eth_call',
  'eth_feeHistory',
  'eth_gasPrice',
  'eth_maxPriorityFeePerGas',
])
export type Read = (method: string, params?: unknown[]) => Promise<unknown>
export class RpcTimeout extends Error {}

// Only use this helper for read-only requests. A signature prompt must never
// time out or be retried automatically.
export async function requestRead(
  provider: Provider,
  method: string,
  params: unknown[] = [],
  timeout = 15000,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted()
  let timer: ReturnType<typeof setTimeout> | undefined
  let cancel: (() => void) | undefined
  try {
    const result = await Promise.race([
      provider.request({ method, params }),
      new Promise<never>((_, reject) => {
        cancel = () => reject(signal?.reason)
        signal?.addEventListener('abort', cancel, { once: true })
        if (signal?.aborted) cancel()
        timer = setTimeout(() => reject(new RpcTimeout()), timeout)
      }),
    ])
    signal?.throwIfAborted()
    return result
  } finally {
    clearTimeout(timer)
    if (cancel) signal?.removeEventListener('abort', cancel)
  }
}
export function readonlyRpc(provider: Provider, signal: AbortSignal): Read {
  return async (method, params = []) => {
    signal.throwIfAborted()
    if (!allowed.has(method)) throw new QueryError('只支持只读查询。')
    try {
      return await requestRead(provider, method, params, undefined, signal)
    } catch (error) {
      signal.throwIfAborted()
      if (error instanceof RpcTimeout) throw new QueryError('节点响应超时，请重试。')
      throw new QueryError(`节点无法完成 ${method}，请检查钱包网络与 RPC 支持。`)
    }
  }
}
export function quantity(value: unknown) {
  if (typeof value !== 'string' || !/^0x(?:0|[1-9a-f][0-9a-f]{0,63})$/i.test(value))
    throw new QueryError('节点返回的数值格式有误。')
  return BigInt(value)
}
export function blockOf(raw: unknown) {
  const block = raw as Record<string, unknown> | null
  const number = quantity(block?.number)
  const timestamp = quantity(block?.timestamp)
  if (
    number === 0n ||
    timestamp === 0n ||
    timestamp > 253402300799n ||
    typeof block?.hash !== 'string' ||
    !/^0x[a-f0-9]{64}$/i.test(block.hash) ||
    BigInt(block.hash) === 0n
  )
    throw new QueryError('节点返回的区块信息无效。')
  return {
    number,
    hash: block.hash,
    tag: ('0x' + number.toString(16)) as Hex,
    timestamp: Number(timestamp) * 1000,
    baseFee: block.baseFeePerGas,
  }
}
export const maxHeadAge = 5 * 60_000
export function freshHead(timestamp: number, now = Date.now(), limit = maxHeadAge) {
  return timestamp <= now + 60000 && now - timestamp < limit
}
export type Block = ReturnType<typeof blockOf>
export type Query<T> = (read: Read, block: Block, signal: AbortSignal) => Promise<T>
export async function snapshot<T>(provider: Provider, signal: AbortSignal, query: Query<T>) {
  const read = readonlyRpc(provider, signal)
  async function check() {
    if (quantity(await read('eth_chainId')) !== 1n)
      throw new QueryError('请在所选钱包中切换至 Ethereum 主网后重试。')
  }
  await check()
  const block = blockOf(await read('eth_getBlockByNumber', ['latest', false]))
  if (!freshHead(block.timestamp)) throw new QueryError('节点区块时间异常。')
  const value = await query(read, block, signal)
  const end = blockOf(await read('eth_getBlockByNumber', [block.tag, false]))
  if (end.number !== block.number || end.hash !== block.hash)
    throw new QueryError('查询期间区块发生变化，请重新查询。')
  await check()
  if (!freshHead(block.timestamp)) throw new QueryError('节点区块时间异常。')
  return { value, block }
}
