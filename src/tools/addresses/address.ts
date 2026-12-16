import { getAddress } from 'viem'

export function address(raw: string) {
  let digits = raw.trim().replace(/^0x/i, '')
  if (digits.length === 64) {
    if (!/^0{24}/.test(digits)) throw Error('bytes32 的高 12 字节必须全为 0，无法无损还原地址。')
    digits = digits.slice(24)
  }
  if (!/^[0-9a-f]{40}$/i.test(digits)) throw Error('请输入 40 位十六进制地址或左补零的 bytes32。')
  const lower = digits.toLowerCase()
  const checksum = getAddress('0x' + lower)
  const mixed = digits !== lower && digits !== digits.toUpperCase()
  if (mixed && checksum.slice(2) !== digits)
    throw Error('混合大小写地址未通过 EIP-55 校验，请核对原地址。')
  return {
    checksum,
    lower: '0x' + lower,
    upper: '0x' + digits.toUpperCase(),
    padded: '0x' + '0'.repeat(24) + lower,
    verified: checksum.slice(2) === digits,
  }
}
export function extract(raw: string, sort: boolean) {
  if (raw.length > 250000) throw Error('批量文本不能超过 250,000 个字符。')
  const matches = raw.match(/(?<![a-z0-9])(?:0x)?[a-f0-9]{40}(?![a-z0-9])/gi) ?? []
  const unique = new Map<string, string>()
  let invalid = 0
  for (const candidate of matches) {
    try {
      const digits = candidate.replace(/^0x/i, '')
      const key = digits.toLowerCase()
      if (!unique.has(key) || digits !== key) unique.set(key, address(candidate).checksum)
    } catch {
      invalid++
    }
  }
  const keys = [...unique.keys()]
  if (sort) keys.sort()
  return {
    result: keys.map((k) => unique.get(k)).join('\n'),
    count: keys.length,
    invalid,
    duplicates: matches.length - invalid - keys.length,
  }
}
