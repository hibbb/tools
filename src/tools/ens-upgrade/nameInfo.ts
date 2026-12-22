import { zeroAddress, type Address } from 'viem'
import type { Provider } from '../../wallet'
import {
  HistoryConflict,
  check,
  contracts as c,
  identity,
  type Name,
  type RecordEntry,
  type RecordSelector,
} from './contracts'
import { snapshot, type Snapshot, same } from './node'
import {
  defaultCoin,
  commonSelectors,
  discoverSelectors,
  readEntries,
  supportedResolver,
} from './records'
import { preferredLogs } from './indexed'

export async function state(s: Snapshot, name: Name) {
  const { call, client } = s
  const v2 = call(c.v2)
  const [slot, resolver, subregistry] = await Promise.all([
    client.readContract({ ...v2, functionName: 'getState', args: [name.id] }),
    client.readContract({ ...v2, functionName: 'getResolver', args: [name.label] }),
    client.readContract({ ...v2, functionName: 'getSubregistry', args: [name.label] }),
  ])
  return { ...slot, resolver, subregistry }
}

export type NameInfo = {
  name: Name
  status: 'v1' | 'v2' | 'unregistered'
  owner: Address
  manager: Address
  resolver: Address
  wrapped: boolean
  fuses: number
  expiry: bigint
  reservedExpiry: bigint
  block: bigint
  records: RecordEntry[]
  selectors: RecordSelector[]
  addressFailure: boolean
  failed: string[]
  unsupported: string[]
  complete: boolean
}

export async function readName(s: Snapshot, name: Name) {
  await s.verify('v2', 'registry', 'registrar')
  const slot = await state(s, name)
  check(slot.status === 0 || slot.status === 1 || slot.status === 2, 'V2 名称状态异常。')
  const common = {
    name,
    slot,
    block: s.block.number,
    records: [] as RecordEntry[],
    selectors: [] as RecordSelector[],
    addressFailure: false,
    failed: [] as string[],
    unsupported: [] as string[],
    complete: false,
  }
  if (slot.status !== 1)
    return {
      ...common,
      status: slot.status === 2 ? ('v2' as const) : ('unregistered' as const),
      wrapperExpiry: undefined,
      owner: slot.latestOwner,
      manager: slot.latestOwner,
      resolver: slot.resolver,
      wrapped: false,
      fuses: 0,
      expiry: slot.expiry,
      reservedExpiry: slot.expiry,
    }
  const { call, client } = s
  const [registrant, manager, resolver, expiry] = await Promise.all([
    client.readContract({ ...call(c.registrar), functionName: 'ownerOf', args: [name.id] }),
    client.readContract({ ...call(c.registry), functionName: 'owner', args: [name.node] }),
    client.readContract({ ...call(c.registry), functionName: 'resolver', args: [name.node] }),
    client.readContract({ ...call(c.registrar), functionName: 'nameExpires', args: [name.id] }),
  ])
  const wrapped = same(registrant, c.wrapper)
  let owner = registrant,
    fuses = 0,
    wrapperExpiry: bigint | undefined
  if (wrapped) {
    await s.verify('wrapper')
    const data = await client.readContract({
      ...call(c.wrapper),
      functionName: 'getData',
      args: [BigInt(name.node)],
    })
    owner = data[0]
    fuses = data[1]
    wrapperExpiry = data[2]
  }
  return {
    ...common,
    status: 'v1' as const,
    wrapperExpiry,
    owner,
    manager,
    resolver,
    wrapped,
    fuses,
    expiry,
    reservedExpiry: slot.expiry,
  }
}

export async function inspectName(
  p: Provider,
  input: string,
  discover = false,
  extra: RecordSelector[] = [],
  signal?: AbortSignal,
): Promise<NameInfo> {
  const s = await snapshot(p, signal)
  const info = await readName(s, identity(input))
  if (info.status === 'v1') {
    if (info.resolver === zeroAddress) info.complete = false
    else {
      const key = supportedResolver(info.resolver)
      if (!key) info.unsupported = ['自定义解析器，无法完整读取。']
      else {
        await s.verify(key)
        let selectors = [...commonSelectors(), ...extra]
        if (discover) {
          try {
            const history = await discoverSelectors(s, info.name, info.resolver, preferredLogs(s))
            selectors = [...selectors, ...history.selectors]
            info.unsupported = history.unsupported
            info.complete = !history.unsupported.length
          } catch (e) {
            signal?.throwIfAborted()
            if (e instanceof HistoryConflict) throw e
            info.failed.push('记录历史：' + (e instanceof Error ? e.message : '查询失败'))
          }
        }
        try {
          info.selectors = selectors
          const result = await readEntries(s, info.name, info.resolver, selectors)
          info.records = result.records
          if (
            key !== 'public3' &&
            info.records.some((record) => record.kind === 'address' && record.coin === defaultCoin)
          ) {
            info.unsupported.push(
              '旧版解析器的默认 EVM coin type 在 V2 将提供不同的回退语义，需明确确认或移除。',
            )
            info.complete = false
          }
          info.addressFailure = result.failed.some((key) => key.startsWith('address:'))
          info.failed.push(...result.failed)
          info.complete = info.complete && !info.failed.length
        } catch (e) {
          signal?.throwIfAborted()
          info.complete = false
          info.addressFailure = true
          info.failed.push('清单读取失败：' + (e instanceof Error ? e.message : '记录读取失败。'))
        }
      }
    }
  }
  await s.finish()
  return info
}
export function checkInfo(info: NameInfo, current: NameInfo) {
  check(
    current.block >= info.block &&
      info.name.name === current.name.name &&
      current.status === 'v1' &&
      info.owner === current.owner &&
      info.manager === current.manager &&
      info.wrapped === current.wrapped &&
      info.fuses === current.fuses &&
      info.resolver === current.resolver &&
      info.expiry === current.expiry &&
      info.reservedExpiry === current.reservedExpiry,
    '名称状态已变化，请重新检查名称。',
  )
}
