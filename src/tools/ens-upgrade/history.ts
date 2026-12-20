import {
  concatHex,
  keccak256,
  getAddress,
  toEventSelector,
  toHex,
  type Address,
  type Hex,
} from 'viem'
import { validTransactionHash } from '../../chain/transactionSession'
import { quantity } from '../../chain/read'
import { contracts as c, check, type Name } from './contracts'

const child = toEventSelector('NewOwner(bytes32,bytes32,address)')
const unavailable = '历史事件不完整。请稍后重试、更换钱包节点，或通过 ENS App 升级。'
export type Log = {
  address: Address
  topics: Hex[]
  data: Hex
  blockNumber: Hex
  transactionHash: Hex
  logIndex: Hex
  removed?: boolean
}
export type GetLogs = (filter: {
  address: Address | Address[]
  topics: (Hex | null)[]
  fromBlock: Hex
  toBlock: Hex
}) => Promise<unknown>
export function logsOf(raw: unknown, end: bigint): Log[] {
  check(Array.isArray(raw) && raw.length < 1000, unavailable)
  let last = -1n
  for (const l of raw) {
    check(
      l &&
        typeof l.address === 'string' &&
        /^0x[\da-f]{40}$/i.test(l.address) &&
        l.removed === false &&
        validTransactionHash(l.transactionHash) &&
        Array.isArray(l.topics) &&
        l.topics.every((t: unknown) => typeof t === 'string' && /^0x[\da-f]{64}$/i.test(t)) &&
        typeof l.data === 'string' &&
        /^0x(?:[\da-f]{2}){0,16384}$/i.test(l.data),
      unavailable,
    )
    const height = quantity(l.blockNumber),
      index = quantity(l.logIndex)
    const pos = (height << 64n) + index
    check(height > 0n && height <= end && index < 2n ** 64n && pos > last, unavailable)
    last = pos
  }
  return raw
}

// Check each segment separately so an invalid or out-of-range result cannot
// masquerade as complete history when merged with another source.
export function filteredLogs(raw: unknown, filter: Parameters<GetLogs>[0]) {
  const logs = logsOf(raw, BigInt(filter.toBlock))
  const addresses = Array.isArray(filter.address) ? filter.address : [filter.address]
  for (const log of logs) {
    check(
      BigInt(log.blockNumber) >= BigInt(filter.fromBlock) &&
        addresses.some((address) => getAddress(address) === getAddress(log.address)) &&
        filter.topics.every((topic, i) => topic === null || topic === log.topics[i]),
      unavailable,
    )
  }
  return logs
}

// Deployment heights verified against mainnet creation transactions. Restrict
// every security scan to the contract and relevant event.
export const deploymentBlocks = {
  legacy: 3327417n,
  registry: 9380380n,
  v2: 26105621n,
  public1: 9412610n,
  public2: 16925619n,
  public3: 22764828n,
} as const

export async function childNodes(getLogs: GetLogs, name: Name, end: bigint, from?: bigint) {
  const nodes = new Set<Hex>()
  for (const key of ['registry', 'legacy'] as const) {
    const filter = {
      address: c[key],
      topics: [child, name.node],
      fromBlock: toHex(from ?? deploymentBlocks[key]),
      toBlock: toHex(end),
    }
    for (const log of filteredLogs(await getLogs(filter), filter)) {
      check(log.topics.length === 3, '子名称事件格式异常。')
      nodes.add(keccak256(concatHex([name.node, log.topics[2]!])))
    }
  }
  return [...nodes]
}

type ApprovalState = Map<Address, { approved: boolean; updated: bigint }>
export function graphState(
  raw: unknown,
  owner: Address,
  anchor: { hash: string; number: bigint },
): ApprovalState {
  const data = raw as {
    _meta?: {
      hasIndexingErrors?: boolean
      deployment?: string
      block?: { number: number; hash: string }
    }
    operatorApprovals?: unknown[]
  }
  const meta = data?._meta,
    rows = data?.operatorApprovals
  check(
    meta?.deployment === 'QmaQ5MLCKaKpLaJhjkjYf2XaepbhQTKqfCt5YsF6N5hnwo' &&
      meta.hasIndexingErrors === false &&
      meta.block?.hash === anchor.hash &&
      meta.block.number === Number(anchor.number) &&
      Array.isArray(rows) &&
      rows.length < 1000,
    'ENS Subgraph 版本、区块或授权列表不完整，请重新检查。',
  )
  const states: ApprovalState = new Map()
  for (const item of rows) {
    const row = item as {
      contract: string
      owner: { id: string }
      operator: { id: string }
      approved: boolean
      updatedAtBlock: string
    }
    check(
      row?.contract === c.v2 &&
        row.owner?.id === owner.toLowerCase() &&
        typeof row.operator?.id === 'string' &&
        /^0x[0-9a-f]{40}$/.test(row.operator.id) &&
        typeof row.approved === 'boolean' &&
        typeof row.updatedAtBlock === 'string' &&
        /^[1-9]\d{0,15}$/.test(row.updatedAtBlock),
      'ENS Subgraph 授权内容异常。',
    )
    const operator = getAddress(row.operator.id),
      updated = BigInt(row.updatedAtBlock)
    check(
      updated >= deploymentBlocks.v2 && updated <= anchor.number && !states.has(operator),
      'ENS Subgraph 授权区块或操作员重复异常。',
    )
    states.set(operator, { approved: row.approved, updated })
  }
  return states
}

export async function tokenOperators(
  getLogs: GetLogs,
  owner: Address,
  end: bigint,
  states: ApprovalState,
) {
  const topics = [
    toEventSelector('ApprovalForAll(address,address,bool)'),
    toHex(BigInt(owner), { size: 32 }),
  ]
  const filter = {
    address: c.v2,
    topics,
    fromBlock: toHex(end - 9n),
    toBlock: toHex(end),
  }
  const events = filteredLogs(await getLogs(filter), filter)
  for (const log of events) {
    check(
      log.topics.length === 3 &&
        /^0x0{24}[0-9a-f]{40}$/i.test(log.topics[2]!) &&
        /^0x0{63}[01]$/.test(log.data),
      '全局授权事件格式异常。',
    )
    const operator = getAddress('0x' + log.topics[2]!.slice(-40))
    states.set(operator, { approved: BigInt(log.data) === 1n, updated: BigInt(log.blockNumber) })
  }
  // The same grant must retain its identity as it moves from RPC into the index.
  const candidates = [...states.keys()].sort()
  const operators: Address[] = [],
    grants: Hex[] = []
  const ids = candidates.map((op) => {
    const { approved, updated } = states.get(op)!
    const id = keccak256(
      concatHex([c.v2, owner, op, toHex(updated, { size: 32 }), approved ? '0x01' : '0x00']),
    )
    if (approved) {
      operators.push(op)
      grants.push(id)
    }
    return id
  })
  return { candidates, operators, grants, digest: keccak256(concatHex(ids)) }
}
