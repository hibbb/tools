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
  return filteredLogs(logs, filter)
}

// The explorer can lag the wallet head. Read an indexed prefix ending 32 blocks
// earlier, and cover the entire remaining interval with a direct RPC query.
type HistoryPrefix = { tag: `0x${string}`; hash: string; logs: ReturnType<typeof filteredLogs> }
export type HistoryCache = {
  prefixes: Map<string, HistoryPrefix>
  source: 'blockscout' | 'routescan'
  alchemyUnavailable?: boolean
  walletHistoryUnavailable?: boolean
}
export function newHistoryCache(): HistoryCache {
  return { prefixes: new Map(), source: 'blockscout' }
}

// The Graph supplies the baseline. Only the last 10 blocks need RPC logs.
async function verifiedApprovals(s: Snapshot, range: Parameters<GetLogs>[0]) {
  const { signal, rpc, block: head } = s
  check(head.number - BigInt(range.fromBlock) < 10n, 'V2 授权日志范围异常。')
  const pending: [string, () => Promise<unknown>][] = [
    ['钱包', () => rpc('eth_getLogs', [range], 10000)],
    ...(alchemyEnabled || hostedApprovals
      ? [
          [
            'Alchemy',
            () => alchemyLogs(alchemyProvider, range, head, undefined, false, signal),
          ] as [string, () => Promise<unknown>],
        ]
      : []),
    ['PublicNode', () => queryWorker({ recent: true, filter: range, hash: head.hash }, signal)],
    [
      'dRPC',
      () => queryWorker({ recent: true, drpc: true, filter: range, hash: head.hash }, signal),
    ],
  ]
  const failures = new Map<string, string>()
  let first: HistoryPrefix['logs'] | undefined

  for (let round = 0; round < 2; round++) {
    if (round) await new Promise((resolve) => setTimeout(resolve, 650))
    for (const [name, load] of pending.splice(0)) {
      signal?.throwIfAborted()
      let raw: unknown
      try {
        raw = await load()
      } catch (e) {
        signal?.throwIfAborted()
        if (e instanceof HistoryConflict) throw e
        const reason = e instanceof UpgradeError ? e.message : '请求失败'
        failures.set(name, reason.startsWith(name) ? reason.slice(name.length).trim() : reason)
        if (!/超时|范围|不支持/.test(reason)) pending.push([name, load])
        continue
      }
      failures.delete(name)
      const rows = filteredLogs(raw, range)
      if (!first) {
        first = rows
        continue
      }
      const prior = first
      const identity = (l: (typeof rows)[number]) =>
        [l.blockNumber, l.logIndex, l.transactionHash, ...l.topics, l.data].join(':').toLowerCase()
      check(
        rows.length === prior.length &&
          rows.every((row, i) => identity(row) === identity(prior[i]!)),
        'V2 全局授权日志来源不一致，请暂停升级。',
      )
      return rows
    }
    if (!pending.length) break
  }
  const detail = [...failures].map(([name, reason]) => name + ' ' + reason).join('；')
  throw new UpgradeError(
    `无法从两个来源核对 V2 全局授权（近期 ${BigInt(range.fromBlock)}–${BigInt(range.toBlock)}）。${detail}`,
  )
}

// Keep complete, block-anchored results so signing only needs the new suffix.
// Only V2 approvals require corroboration when the wallet supports full history.
export function preferredLogs(s: Snapshot, cache: HistoryCache = newHistoryCache()): GetLogs {
  const { block, rpc, signal } = s
  const boundary = block.number > 32n ? block.number - 32n : 0n
  let anchor: ReturnType<typeof blockOf> | undefined
  return async (filter) => {
    signal?.throwIfAborted()
    const from = BigInt(filter.fromBlock)
    check(filter.toBlock === block.tag && from <= block.number, '日志查询区块与预览不一致。')
    if (filter.address === contracts.v2) return verifiedApprovals(s, filter)
    const id = JSON.stringify([filter.address, filter.topics, filter.fromBlock])
    const short = block.number - from <= 32n
    const save = (raw: unknown) => {
      const logs = filteredLogs(raw, filter)
      cache.prefixes.set(id, { tag: block.tag, hash: block.hash, logs })
      return logs
    }

    let prefix = cache.prefixes.get(id)
    if (prefix) {
      const height = BigInt(prefix.tag)
      if (height < from || height > block.number || block.number - height > 128n) prefix = undefined
      else if (height === block.number) {
        if (prefix.hash === block.hash) return prefix.logs
        prefix = undefined
      } else {
        const verified = blockOf(await rpc('eth_getBlockByNumber', [prefix.tag, false]))
        if (verified.tag !== prefix.tag || verified.hash !== prefix.hash) prefix = undefined
      }
      if (!prefix) cache.prefixes.delete(id)
    }

    let walletFailed = false
    if (!prefix && (short || !cache.walletHistoryUnavailable)) {
      try {
        return save(await rpc('eth_getLogs', [filter], 10000))
      } catch {
        signal?.throwIfAborted()
        walletFailed = short
        if (!short) cache.walletHistoryUnavailable = true
      }
    }
    if (!prefix && !short && alchemyHistory && !cache.alchemyUnavailable) {
      try {
        return save(await alchemyLogs(alchemyProvider, filter, block, undefined, true, signal))
      } catch {
        signal?.throwIfAborted()
        cache.alchemyUnavailable = true
      }
    }
    if (!prefix && !short) {
      if (!anchor) {
        anchor = blockOf(await rpc('eth_getBlockByNumber', [toHex(boundary), false]))
        check(anchor.number === boundary, '钱包节点返回了错误的历史区块。')
      }
      const range = { ...filter, toBlock: anchor.tag }
      const query = { filter: range, hash: anchor.hash }
      if (cache.source === 'routescan') await new Promise((resolve) => setTimeout(resolve, 650))
      let logs: ReturnType<typeof filteredLogs>
      try {
        logs = filteredLogs(await queryWorker({ ...query, source: cache.source }, signal), range)
      } catch (error) {
        signal?.throwIfAborted()
        if (cache.source === 'routescan') throw error
        cache.source = 'routescan'
        logs = filteredLogs(await queryWorker({ ...query, source: cache.source }, signal), range)
      }
      prefix = { tag: anchor.tag, hash: anchor.hash, logs }
    }
    const suffix = {
      ...filter,
      fromBlock: prefix ? toHex(BigInt(prefix.tag) + 1n) : filter.fromBlock,
    }
    const combine = (raw: unknown) => save([...(prefix?.logs ?? []), ...filteredLogs(raw, suffix)])
    const prefixAnchor = prefix && { tag: prefix.tag, hash: prefix.hash }
    if (!walletFailed) {
      let raw: unknown
      try {
        raw = await rpc('eth_getLogs', [suffix], 10000)
      } catch {
        signal?.throwIfAborted()
      }
      if (raw !== undefined) return combine(raw)
    }
    if (alchemyEnabled) {
      try {
        return combine(
          await alchemyLogs(alchemyProvider, suffix, block, prefixAnchor, false, signal),
        )
      } catch {
        signal?.throwIfAborted()
      }
    }
    return combine(
      await queryWorker(
        {
          recent: true,
          filter: suffix,
          hash: block.hash,
          anchor: prefixAnchor,
        },
        signal,
      ),
    )
  }
}
