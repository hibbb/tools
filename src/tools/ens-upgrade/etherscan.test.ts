import { afterEach, expect, test, vi } from 'vitest'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { namehash, toEventSelector, toHex } from 'viem'
import { historyQuery } from '../../../api/_history'
import { serveApprovals } from '../../../api/ens-approvals'
import { contracts } from './contracts'
import { deploymentBlocks } from './history'
import { indexedEvents, InvalidHistory } from './indexedEvents'

const node = namehash('kafei.eth'),
  hash = namehash('test.eth'),
  tag = toHex(26733664)
const child = toEventSelector('NewOwner(bytes32,bytes32,address)')
const filter = {
  address: contracts.registry,
  topics: [child, node],
  fromBlock: toHex(deploymentBlocks.registry),
  toBlock: tag,
}
const key = 'mock-etherscan-key'
afterEach(() => {
  vi.unstubAllGlobals()
})
test('主网合约、主题及区块范围白名单，禁止任意代理', () => {
  for (const id of ['legacy', 'registry', 'public1', 'public2', 'public3'] as const) {
    const history = {
      ...filter,
      address: contracts[id],
      topics: [id.startsWith('public') ? null : child, node],
      fromBlock: toHex(deploymentBlocks[id]),
    }
    const q = historyQuery({ history, expectedHash: hash })
    expect(q?.params.get('address')).toBe(history.address)
    expect(q?.params.get('topic0')).toBe(history.topics[0])
    expect(q?.params.get('offset')).toBe('1000')
  }
  for (const change of [
    { address: contracts.v2 },
    { topics: [null, node] },
    { topics: [child, '0x1'] },
    { fromBlock: '0x1' },
    { toBlock: 'latest' },
    { toBlock: '0x1' },
  ]) {
    expect(historyQuery({ history: { ...filter, ...change }, expectedHash: hash })).toBeUndefined()
  }
  expect(historyQuery({ history: filter })).toBeUndefined()
})
async function run(origin = 'https://tools.example', secret = key) {
  const req = {
    method: 'POST',
    headers: {
      origin,
      host: 'tools.example',
      'sec-fetch-site': 'same-origin',
      'content-type': 'application/json',
      'content-length': '450',
    },
    body: { history: filter, expectedHash: hash },
  }
  const res = { writeHead: vi.fn(), end: vi.fn() }
  await serveApprovals(
    req as unknown as IncomingMessage,
    res as unknown as ServerResponse,
    undefined,
    undefined,
    false,
    secret,
  )
  const raw = res.end.mock.calls[0]![0]
  expect(raw).not.toContain(key)
  return [res.writeHead.mock.calls[0]![0], JSON.parse(raw)]
}
test('密钥仅用于服务端，拒绝跨站请求、未配置密钥、限流和上游错误回显', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  expect(await run('https://other.example')).toEqual([403, null])
  expect(await run(undefined, '')).toEqual([404, null])
  expect(fetch).not.toHaveBeenCalled()
  const block = { result: { number: tag, hash } }
  fetch.mockResolvedValueOnce(Response.json({ error: key }))
  expect(await run()).toEqual([502, null])
  for (const message of ['No records found', 'Rate limit']) {
    fetch
      .mockResolvedValueOnce(Response.json(block))
      .mockResolvedValueOnce(Response.json({ status: '0', message, result: [] }))
    expect(await run()).toEqual(
      message === 'Rate limit' ? [502, null] : [200, { number: tag, hash, logs: [] }],
    )
  }
  for (const [url, options] of fetch.mock.calls) {
    const u = new URL(url)
    expect(u.origin).toBe('https://api.etherscan.io')
    expect(u.searchParams.get('chainid')).toBe('1')
    expect(options.redirect).toBe('error')
  }
})
test('Etherscan 快照冲突、错误名称和满页均阻断', async () => {
  const query = { filter, hash, source: 'etherscan' as const }
  const event = {
    address: filter.address,
    topics: [child, node, hash],
    blockNumber: tag,
    logIndex: '0x',
    transactionHash: hash,
    data: '0x',
  }
  for (const change of [
    { hash: node },
    { logs: Array(1000).fill(event) },
    { logs: [{ ...event, topics: [child, hash, node] }] },
    {},
  ]) {
    const fetch = vi
      .fn()
      .mockResolvedValue(Response.json({ number: tag, hash, logs: [event], ...change }))
    vi.stubGlobal('fetch', fetch)
    if ('hash' in change || 'logs' in change)
      await expect(indexedEvents(query)).rejects.toThrow('hash' in change ? InvalidHistory : Error)
    else expect(await indexedEvents(query)).toEqual([{ ...event, logIndex: '0x0', removed: false }])
    expect(fetch.mock.calls[0]![0]).toBe('/api/ens-approvals')
  }
})
