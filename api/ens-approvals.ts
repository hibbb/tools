import { historyQuery, etherscanHistory } from './_history.js'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { readJson } from '../src/chain/readJson.js'

// This endpoint is deliberately separate from the local development RPC proxy.
const registry = '0xf60aba43e1f7f3dab1186ff03b561401c9df85e2'
const event = '0x17307eab39ab6107e8899845ad3d59bd9653f200f220920489ca2b5937696c31'
function height(tag: unknown): tag is string {
  return (
    typeof tag === 'string' && /^0x[1-9a-f][a-f0-9]{0,9}$/.test(tag) && BigInt(tag) >= 26105621n
  )
}
const graphUrl =
  'https://gateway.thegraph.com/api/subgraphs/id/5XqPmWe6gjyrJtFn9cLy237i4cWw2j9HcUJEXsP5qGtH'
export function graphQuery(input: unknown) {
  if (!input || typeof input !== 'object') return
  const { owner, hash } = input as Record<string, unknown>
  if (
    typeof owner !== 'string' ||
    !/^0x[0-9a-f]{40}$/.test(owner) ||
    typeof hash !== 'string' ||
    !/^0x[0-9a-f]{64}$/.test(hash)
  )
    return
  // A full page is rejected by the caller, never treated as a complete list.
  return {
    query: `{
 _meta(block:{hash:"${hash}"}) {deployment block{number hash} hasIndexingErrors}
 operatorApprovals(first:1000,block:{hash:"${hash}"},where:{contract:"${registry}",owner:"${owner}"}) {
   contract owner{id} operator{id} approved updatedAtBlock
 }
 }`,
  }
}

export function approvalQuery(input: unknown) {
  if (!input || typeof input !== 'object') return
  const { method, params, id, jsonrpc } = input as Record<string, unknown>
  if (jsonrpc !== '2.0' || id !== 1 || !Array.isArray(params)) return
  if (
    method === 'eth_getBlockByNumber' &&
    params.length === 2 &&
    height(params[0]) &&
    params[1] === false
  )
    return { jsonrpc, id, method, params: [params[0], false] }
  if (method !== 'eth_getLogs' || params.length !== 1 || !params[0]) return
  const { address, topics, fromBlock, toBlock } = params[0]
  if (
    address !== registry ||
    !Array.isArray(topics) ||
    topics.length !== 2 ||
    topics[0] !== event ||
    typeof topics[1] !== 'string' ||
    !/^0x0{24}[0-9a-f]{40}$/.test(topics[1]) ||
    !height(fromBlock) ||
    !height(toBlock) ||
    BigInt(fromBlock) > BigInt(toBlock) ||
    BigInt(toBlock) - BigInt(fromBlock) >= 10n
  )
    return
  return { jsonrpc, id, method, params: [{ address, topics, fromBlock, toBlock }] }
}

// Per-instance ceiling. Also set project-wide limits in the hosting firewall.
let minute = 0,
  count = 0
export default function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  return serveApprovals(
    req,
    res,
    process.env.THE_GRAPH_API_KEY,
    process.env.ENS_APPROVALS_ALCHEMY_KEY,
  )
}
export async function serveApprovals(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse,
  graphKey?: string,
  rpcKey?: string,
  local = false,
  historyKey = process.env.ETHERSCAN_API_KEY,
) {
  const reply = (status: number, data: unknown = null) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(data))
  }
  const history = historyQuery(req.body)
  const graph = graphQuery(req.body)
  const key = history ? historyKey : graph ? graphKey : rpcKey
  if (!key) return reply(404)
  if (
    req.method !== 'POST' ||
    !req.headers.host ||
    req.headers.origin !== (local ? 'http://' : 'https://') + req.headers.host ||
    req.headers['sec-fetch-site'] !== 'same-origin' ||
    req.headers['content-type']?.split(';')[0] !== 'application/json'
  )
    return reply(403)
  const length = Number(req.headers['content-length'])
  if (!Number.isInteger(length) || length <= 0 || length > 1024) return reply(413)
  const query = approvalQuery(req.body)
  if (!query && !graph && !history) return reply(400)
  const now = Math.floor(Date.now() / 60000)
  if (now !== minute) {
    minute = now
    count = 0
  }
  if (++count > 120) return reply(429)
  try {
    if (history) return reply(200, await etherscanHistory(history, key))
    if (graph) {
      const origin = req.headers.origin
      const response = await fetch(graphUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + key,
          Origin: origin,
          Referer: origin + '/',
        },
        body: JSON.stringify(graph),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      })
      const result = (await readJson(response, 1_000_000)) as Record<string, unknown>
      if (result.errors || !result.data) return reply(502)
      return reply(200, result.data)
    }
    if (!query) return reply(400)
    const response = await fetch(
      'https://eth-mainnet.g.alchemy.com/v2/' + encodeURIComponent(key),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(query),
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
      },
    )
    const data = (await readJson(response, 2_000_000)) as Record<string, unknown>
    if (data.jsonrpc !== '2.0' || data.id !== 1 || 'error' in data || !data.result)
      return reply(502)
    if (query.method === 'eth_getBlockByNumber') {
      const { number, hash, timestamp } = data.result as Record<string, unknown>
      return reply(200, { jsonrpc: '2.0', id: 1, result: { number, hash, timestamp } })
    }
    if (!Array.isArray(data.result)) return reply(502)
    reply(200, { jsonrpc: '2.0', id: 1, result: data.result })
  } catch {
    reply(502)
  }
}
