import { historyBlocks, historyContracts } from '../src/chain/ensHistory.js'
import { readJson } from '../src/chain/readJson.js'

const child = '0xce0457fe73731f824cc272376169235128c118b49d344817417c6d108d155e82'
function height(tag: unknown): tag is string {
  return typeof tag === 'string' && /^0x[1-9a-f][0-9a-f]{0,9}$/.test(tag)
}

export function historyQuery(input: unknown) {
  if (!input || typeof input !== 'object') return
  const { history, expectedHash } = input as Record<string, unknown>
  if (
    !history ||
    typeof history !== 'object' ||
    typeof expectedHash !== 'string' ||
    !/^0x[0-9a-f]{64}$/.test(expectedHash)
  )
    return
  const { address, topics, fromBlock, toBlock } = history as Record<string, unknown>
  const key = (Object.keys(historyContracts) as (keyof typeof historyContracts)[]).find(
    (k) => typeof address === 'string' && historyContracts[k] === address.toLowerCase(),
  )
  if (
    !key ||
    !height(fromBlock) ||
    !height(toBlock) ||
    BigInt(fromBlock) < historyBlocks[key] ||
    BigInt(fromBlock) > BigInt(toBlock) ||
    !Array.isArray(topics) ||
    topics.length !== 2 ||
    typeof topics[1] !== 'string' ||
    !/^0x[0-9a-f]{64}$/.test(topics[1])
  )
    return
  const registry = key === 'registry' || key === 'legacy'
  if (topics[0] !== (registry ? child : null)) return
  const params = new URLSearchParams({
    module: 'logs',
    action: 'getLogs',
    address: historyContracts[key],
    fromBlock: BigInt(fromBlock).toString(),
    toBlock: BigInt(toBlock).toString(),
    topic1: topics[1],
    page: '1',
    offset: '1000',
  })
  if (registry) {
    params.set('topic0', child)
    params.set('topic0_1_opr', 'and')
  }
  return { tag: toBlock, params, expectedHash }
}

export async function etherscanHistory(
  query: NonNullable<ReturnType<typeof historyQuery>>,
  key: string,
) {
  const signal = AbortSignal.timeout(19000)
  async function read(params: URLSearchParams) {
    params.set('chainid', '1')
    params.set('apikey', key)
    const response = await fetch('https://api.etherscan.io/v2/api?' + params, {
      signal,
      redirect: 'error',
      cache: 'no-store',
    })
    const data = (await readJson(response, 2_000_000)) as Record<string, unknown>
    if ('error' in data || JSON.stringify(data).includes(key)) throw Error()
    return data
  }
  const block = await read(
    new URLSearchParams({
      module: 'proxy',
      action: 'eth_getBlockByNumber',
      tag: query.tag,
      boolean: 'false',
    }),
  )
  if (!block.result) throw Error()
  const { number, hash } = block.result as Record<string, unknown>
  if (!height(number) || typeof hash !== 'string' || !/^0x[0-9a-f]{64}$/.test(hash)) throw Error()
  if (hash !== query.expectedHash || number !== query.tag) return { number, hash }
  await new Promise((resolve) => setTimeout(resolve, 500))
  const { status, message, result } = await read(query.params)
  if (
    !Array.isArray(result) ||
    (result.length
      ? status !== '1' || message !== 'OK'
      : status !== '0' || message !== 'No records found')
  )
    throw Error()
  // Never forward provider errors, request URLs or unrelated response fields.
  const logs = result.map(
    ({ address, topics, blockNumber, logIndex, data, transactionHash, removed }) => ({
      address,
      topics,
      blockNumber,
      logIndex,
      data,
      transactionHash,
      removed,
    }),
  )
  return { number, hash, logs }
}
