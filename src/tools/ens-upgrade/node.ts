import { createPublicClient, custom, getAddress, keccak256, type Address, type Hex } from 'viem'
import { accountOf, type Wallet, type Provider } from '../../wallet'
import { blockOf, quantity, requestRead } from '../../chain/read'
import { validTransactionHash, transactionHash } from '../../chain/transactionSession'
import { abi, check, contracts, runtimes, UpgradeError, type Key } from './contracts'

type Method =
  | 'eth_accounts'
  | 'eth_chainId'
  | 'eth_call'
  | 'eth_getCode'
  | 'eth_getBlockByNumber'
  | 'eth_getBalance'
  | 'eth_gasPrice'
  | 'eth_estimateGas'
  | 'eth_getLogs'
  | 'eth_getTransactionReceipt'
  | 'eth_getTransactionByHash'
export async function read(
  p: Provider,
  method: Method,
  params: unknown[] = [],
  timeout = method === 'eth_getLogs' ? 35000 : 15000,
  signal?: AbortSignal,
) {
  try {
    return await requestRead(p, method, params, timeout, signal)
  } catch (e) {
    signal?.throwIfAborted()
    if (e instanceof UpgradeError) throw e
    if (method === 'eth_getLogs') {
      const code = (e as { code?: unknown })?.code
      const detail =
        code === -32601 || code === 4200
          ? '不支持此方法'
          : code === -32005 || code === 429
            ? '限制了查询范围或频率'
            : '可能限制历史范围、超时或暂时不可用'
      throw new UpgradeError(
        '钱包节点未能读取事件（eth_getLogs），' + detail + '。请稍后重试或更换节点。',
      )
    }
    throw new UpgradeError('钱包节点请求失败（' + method + '），请检查网络或更换节点。')
  }
}
export async function mainnet(p: Provider, signal?: AbortSignal) {
  check(
    (await read(p, 'eth_chainId', [], undefined, signal)) === '0x1',
    '请将钱包切换到 Ethereum 主网。',
  )
}
export async function session(w: Wallet, signal?: AbortSignal) {
  await mainnet(w.provider, signal)
  check(
    accountOf(await read(w.provider, 'eth_accounts', [], undefined, signal)) === w.account,
    '账户已变化，请重新连接。',
  )
}
export async function snapshot(p: Provider, signal?: AbortSignal) {
  await mainnet(p, signal)
  const block = blockOf(await read(p, 'eth_getBlockByNumber', ['latest', false], undefined, signal))
  check(
    BigInt(block.hash) !== 0n && Math.abs(Date.now() - block.timestamp) < 180000,
    '区块已过期或与请求不符，请检查系统时间及节点。',
  )
  const client = createPublicClient({
    ccipRead: false,
    transport: custom(
      {
        request: ({ method, params }: { method: Method; params: unknown[] }) => {
          check(method === 'eth_call', '仅允许合约读取。')
          return read(p, method, params, undefined, signal)
        },
      },
      { retryCount: 0 },
    ),
  })
  const call = (address: Address) => ({ abi, blockNumber: block.number, address })
  async function code(address: Address) {
    const raw = await read(p, 'eth_getCode', [address, block.tag], undefined, signal)
    check(
      typeof raw === 'string' && /^0x(?:[\da-f]{2}){0,24576}$/i.test(raw),
      '节点返回无效合约代码。',
    )
    return raw as Hex
  }
  const verified = new Set<Key>()
  async function verify(...keys: Key[]) {
    if (keys.includes('universal')) {
      for (const [proxy, target] of [
        [contracts.universal, contracts.universalProxy],
        [contracts.universalProxy, contracts.universalV2],
      ] as const) {
        const address = await client.readContract({
          ...call(proxy),
          functionName: 'implementation',
        })
        check(same(address, target), '通用解析器实现已变化，请暂停升级。')
      }
      keys.push('universalProxy', 'universalV2')
    }
    keys = keys.filter((key) => !verified.has(key))
    for (let i = 0; i < keys.length; i += 4)
      await Promise.all(
        keys.slice(i, i + 4).map(async (k) => {
          check(
            keccak256(await code(contracts[k])) === runtimes[k],
            k + ' 合约版本与已核验版本不符。',
          )
          verified.add(k)
        }),
      )
  }
  async function finish() {
    const again = blockOf(
      await read(p, 'eth_getBlockByNumber', [block.tag, false], undefined, signal),
    )
    check(
      again.number === block.number && again.hash === block.hash,
      '查询期间区块发生变化，请重新检查。',
    )
    await mainnet(p, signal)
  }
  const rpc = (method: Method, params: unknown[] = [], timeout?: number) =>
    read(p, method, params, timeout, signal)
  return { provider: p, client, call, code, verify, finish, block, rpc, signal }
}
export type Snapshot = Awaited<ReturnType<typeof snapshot>>
export function same(a: unknown, b: Address) {
  return typeof a === 'string' && /^0x[\da-f]{40}$/i.test(a) && getAddress(a) === getAddress(b)
}
export type Tx = { from: Address; to: Address; data: Hex; value: '0x0' }
export async function inclusion(p: Provider, hash: Hex, tx: Tx, signal?: AbortSignal) {
  await mainnet(p, signal)
  check(validTransactionHash(hash), '交易哈希无效。')
  hash = hash.toLowerCase() as Hex
  const raw = await read(p, 'eth_getTransactionReceipt', [hash], undefined, signal)
  if (raw === null) return
  const receipt = raw as Record<string, unknown>
  const actual = (await read(p, 'eth_getTransactionByHash', [hash], undefined, signal)) as Record<
    string,
    unknown
  >
  check(
    receipt &&
      actual &&
      transactionHash(receipt.transactionHash) === hash &&
      transactionHash(actual.hash) === hash &&
      validTransactionHash(receipt.blockHash) &&
      transactionHash(actual.blockHash) === transactionHash(receipt.blockHash) &&
      actual.blockNumber === receipt.blockNumber &&
      same(receipt.to, tx.to) &&
      same(receipt.from, tx.from) &&
      same(actual.from, tx.from) &&
      same(actual.to, tx.to) &&
      typeof actual.input === 'string' &&
      actual.input.toLowerCase() === tx.data.toLowerCase() &&
      quantity(actual.value) === 0n &&
      quantity(receipt.blockNumber) > 0n &&
      (receipt.status === '0x0' || receipt.status === '0x1') &&
      Array.isArray(receipt.logs),
    '未能确认链上交易与预览一致。请核对交易详情后重新核验。',
  )
  const block = blockOf(
    await read(p, 'eth_getBlockByNumber', [receipt.blockNumber, false], undefined, signal),
  )
  check(
    transactionHash(block.hash) === transactionHash(receipt.blockHash) &&
      block.number === quantity(receipt.blockNumber),
    '回执区块尚未确认。',
  )
  return { block, logs: receipt.logs, success: receipt.status === '0x1' }
}
