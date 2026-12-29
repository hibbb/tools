import { readJson } from '../../chain/readJson'
import type { GetLogs, Log } from './history'

export type GraphQuery = { graph: true; owner: string; hash: string }
export function graphRead({ owner, hash }: GraphQuery) {
  return fetchJson('/api/ens-approvals', 'ENS Subgraph', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ owner, hash }),
  })
}
export type Query = {
  filter: Parameters<GetLogs>[0]
  hash: string
  source?: 'blockscout' | 'routescan' | 'etherscan'
}
export type RecentQuery = Query & {
  recent: true
  drpc?: boolean
  anchor?: { tag: string; hash: string }
}

export class LogsError extends Error {}
export class InvalidHistory extends LogsError {}

async function fetchJson(url: string, source: string, options?: RequestInit) {
  let response: Response
  try {
    response = await fetch(url, {
      ...options,
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: url.startsWith('/') ? 'same-origin' : 'no-referrer',
      cache: 'no-store',
    })
  } catch {
    throw new LogsError(source + ' 网络连接失败，请检查网络或浏览器跨域访问。')
  }
  if (!response.ok || response.status === 204) {
    if (source === 'Etherscan' && response.status === 404)
      throw new LogsError('未配置 Etherscan 历史查询。')
    if (source === 'ENS Subgraph') {
      if (response.status === 404)
        throw new LogsError('未配置 ENS 授权接口，请检查服务端 THE_GRAPH_API_KEY。')
      if (response.status === 502)
        throw new LogsError('ENS Subgraph 暂未返回有效快照，请稍后重试或检查密钥和域名限制。')
    }
    throw new LogsError(
      source +
        (response.status === 429 ? ' 请求频率受限。' : ' 接口返回 HTTP ' + response.status + '。'),
    )
  }
  try {
    return await readJson(response, 2_000_000)
  } catch {
    throw new LogsError(source + ' 返回非 JSON 或无效响应。')
  }
}

const routescanUrl = 'https://api.routescan.io/v2/network/mainnet/evm/1/etherscan/api'
async function get(path: string, source: 'blockscout' | 'routescan') {
  const label = source === 'routescan' ? 'Routescan' : 'Blockscout'
  const data = await fetchJson(
    (source === 'routescan' ? routescanUrl : 'https://eth.blockscout.com/api') + path,
    label,
  )
  if (!data || typeof data !== 'object' || Array.isArray(data))
    throw new LogsError(label + ' 响应结构异常。')
  return data as Record<string, unknown>
}
function position(value: unknown) {
  if (typeof value !== 'string' || !/^0x[\da-f]{0,16}$/i.test(value)) throw Error()
  return ('0x' + BigInt(value === '0x' ? '0x0' : value).toString(16)) as Log['logIndex']
}
export async function indexedEvents({ filter, hash, source = 'blockscout' }: Query) {
  const { address, topics, fromBlock, toBlock } = filter
  const end = BigInt(toBlock).toString()
  const label =
    source === 'etherscan' ? 'Etherscan' : source === 'routescan' ? 'Routescan' : 'Blockscout'
  if (source === 'etherscan') {
    if (Array.isArray(address)) throw Error()
    const response = (await fetchJson('/api/ens-approvals', label, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ history: filter, expectedHash: hash }),
    })) as Record<string, unknown>
    if (response.number !== toBlock || response.hash !== hash.toLowerCase())
      throw new InvalidHistory('Etherscan 历史区块哈希不一致。')
    return parseLogs(response.logs, address, filter, label)
  }
  if (source === 'routescan') {
    const { result } = await get(
      '?' +
        new URLSearchParams({
          module: 'proxy',
          action: 'eth_getBlockByNumber',
          tag: toBlock,
          boolean: 'false',
        }),
      source,
    )
    const block = result as { number?: unknown; hash?: unknown } | null
    if (!block) throw new LogsError('Routescan 历史区块未同步。')
    if (block.number !== toBlock || block.hash !== hash.toLowerCase())
      throw new InvalidHistory(label + ' 历史区块哈希不一致。')
    // Keyless Routescan data API is limited to two requests per second.
    await new Promise((resolve) => setTimeout(resolve, 650))
  } else {
    const block = await get('/v2/blocks/' + end, source)
    if (block.hash && block.hash !== hash.toLowerCase())
      throw new InvalidHistory('Blockscout 区块哈希不一致。')
    if (
      block.hash !== hash.toLowerCase() ||
      String(block.height) !== end ||
      block.is_pending_update !== false
    )
      throw new LogsError(label + ' 历史区块未同步或区块哈希不一致。')
  }
  const logs: Log[] = []
  for (const contract of Array.isArray(address) ? address : [address]) {
    const params = new URLSearchParams({
      module: 'logs',
      action: 'getLogs',
      address: contract,
      fromBlock: BigInt(fromBlock).toString(),
      toBlock: end,
    })
    if (source === 'routescan') {
      params.set('page', '1')
      params.set('offset', '1000')
    }
    // The label hash alone narrows parent events. Match the full tuple locally.
    if (topics[2]) params.set('topic2', topics[2])
    else if (topics[1]) {
      params.set('topic1', topics[1])
      if (topics[0]) {
        params.set('topic0', topics[0])
        params.set('topic0_1_opr', 'and')
      }
    } else if (topics.length) throw Error()
    const { status, message, result } = await get('?' + params, source)
    if (!Array.isArray(result)) throw new LogsError(label + ' 日志查询失败或结果达到接口上限。')
    if (
      !result.length &&
      ((status === '0' && message === 'No logs found') ||
        (source === 'routescan' && status === '1' && message === 'OK'))
    )
      continue
    if (status !== '1' || message !== 'OK' || !result.length)
      throw new LogsError(label + ' 日志接口未成功返回结果。')
    logs.push(...parseLogs(result, contract, filter, label))
  }
  return logs.sort(compareLogs)
}

function compareLogs(a: Log, b: Log) {
  return (
    Number(BigInt(a.blockNumber) - BigInt(b.blockNumber)) ||
    Number(BigInt(a.logIndex) - BigInt(b.logIndex))
  )
}

function parseLogs(
  result: unknown,
  contract: Log['address'],
  filter: Query['filter'],
  label: string,
) {
  const { topics, fromBlock, toBlock } = filter
  if (!Array.isArray(result)) throw new InvalidHistory(label + ' 响应结构异常。')
  if (result.length >= 1000) throw new InvalidHistory(label + ' 日志达到上限。')
  const logs: Log[] = []
  for (const item of result) {
    if (
      item.address.toLowerCase() !== contract.toLowerCase() ||
      !Array.isArray(item.topics) ||
      item.topics.length > 4 ||
      ('removed' in item && item.removed !== false)
    )
      throw Error()
    const event = [...item.topics]
    while (event.length && event.at(-1) === null) event.pop()
    if (!event.every((t) => typeof t === 'string' && /^0x[\da-f]{64}$/.test(t))) throw Error()
    if (topics[2] && event[2] === topics[2] && event[1] !== topics[1]) continue
    if (!topics.every((t, i) => t === null || event[i] === t)) throw Error()
    const blockNumber = position(item.blockNumber)
    if (BigInt(blockNumber) < BigInt(fromBlock) || BigInt(blockNumber) > BigInt(toBlock))
      throw Error()
    logs.push({
      address: contract,
      topics: event,
      blockNumber,
      logIndex: position(item.logIndex),
      data: item.data,
      transactionHash: item.transactionHash,
      removed: false,
    })
  }
  return logs.sort(compareLogs)
}

// Bound direct RPC queries to the recent suffix.
// Verify both ends against the wallet before accepting any logs.
export async function recentEvents({ filter, hash, anchor, drpc }: RecentQuery) {
  const node = drpc ? 'dRPC' : 'PublicNode'
  const calls: { jsonrpc: string; id: number; method: string; params: unknown[] }[] = [
    { jsonrpc: '2.0', id: 1, method: 'eth_getBlockByNumber', params: [filter.toBlock, false] },
    { jsonrpc: '2.0', id: 2, method: 'eth_getLogs', params: [filter] },
  ]
  if (anchor)
    calls.push({
      jsonrpc: '2.0',
      id: 3,
      method: 'eth_getBlockByNumber',
      params: [anchor.tag, false],
    })
  if (BigInt(filter.toBlock) - BigInt(filter.fromBlock) >= 128n)
    throw new LogsError('最近区块范围异常。')
  const raw = await fetchJson(
    drpc ? 'https://eth.drpc.org/' : 'https://ethereum-rpc.publicnode.com/',
    node,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(calls),
    },
  )
  if (
    !Array.isArray(raw) ||
    raw.length !== calls.length ||
    raw.some((row) => !row || row.jsonrpc !== '2.0' || 'error' in row)
  )
    throw new LogsError(node + ' 最近区块查询失败。')
  const responses = raw
  function result(id: number) {
    const rows = responses.filter((row) => row.id === id)
    if (rows.length !== 1) throw new InvalidHistory(node + ' RPC 响应不一致。')
    return rows[0].result
  }
  function verifyBlock(id: number, tag: string, expected: string) {
    const block = result(id)
    if (!block) throw new LogsError(node + ' 区块未同步。')
    if (block.number !== tag || block.hash !== expected)
      throw new InvalidHistory(node + ' 与钱包的区块哈希不一致。')
  }
  verifyBlock(1, filter.toBlock, hash)
  if (anchor) verifyBlock(3, anchor.tag, anchor.hash)
  const logs = result(2)
  if (!Array.isArray(logs)) throw new InvalidHistory(node + ' 返回无效事件。')
  return logs
}

export type PublicQuery = {
  publicRead: true
  method: string
  params: unknown[]
  source?: 'alchemy'
}
declare const __TOOLS_HOSTED_APPROVALS__: boolean
export async function publicRead({ method, params, source }: PublicQuery) {
  if (
    !['eth_chainId', 'eth_getBlockByNumber', 'eth_getCode', 'eth_call', 'eth_getLogs'].includes(
      method,
    )
  )
    throw new LogsError('公共节点仅支持只读检查。')
  const label = source === 'alchemy' ? 'Alchemy' : 'PublicNode'
  const data = (await fetchJson(
    source === 'alchemy'
      ? __TOOLS_HOSTED_APPROVALS__
        ? '/api/ens-approvals'
        : '/__tools/alchemy'
      : 'https://ethereum-rpc.publicnode.com/',
    label,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    },
  )) as { jsonrpc?: unknown; id?: unknown; result?: unknown; error?: unknown }
  if (data?.jsonrpc !== '2.0' || data.id !== 1 || 'error' in data || !('result' in data))
    throw new LogsError(label + ' 只读请求失败。')
  return data.result
}
