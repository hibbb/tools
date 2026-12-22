import {
  decodeAbiParameters,
  decodeFunctionResult,
  hexToBytes,
  encodeFunctionData,
  getAddress,
  keccak256,
  stringToHex,
  parseAbiParameters,
  toEventSelector,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
} from 'viem'
import { mainnetBitcoin } from '../../chain/bitcoin'
import { chains, textKeys } from '../ens/records'
import {
  abi,
  canonicalRecords,
  evmCoin,
  check,
  contracts as c,
  recordKey,
  type Name,
  type RecordEntry,
  type RecordSelector,
} from './contracts'
import { deploymentBlocks, filteredLogs, type GetLogs } from './history'
import type { Snapshot } from './node'

export const defaultCoin = 0x80000000n
export function supportedResolver(resolver: Address) {
  return (['public1', 'public2', 'public3'] as const).find((k) => c[k] === resolver.toLowerCase())
}
export function commonSelectors(): RecordSelector[] {
  return [
    ...[...chains.keys(), Number(defaultCoin)].map((coin) => ({
      kind: 'address' as const,
      coin: BigInt(coin),
    })),
    ...textKeys.map((key) => ({ kind: 'text' as const, key })),
    { kind: 'contenthash' },
  ]
}
function query(name: Name, r: RecordSelector) {
  if (r.kind === 'address')
    return encodeFunctionData({ abi, functionName: 'addr', args: [name.node, r.coin] })
  if (r.kind === 'text')
    return encodeFunctionData({ abi, functionName: 'text', args: [name.node, r.key] })
  return encodeFunctionData({ abi, functionName: 'contenthash', args: [name.node] })
}
function decode(r: RecordSelector, data: Hex): string {
  if (r.kind === 'address') {
    // Decode the bytes return of the multicoin overload.
    return decodeAbiParameters([{ type: 'bytes' }], data)[0]
  }
  if (r.kind === 'text') {
    const [bytes] = decodeAbiParameters([{ type: 'bytes' }], data)
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(hexToBytes(bytes))
  }
  return decodeFunctionResult({ abi, functionName: 'contenthash', data })
}
async function rawCall(s: Snapshot, to: Address, data: Hex): Promise<Hex> {
  const raw = await s.rpc('eth_call', [{ to, data }, s.block.tag])
  check(
    typeof raw === 'string' && /^0x(?:[0-9a-f]{2})+$/i.test(raw) && raw.length <= 131072,
    '解析记录返回格式异常。',
  )
  return raw as Hex
}
async function batch<T, R>(
  items: T[],
  read: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const result: PromiseSettledResult<R>[] = []
  for (let i = 0; i < items.length; i += 5)
    result.push(...(await Promise.allSettled(items.slice(i, i + 5).map(read))))
  return result
}
class UnsafeBitcoin extends Error {}
export async function readEntry(
  s: Snapshot,
  name: Name,
  resolver: Address,
  r: RecordSelector,
): Promise<RecordEntry | undefined> {
  const key = supportedResolver(resolver)
  check(key, '当前解析器无法安全自动复制。')
  if (r.kind === 'address' && key === 'public3') {
    // Read explicit storage presence rather than copying the default fallback
    // into every EVM chain. The default has its own coin type.
    const has = await s.client.readContract({
      ...s.call(resolver),
      functionName: 'hasAddr',
      args: [name.node, r.coin],
    })
    if (!has) return
  }
  const value = decode(r, await rawCall(s, resolver, query(name, r)))
  if (value === '' || (r.kind !== 'text' && value === '0x')) return
  if (r.kind === 'address' && r.coin === 0n && !mainnetBitcoin(value))
    throw new UnsafeBitcoin(value)
  return canonicalRecords([{ ...r, value } as RecordEntry])[0]
}
export async function readEntries(
  s: Snapshot,
  name: Name,
  resolver: Address,
  selectors: RecordSelector[],
) {
  const unique = [...new Map(selectors.map((r) => [recordKey(r), r])).values()]
  check(unique.length <= 128, '解析记录键过多，请使用 ENS App。')
  const rows = await batch(unique, (r) => readEntry(s, name, resolver, r))
  const records: RecordEntry[] = [],
    failed: string[] = []
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!
    if (r.status === 'fulfilled') {
      if (r.value) records.push(r.value)
    } else
      failed.push(
        recordKey(unique[i]!) +
          (r.reason instanceof UnsafeBitcoin ? ' · Bitcoin · ' + r.reason.message : ''),
      )
  }
  return { records: canonicalRecords(records), failed }
}
const topic = (signature: string) => toEventSelector(signature)
const addr = topic('AddrChanged(bytes32,address)')
const multi = topic('AddressChanged(bytes32,uint256,bytes)')
const textOld = topic('TextChanged(bytes32,string,string)')
const textNew = topic('TextChanged(bytes32,string,string,string)')
const content = topic('ContenthashChanged(bytes32,bytes)')
const version = topic('VersionChanged(bytes32,uint64)')
const auth = topic('AuthorisationChanged(bytes32,address,address,bool)')
const unsupportedTypes = new Map([
  [topic('ABIChanged(bytes32,uint256)'), 'ABI'],
  [topic('NameChanged(bytes32,string)'), 'Name'],
  [topic('InterfaceChanged(bytes32,bytes4,address)'), 'Interface'],
  [topic('PubkeyChanged(bytes32,bytes32,bytes32)'), 'Pubkey'],
  [topic('DNSRecordChanged(bytes32,bytes,uint16,bytes)'), 'DNSRecord'],
  [topic('DNSRecordDeleted(bytes32,bytes,uint16)'), 'DNSRecord'],
  [topic('DNSZonehashChanged(bytes32,bytes,bytes)'), 'DNSZonehash'],
])
// Historical events enumerate keys; current storage determines the actual value.
export async function discoverSelectors(
  s: Snapshot,
  name: Name,
  resolver: Address,
  getLogs: GetLogs,
) {
  const key = supportedResolver(resolver)
  check(key, '当前解析器不支持完整记录发现。')
  const filter = {
    address: resolver,
    topics: [null, name.node],
    fromBlock: toHex(deploymentBlocks[key]!),
    toBlock: s.block.tag,
  }
  const logs = filteredLogs(await getLogs(filter), filter)
  const selectors: RecordSelector[] = []
  const unsupported = new Set<string>()
  let recordVersion = 0n
  for (const l of logs) {
    const event = l.topics[0]
    if (event === version) {
      recordVersion = decodeAbiParameters([{ type: 'uint64' }], l.data)[0]
      selectors.length = 0
      unsupported.clear()
      continue
    }
    if (event === auth) continue
    if (event === addr) selectors.push({ kind: 'address', coin: 60n })
    else if (event === multi) {
      const [coin] = decodeAbiParameters(parseAbiParameters('uint256,bytes'), l.data)
      selectors.push({ kind: 'address', coin })
    } else if (event === textOld || event === textNew) {
      const [key] =
        event === textOld
          ? decodeAbiParameters(parseAbiParameters('string'), l.data)
          : decodeAbiParameters(parseAbiParameters('string,string'), l.data)
      check(
        l.topics.length === 3 && l.topics[2] === keccak256(stringToHex(key)),
        '文本键与历史事件不一致。',
      )
      selectors.push({ kind: 'text', key })
    } else if (event === content) selectors.push({ kind: 'contenthash' })
    else unsupported.add(event ? (unsupportedTypes.get(event) ?? event) : '未知事件')
  }
  if (key !== 'public1') {
    const actual = await s.client.readContract({
      ...s.call(resolver),
      functionName: 'recordVersions',
      args: [name.node],
    })
    check(actual === recordVersion, '解析记录版本与历史事件不一致。')
  }
  return { selectors, unsupported: [...unsupported] }
}
export function addressCoins(rows: RecordSelector[]) {
  return [...new Set(rows.flatMap((r) => (r.kind === 'address' ? [r.coin] : [])))]
}
export function effectiveAddress(records: RecordEntry[], coin: bigint, fallback = true) {
  const find = (key: bigint) =>
    records.find((r) => r.kind === 'address' && r.coin === key)?.value as Hex | undefined
  const direct = find(coin)
  const inherited =
    !direct && fallback && coin !== defaultCoin && evmCoin(coin) ? find(defaultCoin) : undefined
  return { value: direct ?? inherited, inherited: !!inherited }
}
export function ethDestination(records: RecordEntry[]): Address {
  return getAddress(effectiveAddress(records, 60n).value ?? zeroAddress)
}
export function sameRecords(a: RecordEntry[], b: RecordEntry[]) {
  const aa = canonicalRecords(a),
    bb = canonicalRecords(b)
  return (
    aa.length === bb.length &&
    aa.every((r, i) => recordKey(r) === recordKey(bb[i]!) && r.value === bb[i]!.value)
  )
}
export async function verifyRecords(
  s: Snapshot,
  name: Name,
  resolver: Address,
  records: RecordEntry[],
  coins: bigint[],
  global = false,
) {
  async function resolve(data: Hex) {
    const answer = global
      ? await s.client.readContract({
          ...s.call(c.universal),
          functionName: 'resolveWithGateways',
          args: [name.dns, data, []],
        })
      : ([
          await s.client.readContract({
            ...s.call(resolver),
            functionName: 'resolve',
            args: [name.dns, data],
          }),
          resolver,
        ] as const)
    check(getAddress(answer[1]) === getAddress(resolver), '实际解析器地址不一致。')
    return answer[0]
  }
  const selectors: RecordSelector[] = [
    ...records.filter((r) => r.kind !== 'address'),
    ...coins.map((coin) => ({ kind: 'address' as const, coin })),
  ]
  const rows = await batch(selectors, async (r) => {
    const value = decode(r, await resolve(query(name, r)))
    if (r.kind === 'address') {
      const expected = effectiveAddress(records, r.coin)
      check(value === (expected.value ?? '0x'), '实际地址与清单不一致。' + recordKey(r))
      if (!global) {
        const data = encodeFunctionData({ abi, functionName: 'hasAddr', args: [name.node, r.coin] })
        const present = decodeFunctionResult({
          abi,
          functionName: 'hasAddr',
          data: await resolve(data),
        })
        check(
          present === (!!expected.value && !expected.inherited),
          '显式地址与回退状态不一致。' + recordKey(r),
        )
      }
    } else {
      check(
        value === records.find((row) => recordKey(row) === recordKey(r))?.value,
        '新解析器记录与确认清单不一致。' + recordKey(r),
      )
    }
  })
  const failed = rows.find((r) => r.status === 'rejected')
  if (failed?.status === 'rejected') throw failed.reason
}
