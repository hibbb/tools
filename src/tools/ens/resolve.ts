import { createClient, custom } from 'viem'
import { getEnsAddress, getEnsName, normalize, namehash } from 'viem/ens'
import { account } from '../../chain/inputs'
import { QueryError, type Query } from '../../chain/read'
import { universalResolverAddress, walletRecords } from './walletRecords'
import type { Profile } from './records'

export function ensName(input: string) {
  try {
    const text = input.trim()
    if (text.length > 1024) throw Error()
    const name = normalize(text)
    if (
      !name.includes('.') ||
      name.split('.').some((label) => !label || new TextEncoder().encode(label).length > 255)
    )
      throw Error()
    return name
  } catch {
    throw Error('请填写有效的 ENS 名称，例如 vitalik.eth。')
  }
}
export function target(input: string) {
  if (/^(?:0x)?[a-f0-9]{40}$/i.test(input.trim()) || !input.includes('.'))
    return { address: account(input) }
  const name = ensName(input)
  return { name, hash: namehash(name) }
}
export function resolve(input: string): Query<Profile> {
  return async (read, block) => {
    const { name, address } = target(input)
    const client = createClient({
      ccipRead: false,
      transport: custom(
        {
          request: ({ method, params }: { method: string; params: unknown[] }) =>
            read(method, params),
        },
        { retryCount: 0 },
      ),
    })
    const options = { universalResolverAddress, blockNumber: block.number, strict: true }
    try {
      const candidate = address ? await getEnsName(client, { ...options, address }) : name
      if (!candidate) throw new QueryError('未取得可验证的主名称。')
      const normalized = ensName(candidate)
      const resolved = await getEnsAddress(client, { ...options, name: normalized })
      if (address && resolved?.toLowerCase() !== address.toLowerCase())
        throw new QueryError('正向解析与输入地址不一致，无法确认主名称。')
      const hash = namehash(normalized)
      const details = await walletRecords(read, block.tag, normalized, hash)
      if (!resolved && !details.texts.length && !details.addresses.length && !details.content)
        throw new QueryError('未取得可用的链上记录。')
      return {
        ...details,
        name: normalized,
        address: resolved ?? undefined,
        hash,
        reverse: !!address,
      }
    } catch (e) {
      if (e instanceof QueryError) throw e
      throw new QueryError('未能完成链上解析。请检查记录和节点，依赖链下网关的名称暂不支持。')
    }
  }
}
