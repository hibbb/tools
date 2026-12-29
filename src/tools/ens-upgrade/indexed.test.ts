import { afterEach, expect, test, vi } from 'vitest'
import { contracts } from './contracts'
import { padHex } from 'viem'
import { newHistoryCache, preferredLogs } from './indexed'
import type { Snapshot } from './node'
import type { Query, RecentQuery } from './indexedEvents'

const hash = padHex('0x11'),
  headHash = padHex('0x22')
const filter = {
  address: padHex('0x33', { size: 20 }),
  topics: [hash],
  fromBlock: '0x0' as const,
  toBlock: '0x64' as const,
}
const event = (blockNumber: string) => ({
  address: filter.address,
  topics: [hash],
  blockNumber,
  logIndex: '0x0',
  transactionHash: hash,
  data: '0x',
  removed: false,
})

function fixture(walletFails = false) {
  const queries: (Query | RecentQuery)[] = []
  vi.stubGlobal(
    'Worker',
    class {
      onmessage?: (event: { data: unknown }) => void
      terminate() {}
      postMessage(query: Query | RecentQuery) {
        queries.push(query)
        queueMicrotask(() =>
          this.onmessage?.({
            data: {
              result: [
                {
                  ...event(
                    query.filter.address === contracts.v2
                      ? '0x5b'
                      : 'recent' in query
                        ? query.filter.fromBlock === '0x65'
                          ? '0x65'
                          : '0x45'
                        : '0x44',
                  ),
                  address: query.filter.address,
                },
              ],
            },
          }),
        )
      }
    },
  )
  const rpc = vi.fn(async (method: string, params?: unknown[]) => {
    if (method === 'eth_getBlockByNumber') return { hash, number: '0x44', timestamp: '0x10' }
    if (walletFails) throw Error('wallet does not support logs')
    const range = params?.[0] as Query['filter']
    return [event(range.toBlock === '0x44' ? '0x44' : range.fromBlock === '0x65' ? '0x65' : '0x45')]
  })
  const s = { block: { number: 100n, tag: '0x64', hash: headHash }, rpc } as unknown as Snapshot
  return { queries, rpc, s }
}
afterEach(() => vi.unstubAllGlobals())

test.each([false, true])('分段核对历史与近期区间，钱包失败 %s', async (fails) => {
  const { queries, s, rpc } = fixture(fails)
  expect(await preferredLogs(s)(filter)).toEqual([event('0x44'), event('0x45')])
  expect(queries[0]).toEqual({ filter: { ...filter, toBlock: '0x44' }, hash, source: 'routescan' })
  expect(queries.at(-1)).toMatchObject({
    recent: true,
    filter: { ...filter, fromBlock: '0x45' },
    hash: headHash,
    anchor: { tag: '0x44', hash },
  })
  expect(queries).toHaveLength(fails ? 4 : 2)
  expect(rpc.mock.calls.map((c) => c[0])).toEqual([
    'eth_getBlockByNumber',
    'eth_getLogs',
    'eth_getLogs',
  ])
})
test('拒绝最近区间收到旧区块的事件', async () => {
  const { rpc, s } = fixture()
  rpc
    .mockResolvedValueOnce({ hash, number: '0x44', timestamp: '0x10' })
    .mockResolvedValueOnce([event('0x44')])
    .mockResolvedValueOnce([event('0x44')])
  await expect(preferredLogs(s)(filter)).rejects.toThrow(/历史事件不完整/)
})
test('钱包返回空历史不能覆盖另一来源的事件', async () => {
  const { rpc, s, queries } = fixture()
  rpc.mockResolvedValueOnce({ hash, number: '0x44', timestamp: '0x10' }).mockResolvedValueOnce([])
  const cache = newHistoryCache()
  await expect(preferredLogs(s, cache)(filter)).rejects.toThrow(/来源不一致/)
  expect(cache.prefixes.size).toBe(0)
  expect(queries).toHaveLength(1)
})
test('同高度区块哈希变化时废弃整个快照', async () => {
  const { s } = fixture()
  const cache = newHistoryCache()
  await preferredLogs(s, cache)(filter)
  await expect(preferredLogs({ ...s, block: { ...s.block, hash } }, cache)(filter)).rejects.toThrow(
    /快照/,
  )
  expect(cache.prefixes.size).toBe(0)
})
test('取消钱包日志查询后不启动备用索引服务', async () => {
  const { queries, rpc, s } = fixture()
  const controller = new AbortController()
  rpc.mockImplementationOnce(async () => {
    controller.abort()
    throw controller.signal.reason
  })
  await expect(preferredLogs({ ...s, signal: controller.signal })(filter)).rejects.toThrow()
  expect(queries).toHaveLength(0)
  expect(rpc).toHaveBeenCalledTimes(1)
})

test('完整历史缓存由区块哈希锁定，签名前只补查新增区块', async () => {
  const { rpc, queries, s } = fixture()
  const cache = newHistoryCache()
  expect(await preferredLogs(s, cache)(filter)).toEqual([event('0x44'), event('0x45')])
  expect(queries).toHaveLength(2)
  rpc.mockClear()
  expect(await preferredLogs(s, cache)(filter)).toEqual([event('0x44'), event('0x45')])
  expect(rpc).not.toHaveBeenCalled()
  rpc.mockResolvedValueOnce({ hash: headHash, number: '0x64', timestamp: '0x10' })
  rpc.mockResolvedValueOnce([event('0x65')])
  const next = {
    ...s,
    block: { ...s.block, number: 101n, hash: padHex('0x33'), tag: '0x65' as const },
  }
  expect(await preferredLogs(next, cache)({ ...filter, toBlock: '0x65' })).toEqual([
    event('0x44'),
    event('0x45'),
    event('0x65'),
  ])
  expect(queries).toHaveLength(3)
  expect(rpc.mock.calls).toEqual([
    ['eth_getBlockByNumber', ['0x64', false]],
    ['eth_getLogs', [{ ...filter, fromBlock: '0x65', toBlock: '0x65' }], 10000],
  ])
})

test('V2 授权日志空响应需第二来源确认，冲突时禁止缓存', async () => {
  const { s, rpc } = fixture()
  const cache = newHistoryCache()
  rpc.mockResolvedValueOnce([])
  const query = preferredLogs(s, cache)
  const f = { ...filter, address: contracts.v2, fromBlock: '0x5b' as const }
  await expect(query(f)).rejects.toThrow(/来源不一致/)
  expect(cache.prefixes.size).toBe(0)
  rpc.mockResolvedValueOnce([])
  vi.stubGlobal(
    'Worker',
    class {
      constructor() {
        throw Error()
      }
    },
  )
  await expect(query(f)).rejects.toThrow(/两个来源/)
})

test('近期钱包不可用时使用 dRPC 补足两路，哈希冲突禁止使用其他来源放行', async () => {
  const { s, queries } = fixture(true)
  const f = { ...filter, address: contracts.v2, fromBlock: '0x5b' as const }
  expect(await preferredLogs(s)(f)).toHaveLength(1)
  expect(queries[1]).toMatchObject({ drpc: true })
  vi.stubGlobal(
    'Worker',
    class {
      onmessage?: (e: { data: unknown }) => void
      terminate() {}
      postMessage() {
        this.onmessage?.({ data: { conflict: true, error: '授权区块哈希不一致' } })
      }
    },
  )
  await expect(preferredLogs(s)(f)).rejects.toThrow(/哈希不一致/)
})

test.each(['ok', 'offline', 'conflict', 'single'])('子名称历史双源核验 %s', async (mode) => {
  const { s, rpc } = fixture(true)
  const used: string[] = []
  vi.stubGlobal(
    'Worker',
    class {
      onmessage?: (e: { data: unknown }) => void
      terminate() {}
      postMessage(query: Query | RecentQuery) {
        const source = query.source ?? 'rpc'
        used.push(source)
        const failed =
          (mode === 'offline' && source === 'etherscan') ||
          (mode === 'single' && source !== 'routescan')
        const conflict = mode === 'conflict' && source === 'routescan'
        this.onmessage?.({
          data: failed
            ? { error: source + ' 查询失败。' }
            : conflict
              ? { conflict: true, error: '历史区块哈希不一致。' }
              : { result: [] },
        })
      }
    },
  )
  const cache = newHistoryCache()
  const result = preferredLogs(
    s,
    cache,
  )({ ...filter, address: contracts.registry, topics: [hash, headHash] })
  if (mode === 'conflict' || mode === 'single') {
    await expect(result).rejects.toThrow(mode === 'conflict' ? /哈希不一致/ : /两个来源核对子名称/)
    expect(cache.prefixes.size).toBe(0)
    if (mode === 'conflict') expect(used).toEqual(['etherscan', 'routescan'])
  } else {
    await expect(result).resolves.toEqual([])
    expect(used.slice(0, 2)).toEqual(['etherscan', 'routescan'])
    expect(used.includes('blockscout')).toBe(mode === 'offline')
    expect(rpc.mock.calls.filter((c) => c[0] === 'eth_getLogs')).toHaveLength(
      mode === 'offline' ? 2 : 1,
    )
  }
})
