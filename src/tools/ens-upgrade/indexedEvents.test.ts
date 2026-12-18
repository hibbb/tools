import { afterEach, expect, test, vi } from 'vitest'
import { padHex } from 'viem'
import { indexedEvents, recentEvents, type Query } from './indexedEvents'
import { logsOf } from './history'
const hash = padHex('0x11'),
  node = padHex('0x22'),
  address = padHex('0x33', { size: 20 })
const query: Query = {
  hash,
  filter: { address, topics: [null, node], fromBlock: '0x0', toBlock: '0x10' },
}
const block = { height: 16, hash, is_pending_update: false }
const event = {
  address,
  topics: [hash, node, null, null],
  blockNumber: '0x0a',
  logIndex: '0x00',
  transactionHash: hash,
  data: '0x',
}
function mock(head: unknown, logs: unknown) {
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json(head))
    .mockResolvedValueOnce(Response.json(logs))
  vi.stubGlobal('fetch', request)
  return request
}
afterEach(() => {
  vi.unstubAllGlobals()
})
test('按指定区块及主题读取，规范化索引和空主题', async () => {
  const request = mock(block, { status: '1', message: 'OK', result: [event] })
  expect(logsOf(await indexedEvents(query), 16n)).toEqual([
    { ...event, topics: [hash, node], blockNumber: '0xa', logIndex: '0x0', removed: false },
  ])
  expect(request.mock.calls[1]?.[0]).toContain('toBlock=16&topic1=' + node)
})
test('仅接受明确的空日志响应', async () => {
  mock(block, { status: '0', message: 'No logs found', result: [] })
  await expect(indexedEvents(query)).resolves.toEqual([])
  mock(block, { status: '0', message: 'Rate limit', result: [] })
  await expect(indexedEvents(query)).rejects.toThrow()
})
test('拒绝未同步区块、错误主题、已移除事件及截断响应', async () => {
  for (const head of [
    { ...block, hash: node },
    { ...block, is_pending_update: true },
  ]) {
    const request = mock(head, {})
    await expect(indexedEvents(query)).rejects.toThrow()
    expect(request).toHaveBeenCalledTimes(1)
  }
  for (const result of [
    [{ ...event, topics: [hash, hash] }],
    [{ ...event, removed: true }],
    Array(1000).fill(event),
  ]) {
    mock(block, { status: '1', message: 'OK', result })
    await expect(indexedEvents(query)).rejects.toThrow()
  }
})

test('最近区块补查核对两端哈希及响应 ID', async () => {
  const recent = {
    ...query,
    recent: true as const,
    filter: { ...query.filter, fromBlock: '0xc' as const },
    anchor: { tag: '0xb', hash: node },
  }
  const result = [
    { jsonrpc: '2.0', id: 2, result: [] },
    { jsonrpc: '2.0', id: 1, result: { number: '0x10', hash } },
    { jsonrpc: '2.0', id: 3, result: { number: '0xb', hash: node } },
  ]
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(result)))
  await expect(recentEvents(recent)).resolves.toEqual([])
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(
        Response.json(
          result.map((row) => (row.id === 3 ? { ...row, result: { number: '0xb', hash } } : row)),
        ),
      ),
  )
  await expect(recentEvents(recent)).rejects.toThrow(/哈希不一致/)
})

test('Routescan 备用索引要求一致区块哈希，并明确指定日志分页上限', async () => {
  const request = mock(
    { result: { number: '0x10', hash } },
    { status: '1', message: 'OK', result: [] },
  )
  await expect(indexedEvents({ ...query, source: 'routescan' })).resolves.toEqual([])
  expect(request.mock.calls[0]?.[0]).toContain('action=eth_getBlockByNumber')
  expect(request.mock.calls[1]?.[0]).toContain('page=1&offset=1000')
  mock({ result: { number: '0x10', hash: node } }, {})
  await expect(indexedEvents({ ...query, source: 'routescan' })).rejects.toThrow(/哈希不一致/)
})
