import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { readJson } from './src/chain/readJson.ts'

export const alchemyPath = '/__tools/alchemy'
const address = /^0x[\da-f]{40}$/i
const quantity = /^0x(?:0|[1-9a-f][\da-f]{0,63})$/i
const topic = /^0x[\da-f]{64}$/i
const isTag = (tag: unknown) => typeof tag === 'string' && (tag === 'latest' || quantity.test(tag))
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
function isAddress(value: unknown) {
  return typeof value === 'string' && address.test(value)
}

// The proxy has a fixed endpoint and allows only the read methods used by ENS.
export function validAlchemyRequest(raw: unknown, history: boolean) {
  if (!object(raw) || raw.jsonrpc !== '2.0' || raw.id !== 1 || !Array.isArray(raw.params))
    return false
  const p = raw.params
  if (raw.method === 'eth_chainId') return p.length === 0
  if (raw.method === 'eth_getBlockByNumber') return p.length === 2 && isTag(p[0]) && p[1] === false
  if (raw.method === 'eth_getCode') return p.length === 2 && isAddress(p[0]) && isTag(p[1])
  if (raw.method === 'eth_call') {
    const call = p[0]
    return (
      p.length === 2 &&
      object(call) &&
      Object.keys(call).every((k) => k === 'to' || k === 'data') &&
      isAddress(call.to) &&
      typeof call.data === 'string' &&
      /^0x(?:[\da-f]{2})*$/i.test(call.data) &&
      isTag(p[1])
    )
  }
  if (raw.method !== 'eth_getLogs' || p.length !== 1 || !object(p[0])) return false
  const filter = p[0]
  if (!Object.keys(filter).every((k) => ['address', 'topics', 'fromBlock', 'toBlock'].includes(k)))
    return false
  if (
    typeof filter.fromBlock !== 'string' ||
    !quantity.test(filter.fromBlock) ||
    typeof filter.toBlock !== 'string' ||
    !quantity.test(filter.toBlock)
  )
    return false
  const from = BigInt(filter.fromBlock),
    to = BigInt(filter.toBlock)
  return (
    from <= to &&
    (history || to - from < 10n) &&
    (isAddress(filter.address) ||
      (Array.isArray(filter.address) &&
        filter.address.length > 0 &&
        filter.address.length <= 4 &&
        filter.address.every(isAddress))) &&
    Array.isArray(filter.topics) &&
    filter.topics.length <= 4 &&
    filter.topics.every((t) => t === null || (typeof t === 'string' && topic.test(t)))
  )
}

export function localRequest(req: IncomingMessage) {
  const host = req.headers.host
  const loopbackHost = !!host && /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(host)
  const remote = req.socket.remoteAddress
  const loopbackPeer = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1'
  return (
    loopbackHost &&
    loopbackPeer &&
    (!req.headers.origin ||
      req.headers.origin === 'http://' + host ||
      req.headers.origin === 'https://' + host) &&
    (!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin')
  )
}
function reply(res: ServerResponse, status: number, data: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(data))
}

export function alchemyMiddleware(key: string, history: boolean) {
  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.url !== alchemyPath) {
      next()
      return
    }
    if (
      !localRequest(req) ||
      req.method !== 'POST' ||
      req.headers['content-type']?.split(';')[0] !== 'application/json'
    ) {
      reply(res, 403, { error: 'Local RPC only' })
      return
    }
    try {
      let size = 0
      const chunks: Buffer[] = []
      for await (const chunk of req) {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        size += bytes.length
        if (size > 32768) {
          reply(res, 413, { error: 'Request too large' })
          return
        }
        chunks.push(bytes)
      }
      const raw: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      if (!validAlchemyRequest(raw, history)) {
        reply(res, 400, { error: 'Unsupported RPC request' })
        return
      }
      const response = await fetch(
        'https://eth-mainnet.g.alchemy.com/v2/' + encodeURIComponent(key),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(req.headers.origin ? { Origin: req.headers.origin } : {}),
          },
          body: JSON.stringify(raw),
          redirect: 'error',
          signal: AbortSignal.timeout(history ? 30000 : 12000),
        },
      )
      if (!response.ok) {
        reply(res, response.status >= 400 && response.status <= 599 ? response.status : 502, {
          error: 'Alchemy request failed',
        })
        return
      }
      const data = await readJson(response, 2_000_000)
      if (
        !object(data) ||
        data.jsonrpc !== '2.0' ||
        data.id !== 1 ||
        'error' in data ||
        !('result' in data)
      ) {
        // Never forward an upstream error which may include the endpoint URL.
        reply(res, 502, { error: 'Alchemy RPC error' })
        return
      }
      reply(res, 200, { jsonrpc: '2.0', id: 1, result: data.result })
    } catch {
      reply(res, 502, { error: 'Alchemy request failed' })
    }
  }
}
export function alchemyProxy(key: string, history: boolean): Plugin {
  return {
    name: 'local-alchemy-rpc',
    configureServer(server) {
      server.middlewares.use(alchemyMiddleware(key, history))
    },
  }
}
