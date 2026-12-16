import { namehash } from 'viem/ens'
import { QueryError } from '../../chain/read'
import { ensName, target } from './resolve'
import {
  addChain,
  chains,
  emptyRecords,
  recordAddress,
  recordText,
  textKeys,
  type Profile,
} from './records'

function object(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new QueryError('Resolvio 返回的记录格式异常。')
  return raw as Record<string, unknown>
}
function list(raw: unknown) {
  if (!Array.isArray(raw) || raw.length > 128) throw new QueryError('Resolvio 返回的记录列表无效。')
  return raw.map(object)
}
export function readProfile(raw: unknown, input: string): Profile {
  const expected = target(input)
  const data = object(raw)
  if (expected.address) {
    if (data.hasReverseRecord !== true) throw new QueryError('该地址没有可用的主名称。')
    if (recordAddress(data.address) !== expected.address)
      throw new QueryError('反查返回的地址不一致。')
  }
  const profile = expected.address ? object(data.profile) : data
  const name = ensName(recordText(profile.name))
  if (name !== (expected.name ?? ensName(recordText(data.name))))
    throw new QueryError('Resolvio 返回的名称与查询不一致。')
  const result: Profile = {
    ...emptyRecords(),
    name,
    hash: namehash(name),
    reverse: !!expected.address,
  }
  const seen = new Set<number>()
  for (const row of list(profile.addresses)) {
    if (
      typeof row.coin !== 'number' ||
      !Number.isSafeInteger(row.coin) ||
      seen.has(row.coin) ||
      typeof row.exists !== 'boolean'
    )
      throw new QueryError('地址记录重复或无效。')
    seen.add(row.coin)
    if (!row.exists) continue
    if (row.coin === 60) {
      if (row.chain !== 'eth') throw new QueryError('ETH 地址记录的网络不一致。')
      result.address = recordAddress(row.value)
    } else {
      try {
        const network = chains.get(row.coin)
        if (!network) continue
        if (network.id !== row.chain) throw new QueryError('附加地址的网络不一致。')
        addChain(result, row.coin, recordText(row.value))
      } catch {
        result.failed++
      }
    }
  }
  if (expected.address && expected.address !== result.address)
    throw new QueryError('资料中的 ETH 地址与反查地址不一致，无法确认主名称。')
  const keys = new Set<string>()
  for (const row of list(profile.texts)) {
    if (row.exists !== true || typeof row.key !== 'string' || !textKeys.includes(row.key)) continue
    if (keys.has(row.key)) throw new QueryError('Resolvio 返回了重复的文本记录。')
    keys.add(row.key)
    try {
      result.texts.push({ label: row.key, value: recordText(row.value) })
    } catch {
      result.failed++
    }
  }
  if (profile.contenthash) {
    const content = object(profile.contenthash)
    if (content.exists === true) result.content = recordText(content.value)
  }
  if (profile.resolver) result.resolver = recordAddress(profile.resolver)
  if (!result.address && !result.addresses.length && !result.texts.length && !result.content)
    throw new QueryError('Resolvio 未返回可用记录。')
  return result
}

export async function resolvio(input: string, signal: AbortSignal): Promise<Profile> {
  const { name, address } = target(input)
  signal.throwIfAborted()
  const worker = new Worker(new URL('./resolvio.worker.ts', import.meta.url), { type: 'module' })
  let timer: ReturnType<typeof setTimeout> | undefined
  let onAbort: () => void
  try {
    const raw = await new Promise<unknown>((resolve, reject) => {
      timer = setTimeout(() => reject(new QueryError('Resolvio 请求超时，请重试。')), 15000)
      onAbort = () => reject(signal.reason)
      signal.addEventListener('abort', onAbort, { once: true })
      const fail = () => reject(new QueryError('无法访问 Resolvio，请检查网络或稍后再试。'))
      worker.onerror = fail
      worker.onmessageerror = fail
      worker.onmessage = ({ data }) => {
        if (data.status === 429) reject(new QueryError('Resolvio 请求过于频繁，请稍后再试。'))
        else if (data.status === 404) reject(new QueryError('Resolvio 未找到记录。'))
        else if (data.profile) resolve(data.profile)
        else fail()
      }
      worker.postMessage({ name, address })
    })
    return readProfile(raw, input)
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', onAbort!)
    worker.terminate()
  }
}
