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

export async function tokenOperators(
  getLogs: GetLogs,
  owner: Address,
  end: bigint,
  from?: bigint,
  candidates?: Set<Address>,
) {
  const topics = [
    toEventSelector('ApprovalForAll(address,address,bool)'),
    toHex(BigInt(owner), { size: 32 }),
  ]
  const filter = {
    address: c.v2,
    topics,
    fromBlock: toHex(from ?? deploymentBlocks.v2),
    toBlock: toHex(end),
  }
  const active = new Set<Address>()
  for (const log of filteredLogs(await getLogs(filter), filter)) {
    check(
      log.topics.length === 3 &&
        /^0x0{24}[0-9a-f]{40}$/i.test(log.topics[2]!) &&
        /^0x0{63}[01]$/.test(log.data),
      '全局授权事件格式异常。',
    )
    const operator = getAddress('0x' + log.topics[2]!.slice(-40))
    candidates?.add(operator)
    if (BigInt(log.data)) active.add(operator)
    else active.delete(operator)
  }
  return [...active].sort()
}
