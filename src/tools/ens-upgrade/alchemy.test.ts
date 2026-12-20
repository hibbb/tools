import { expect, test, vi } from 'vitest'
import { padHex, toHex } from 'viem'
import type { IncomingMessage } from 'node:http'
import { localRequest, validAlchemyRequest } from '../../../alchemyProxy'
import { alchemyLogs } from './indexed'
import type { Provider } from '../../wallet'

const contract = padHex('0x11', { size: 20 }),
  hash = padHex('0xab')
const filter = {
  address: contract,
  topics: [hash],
  fromBlock: '0x1' as const,
  toBlock: '0xa' as const,
}
const envelope = (method: string, params: unknown[]) => ({ jsonrpc: '2.0', id: 1, method, params })
test('本地 Alchemy 仅接受白名单读请求，免费历史区间最多十个区块', () => {
  expect(validAlchemyRequest(envelope('eth_getLogs', [filter]), false)).toBe(true)
  expect(validAlchemyRequest(envelope('eth_getLogs', [{ ...filter, toBlock: '0xb' }]), false)).toBe(
    false,
  )
  expect(validAlchemyRequest(envelope('eth_getLogs', [{ ...filter, toBlock: '0xb' }]), true)).toBe(
    true,
  )
  expect(validAlchemyRequest(envelope('eth_sendTransaction', [{ to: contract }]), true)).toBe(false)
  expect(
    validAlchemyRequest(envelope('eth_call', [{ to: contract, data: '0x1234' }, 'latest']), false),
  ).toBe(true)
  expect(
    validAlchemyRequest(
      envelope('eth_call', [{ to: contract, data: '0x1234', value: '0x1' }, 'latest']),
      false,
    ),
  ).toBe(false)
  expect(
    validAlchemyRequest(envelope('eth_getLogs', [{ ...filter, address: undefined }]), true),
  ).toBe(false)
})
test('拒绝非本地连接、伪造 Host 以及跨站 Origin', () => {
  const request = (host: string, origin: string, remoteAddress: string) =>
    ({ headers: { host, origin }, socket: { remoteAddress } }) as IncomingMessage
  expect(localRequest(request('localhost:5173', 'http://localhost:5173', '::1'))).toBe(true)
  expect(localRequest(request('localhost:5173', 'http://evil.example', '::1'))).toBe(false)
  expect(localRequest(request('evil.example', 'http://evil.example', '::1'))).toBe(false)
  expect(localRequest(request('localhost:5173', 'http://localhost:5173', '192.168.0.1'))).toBe(
    false,
  )
})
test('Alchemy 补查连续区块并复核区块哈希', async () => {
  const head = { tag: '0x20', hash }
  const calls = vi.fn(async ({ method, params = [] }: { method: string; params?: unknown[] }) => {
    if (method === 'eth_getBlockByNumber') return { number: params[0], hash, timestamp: toHex(100) }
    return []
  })
  const provider = { request: calls } as unknown as Provider
  expect(await alchemyLogs(provider, { ...filter, toBlock: '0x20' }, head)).toEqual([])
  expect(
    calls.mock.calls.filter(([call]) => call.method === 'eth_getLogs').map(([call]) => call.params),
  ).toEqual([
    [{ ...filter, fromBlock: '0x1', toBlock: '0xa' }],
    [{ ...filter, fromBlock: '0xb', toBlock: '0x14' }],
    [{ ...filter, fromBlock: '0x15', toBlock: '0x1e' }],
    [{ ...filter, fromBlock: '0x1f', toBlock: '0x20' }],
  ])
  calls.mockResolvedValueOnce({ number: head.tag, hash: padHex('0xcc'), timestamp: toHex(100) })
  await expect(alchemyLogs(provider, { ...filter, toBlock: '0x20' }, head)).rejects.toThrow(
    /区块哈希/,
  )
})

test('代理仅将密钥发往固定的 Alchemy 上游，响应及错误不包含密钥', async () => {
  const key = 'fake-local-key-for-test'
  const { Readable } = await import('node:stream')
  const { alchemyMiddleware } = await import('../../../alchemyProxy')
  const middleware = alchemyMiddleware(key, false)
  function request(method: string, params: unknown[]) {
    const req = Object.assign(Readable.from([JSON.stringify(envelope(method, params))]), {
      url: '/__tools/alchemy',
      method: 'POST',
      headers: {
        host: 'localhost:5173',
        origin: 'http://localhost:5173',
        'content-type': 'application/json',
      },
      socket: { remoteAddress: '127.0.0.1' },
    }) as unknown as IncomingMessage
    const res = { statusCode: 200, setHeader: vi.fn(), end: vi.fn() }
    return { req, res }
  }
  const upstream = vi.spyOn(globalThis, 'fetch')
  try {
    upstream.mockResolvedValueOnce(Response.json({ jsonrpc: '2.0', id: 1, result: '0x1' }))
    const ok = request('eth_chainId', [])
    await middleware(ok.req, ok.res as unknown as import('node:http').ServerResponse, () => {})
    expect(upstream.mock.calls[0]?.[0]).toBe('https://eth-mainnet.g.alchemy.com/v2/' + key)
    expect(ok.res.end).toHaveBeenCalledWith('{"jsonrpc":"2.0","id":1,"result":"0x1"}')
    upstream.mockResolvedValueOnce(
      Response.json({ jsonrpc: '2.0', id: 1, error: { message: key } }),
    )
    const bad = request('eth_chainId', [])
    await middleware(bad.req, bad.res as unknown as import('node:http').ServerResponse, () => {})
    expect(bad.res.statusCode).toBe(502)
    expect(String(bad.res.end.mock.calls[0]?.[0])).not.toContain(key)
    const write = request('eth_sendTransaction', [{}])
    await middleware(
      write.req,
      write.res as unknown as import('node:http').ServerResponse,
      () => {},
    )
    expect(write.res.statusCode).toBe(400)
    expect(upstream).toHaveBeenCalledTimes(2)
  } finally {
    upstream.mockRestore()
  }
})

test('托管接口只允许主网 ETHRegistry 授权过滤和指定区块头', async () => {
  const { approvalQuery } = await import('../../../api/ens-approvals')
  const { contracts } = await import('./contracts')
  const { toEventSelector } = await import('viem')
  const f = {
    address: contracts.v2,
    topics: [toEventSelector('ApprovalForAll(address,address,bool)'), padHex(contract)],
    fromBlock: toHex(26105621),
    toBlock: toHex(26105630),
  }
  const logs = (patch: object) => envelope('eth_getLogs', [{ ...f, ...patch }])
  expect(approvalQuery(logs({}))).toEqual(logs({}))
  for (const changed of [
    { address: contracts.registry },
    { topics: [hash] },
    { topics: [f.topics[0], null] },
    { fromBlock: '0x1' },
    { toBlock: toHex(26105631) },
  ])
    expect(approvalQuery(logs(changed))).toBeUndefined()
  expect(approvalQuery(envelope('eth_getBlockByNumber', [f.fromBlock, false]))).toBeDefined()
  expect(approvalQuery(envelope('eth_getBlockByNumber', ['latest', true]))).toBeUndefined()
  expect(approvalQuery(envelope('eth_sendTransaction', [{}]))).toBeUndefined()
})

test('托管接口拒绝跨站请求，隐藏上游错误和密钥，响应仅保留核验字段', async () => {
  const { default: handler } = await import('../../../api/ens-approvals')
  const key = 'test-hosted-api-key'
  vi.stubEnv('ENS_APPROVALS_ALCHEMY_KEY', key)
  const upstream = vi.spyOn(globalThis, 'fetch')
  const number = toHex(26669230)
  const run = async (origin: string) => {
    const req = {
      method: 'POST',
      headers: {
        origin,
        host: 'tools.example',
        'sec-fetch-site': 'same-origin',
        'content-type': 'application/json',
        'content-length': '95',
      },
      body: envelope('eth_getBlockByNumber', [number, false]),
    }
    const res = { writeHead: vi.fn(), end: vi.fn() }
    await handler(
      req as unknown as IncomingMessage,
      res as unknown as import('node:http').ServerResponse,
    )
    return [res.writeHead.mock.calls[0]?.[0], JSON.parse(res.end.mock.calls[0]?.[0])]
  }
  try {
    expect(await run('https://other.example')).toEqual([403, null])
    expect(upstream).not.toHaveBeenCalled()
    upstream.mockResolvedValueOnce(
      Response.json({ jsonrpc: '2.0', id: 1, error: { message: key } }),
    )
    expect(await run('https://tools.example')).toEqual([502, null])
    const result = { hash, number, timestamp: '0x10' }
    upstream.mockResolvedValueOnce(
      Response.json({ jsonrpc: '2.0', id: 1, result: { ...result, transactions: ['0x1'] } }),
    )
    expect(await run('https://tools.example')).toEqual([200, { jsonrpc: '2.0', id: 1, result }])
  } finally {
    upstream.mockRestore()
    vi.unstubAllEnvs()
  }
})

test('Subgraph 仅接受固定格式地址与区块哈希，不转发自定义查询', async () => {
  const { graphQuery } = await import('../../../api/ens-approvals')
  const input = { owner: contract, hash }
  expect(graphQuery(input)?.query).toContain('operatorApprovals')
  expect(graphQuery({ ...input, query: 'custom' })).toEqual(graphQuery(input))
  for (const bad of [
    { owner: hash },
    { owner: contract + '"' },
    { hash: contract },
    { hash: null },
  ])
    expect(graphQuery({ ...input, ...bad })).toBeUndefined()
})
