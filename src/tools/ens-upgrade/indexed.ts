import { toHex } from 'viem'
import { blockOf } from '../../chain/read'
import { contracts, check, UpgradeError, HistoryConflict } from './contracts'
import { filteredLogs, type GetLogs } from './history'
import { read, type Snapshot } from './node'
import type { Provider } from '../../wallet'
import {
  hostedApprovals,
  alchemyEnabled,
  alchemyHistory,
  alchemyProvider,
  publicProvider,
  queryWorker,
} from './publicProvider'

type Anchor = { tag: string; hash: string }

// Free-tier requests are split into inclusive ranges of at most 10 blocks.
// Both ends of the query are checked against the wallet snapshot.
export async function alchemyLogs(
  provider: Provider,
  filter: Parameters<GetLogs>[0],
  head: Anchor,
  anchor?: Anchor,
  long = false,
  signal?: AbortSignal,
) {
  const verify = async (expected: Anchor) => {
    const block = blockOf(
      await read(provider, 'eth_getBlockByNumber', [expected.tag, false], undefined, signal),
    )
    if (block.tag !== expected.tag || block.hash !== expected.hash)
      throw new HistoryConflict('Alchemy 与钱包的区块哈希不一致。')
  }
  await verify(head)
  if (anchor) await verify(anchor)
  const first = BigInt(filter.fromBlock),
    last = BigInt(filter.toBlock)
  check(first <= last && (long || last - first < 128n), 'Alchemy 日志区间异常。')
  const logs: ReturnType<typeof filteredLogs> = []
  for (let from = first; from <= last;) {
    const to = long || last - from < 10n ? last : from + 9n
    const part = { ...filter, fromBlock: toHex(from), toBlock: toHex(to) }
    const raw = await read(provider, 'eth_getLogs', [part], undefined, signal)
    try {
      logs.push(...filteredLogs(raw, part))
    } catch {
      throw new HistoryConflict('Alchemy 授权或历史日志不完整。')
    }
    from = to + 1n
  }
  await verify(head)
  if (logs.length >= 1000) throw new HistoryConflict('Alchemy 授权或历史日志不完整。')
  return filteredLogs(logs, filter)
}

// The explorer can lag the wallet head. Read an indexed prefix ending 32 blocks
// earlier, and cover the entire remaining interval with a direct RPC query.
type HistoryPrefix = { tag: `0x${string}`; hash: string; logs: ReturnType<typeof filteredLogs> }
export type HistoryCache = {
  prefixes: Map<string, HistoryPrefix>
  routescanAt?: number
  alchemyUnavailable?: boolean
  walletHistoryUnavailable?: boolean
}
export function newHistoryCache(): HistoryCache {
  return { prefixes: new Map() }
}

type Range = Parameters<GetLogs>[0]
type Source = [string, () => Promise<unknown>]

function logId(log: HistoryPrefix['logs'][number]) {
  return [log.address, log.blockNumber, log.logIndex, log.transactionHash, ...log.topics, log.data]
    .join(':')
    .toLowerCase()
}

// A successful empty response is evidence from one source only. Never retry a conflict.
async function corroborate(range: Range, sources: Source[], signal?: AbortSignal) {
  const approval = range.address === contracts.v2
  const failures = new Map<string, string>()
  let first: HistoryPrefix['logs'] | undefined
  for (let round = 0; round < (approval ? 2 : 1); round++) {
    if (round) await new Promise((resolve) => setTimeout(resolve, 650))
    for (const [name, load] of sources.splice(0)) {
      signal?.throwIfAborted()
      let raw
      try {
        raw = await load()
      } catch (e) {
        signal?.throwIfAborted()
        if (e instanceof HistoryConflict) throw e
        const reason = e instanceof UpgradeError ? e.message : '请求失败'
        failures.set(name, reason)
        if (approval && !/超时|范围|不支持/.test(reason)) sources.push([name, load])
        continue
      }
      failures.delete(name)
      let rows: HistoryPrefix['logs']
      try {
        rows = filteredLogs(raw, range)
      } catch {
        throw new HistoryConflict('历史事件不完整。请稍后重试、更换钱包节点，或通过 ENS App 升级。')
      }
      // A prepared proxy has its own deployment receipt, role and record checks.
      if (!range.topics.length) return rows
      if (!first) {
        first = rows
        continue
      }
      const prior = first
      if (rows.length !== prior.length || rows.some((row, i) => logId(row) !== logId(prior[i]!)))
        throw new HistoryConflict(
          approval
            ? 'V2 全局授权日志来源不一致，请暂停升级。'
            : '子名称或解析记录日志来源不一致，请重新检查。',
        )
      return rows
    }
    if (!sources.length) break
  }
  const detail = [...failures]
    .map(([name, reason]) => (reason === '请求失败' ? name + ' ' + reason : reason))
    .join(' ')
  const children = range.address === contracts.registry || range.address === contracts.legacy
  throw new UpgradeError(
    (approval
      ? '无法从两个来源核对 V2 全局授权（近期 ' +
        BigInt(range.fromBlock) +
        '–' +
        BigInt(range.toBlock) +
        '）。'
      : children
        ? '无法从两个来源核对子名称历史，请稍后重试。'
        : range.topics.length
          ? '无法从两个来源核对解析记录历史，请稍后重试。'
          : '历史事件未能核实，请稍后重试。') +
      ' ' +
      detail,
  )
}

export function preferredLogs(s: Snapshot, cache: HistoryCache = newHistoryCache()): GetLogs {
  const { block, rpc, signal } = s
  const boundary = block.number - 32n
  let anchor: ReturnType<typeof blockOf> | undefined
  async function segment(range: Range, head: Anchor, long: boolean, prior?: Anchor) {
    const approval = range.address === contracts.v2
    const sources: Source[] = []
    const historical = long && range.topics.length === 2 && !Array.isArray(range.address)
    const routescan: Source = [
      'Routescan',
      async () => {
        const wait = (cache.routescanAt ?? 0) - Date.now()
        if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
        signal?.throwIfAborted()
        try {
          return await queryWorker({ filter: range, hash: head.hash, source: 'routescan' }, signal)
        } finally {
          cache.routescanAt = Date.now() + 650
        }
      },
    ]
    if (historical)
      sources.push(
        [
          'Etherscan',
          () => queryWorker({ filter: range, hash: head.hash, source: 'etherscan' }, signal),
        ],
        routescan,
      )
    if (!long || !cache.walletHistoryUnavailable)
      sources.push([
        '钱包',
        async () => {
          try {
            return await rpc('eth_getLogs', [range], 10000)
          } catch (e) {
            if (long) cache.walletHistoryUnavailable = true
            throw e
          }
        },
      ])
    if (long) {
      if (!historical) sources.push(routescan)
      sources.push([
        'Blockscout',
        () => queryWorker({ filter: range, hash: head.hash, source: 'blockscout' }, signal),
      ])
    } else {
      for (const drpc of [false, true]) {
        if (!drpc && s.provider === publicProvider) continue
        sources.push([
          drpc ? 'dRPC' : 'PublicNode',
          () =>
            queryWorker(
              { recent: true, filter: range, hash: head.hash, anchor: prior, drpc },
              signal,
            ),
        ])
      }
    }
    const alchemy = long
      ? alchemyHistory && !cache.alchemyUnavailable
      : alchemyEnabled || (approval && hostedApprovals)
    if (alchemy && s.provider !== alchemyProvider)
      sources.splice(long ? sources.length - 1 : approval ? 1 : 2, 0, [
        'Alchemy',
        async () => {
          try {
            return await alchemyLogs(alchemyProvider, range, head, prior, long, signal)
          } catch (e) {
            if (long) cache.alchemyUnavailable = true
            throw e
          }
        },
      ])
    return corroborate(range, sources, signal)
  }
  return async (filter) => {
    signal?.throwIfAborted()
    const from = BigInt(filter.fromBlock)
    check(filter.toBlock === block.tag && from <= block.number, '日志查询区块与预览不一致。')

    const id = JSON.stringify([filter.address, filter.topics, filter.fromBlock])
    let prefix = cache.prefixes.get(id)
    try {
      if (filter.address === contracts.v2) {
        check(block.number - from < 10n, 'V2 授权日志范围异常。')
        return await segment(filter, block, false)
      }
      if (prefix) {
        const height = BigInt(prefix.tag)
        if (height < from || height > block.number || block.number - height > 128n)
          prefix = undefined
        else {
          const verified =
            height === block.number
              ? block
              : blockOf(await rpc('eth_getBlockByNumber', [prefix.tag, false]))
          if (verified.tag !== prefix.tag || verified.hash !== prefix.hash)
            throw new HistoryConflict('历史快照发生变化，请重新预览。')
          if (height === block.number) return prefix.logs
        }
      }
      if (!prefix && from < boundary) {
        anchor ??= blockOf(await rpc('eth_getBlockByNumber', [toHex(boundary), false]))
        check(anchor.number === boundary, '钱包节点返回了错误的历史区块。')
        const logs = await segment({ ...filter, toBlock: anchor.tag }, anchor, true)
        prefix = { tag: anchor.tag, hash: anchor.hash, logs }
      }
      const suffix = prefix ? { ...filter, fromBlock: toHex(BigInt(prefix.tag) + 1n) } : filter
      const tail = await segment(
        suffix,
        block,
        false,
        prefix && { tag: prefix.tag, hash: prefix.hash },
      )
      const logs = filteredLogs([...(prefix?.logs ?? []), ...tail], filter)
      cache.prefixes.set(id, { tag: block.tag, hash: block.hash, logs })
      return logs
    } catch (e) {
      cache.prefixes.clear()
      throw e
    }
  }
}
