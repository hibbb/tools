import { hex } from '@scure/base'
import { Address, OutScript } from '@scure/btc-signer/payment.js'
import { NETWORK, TEST_NETWORK } from '@scure/btc-signer/utils.js'

export const networks = ['Mainnet', 'Testnet / Signet'] as const
export type Network = (typeof networks)[number]
const codecs = { Mainnet: Address(NETWORK), 'Testnet / Signet': Address(TEST_NETWORK) }
const types = { pkh: 'P2PKH', sh: 'P2SH', wpkh: 'P2WPKH', wsh: 'P2WSH', tr: 'P2TR' } as const

export function decodeAddress(raw: string) {
  const input = raw.trim()
  if (input.length > 90 || !/^[a-zA-Z0-9]+$/.test(input)) throw Error()
  const network = /^(bc1|[13])/i.test(input) ? networks[0] : networks[1]
  const codec = codecs[network]
  const descriptor = codec.decode(input)
  if (!['pkh', 'sh', 'wpkh', 'wsh', 'tr'].includes(descriptor.type)) throw Error()
  const type = types[descriptor.type as keyof typeof types]
  const version = type === 'P2TR' ? 1 : type === 'P2WPKH' || type === 'P2WSH' ? 0 : undefined
  const bytes = OutScript.encode(descriptor)
  const address = codec.encode(OutScript.decode(bytes))
  // Normalize only after the Bech32 decoder has rejected mixed case.
  if (address !== (version === undefined ? input : input.toLowerCase())) throw Error()
  return {
    network,
    address,
    type,
    version,
    encoding: version === undefined ? 'Base58Check' : version === 0 ? 'Bech32' : 'Bech32m',
    script: '0x' + hex.encode(bytes),
    program: version === undefined ? undefined : hex.encode(bytes.slice(2)),
  }
}

function parseScript(raw: string) {
  const script = raw.trim().replace(/^0x/i, '').toLowerCase()
  if (
    !/^(?:76a914[0-9a-f]{40}88ac|a914[0-9a-f]{40}87|0014[0-9a-f]{40}|(?:00|51)20[0-9a-f]{64})$/.test(
      script,
    )
  )
    throw Error()
  const decoded = OutScript.decode(hex.decode(script))
  return { script, decoded }
}

export function fromScript(raw: string, network: Network) {
  const { script, decoded } = parseScript(raw)
  const result = decodeAddress(codecs[network].encode(decoded))
  if (result.network !== network || result.script !== '0x' + script) throw Error()
  return result
}

export function lookup(value: string, network?: Network, allowScript = false) {
  const input = value.trim()
  if (!input) return {}
  const script = allowScript && /^(?:0x|(?:76a914|a914|0014|0020|5120))/i.test(input)
  try {
    if (!script) return { data: decodeAddress(input) }
    if (!network) {
      parseScript(input)
      return { script }
    }
    return { script, data: fromScript(input, network) }
  } catch {
    return {
      error: script
        ? '脚本无效或不支持此输出类型。'
        : '地址校验失败或类型不受支持，请核对完整地址。',
    }
  }
}

export function extractBitcoin(raw: string, sort: boolean) {
  if (raw.length > 250000) throw Error('批量文本不能超过 250,000 个字符。')
  const unique = new Map<string, ReturnType<typeof decodeAddress>>()
  let invalid = 0,
    duplicates = 0
  const candidates =
    raw.match(/(?<![a-z0-9])(?:(?:bc|tb)1[a-z0-9]{8,87}|[13mn2][a-z0-9]{25,34})(?![a-z0-9])/gi) ??
    []
  if (candidates.length > 1000) throw Error('一次最多检查 1,000 个候选地址。')
  for (const candidate of candidates) {
    try {
      const data = decodeAddress(candidate)
      if (unique.has(data.address)) duplicates++
      else unique.set(data.address, data)
    } catch {
      invalid++
    }
  }
  const groups = networks
    .map((network) => {
      const rows = [...unique.values()].filter((r) => r.network === network)
      const counts = Object.values(types)
        .map((type) => [type, rows.filter((r) => r.type === type).length] as const)
        .filter(([, count]) => count)
      const addresses = rows.map((r) => r.address)
      if (sort) addresses.sort()
      return { network, counts, count: rows.length, result: addresses.join('\n') }
    })
    .filter((g) => g.count)
  return { groups, count: unique.size, duplicates, invalid }
}
