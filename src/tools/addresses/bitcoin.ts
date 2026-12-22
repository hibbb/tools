import {
  decodeAddress,
  fromScript,
  networks,
  parseScript,
  types,
  type Network,
} from '../../chain/bitcoin'
export { decodeAddress, fromScript, networks, type Network }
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
