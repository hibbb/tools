import { toHex } from 'viem'
import { blockOf } from '../../chain/read'
import { contracts, check, UpgradeError } from './contracts'
import { filteredLogs, type GetLogs } from './history'
import { read, type Snapshot } from './node'
import type { Provider } from '../../wallet'
import { alchemyEnabled, alchemyHistory, alchemyProvider, queryWorker } from './publicProvider'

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
    check(
      block.tag === expected.tag && block.hash === expected.hash,
      'Alchemy 与钱包的区块哈希不一致。',
    )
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
    logs.push(...filteredLogs(await read(provider, 'eth_getLogs', [part], undefined, signal), part))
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
// Approval scans must agree across two sources even for an empty result.
// Indexers may lag, so use them only for the prefix; recent blocks need direct RPC.
async function verifiedApprovals(
  s: Snapshot,
  filter: Parameters<GetLogs>[0],
  prefix?: HistoryPrefix,
) {
  const { block, signal, rpc } = s
  const logs = [...(prefix?.logs ?? [])]
  let anchor: Anchor | undefined = prefix && { tag: prefix.tag, hash: prefix.hash }
  const compare = async (range: typeof filter, head: Anchor, recent: boolean) => {
    const sources = [
      () => rpc('eth_getLogs', [range], 10000),
      ...(recent
        ? [() => queryWorker({ recent: true, filter: range, hash: head.hash, anchor }, signal)]
        : (['blockscout', 'routescan'] as const).map(
            (source) => () => queryWorker({ source, filter: range, hash: head.hash }, signal),
          )),
      ...((recent ? alchemyEnabled : alchemyHistory)
        ? [() => alchemyLogs(alchemyProvider, range, head, anchor, !recent, signal)]
        : []),
    ]
    let first: ReturnType<typeof filteredLogs> | undefined
    for (const fetch of sources) {
      let rows: ReturnType<typeof filteredLogs>
      try {
        rows = filteredLogs(await fetch(), range)
      } catch {
        signal?.throwIfAborted()
        continue
      }
      if (!first) {
        first = rows
        continue
      }
      const prior = first
      const identity = (l: (typeof rows)[number]) =>
        [l.blockNumber, l.logIndex, l.transactionHash, ...l.topics, l.data].join(':').toLowerCase()
      check(
        rows.length === first.length &&
          rows.every((row, j) => identity(row) === identity(prior[j]!)),
        'V2 全局授权日志来源不一致，请暂停升级。',
      )
      logs.push(...rows)
      return
    }
    throw new UpgradeError('无法从两个来源核对 V2 全局授权，请稍后重试或更换钱包节点。')
  }
  if (!prefix && block.number - BigInt(filter.fromBlock) > 32n) {
    const end = block.number - 32n
    const historical = blockOf(await rpc('eth_getBlockByNumber', [toHex(end), false]))
    check(historical.number === end, 'V2 授权历史区块不一致。')
    await compare({ ...filter, toBlock: historical.tag }, historical, false)
    anchor = historical
  }
  const fromBlock = anchor ? toHex(BigInt(anchor.tag) + 1n) : filter.fromBlock
  await compare({ ...filter, fromBlock }, block, true)
  return logs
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

    if (filter.address === contracts.v2) return save(await verifiedApprovals(s, filter, prefix))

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
