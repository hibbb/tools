export const names = {
  hex: 'Hex 字节',
  bytes32: 'bytes32',
  utf8: 'UTF-8 文本',
  ascii: 'ASCII 文本',
  decimal: '十进制整数',
  uint256: 'uint256（32 字节）',
}
export type Format = keyof typeof names
export type Source = Exclude<Format, 'uint256'>
export const targets: Record<Source, Format[]> = {
  hex: ['utf8', 'ascii', 'decimal', 'bytes32'],
  bytes32: ['utf8', 'ascii', 'decimal', 'hex'],
  decimal: ['hex', 'uint256'],
  utf8: ['hex', 'bytes32'],
  ascii: ['hex', 'bytes32'],
}
const limit = 65536
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')

function parse(raw: string, from: Source) {
  if (from === 'ascii' || from === 'utf8') {
    if (raw.length > limit) throw Error('输入不能超过 64 KiB')
    if (from === 'ascii' && /\P{ASCII}/u.test(raw)) throw Error('ASCII 仅支持 0–127 范围内的字符')
    if (/[\ud800-\udfff]/u.test(raw)) throw Error('文本中有不完整的 Unicode 字符')
    const bytes = encoder.encode(raw)
    if (bytes.length > limit) throw Error('输入不能超过 64 KiB')
    return bytes
  }
  const value = raw.trim()
  let digits = value.replace(/^0x/i, '')
  if (from === 'decimal') {
    if (!/^[0-9]+$/.test(value)) throw Error('请输入无符号十进制整数')
    if (value.length > 78 || BigInt(value) >= 2n ** 256n)
      throw Error('整数超出 uint256 范围或超过 78 位')
    digits = BigInt(value).toString(16)
    if (digits.length % 2) digits = '0' + digits
  } else {
    if (!value || /[^a-f0-9]/i.test(digits)) throw Error('请输入有效的十六进制字节')
    if (digits.length % 2) throw Error('每字节需要两位十六进制数字')
    if (from === 'bytes32' && digits.length !== 64) throw Error('bytes32 必须恰好为 32 字节')
    if (digits.length > limit * 2) throw Error('输入不能超过 64 KiB')
  }
  return Uint8Array.from({ length: digits.length / 2 }, (_, i) =>
    parseInt(digits.slice(i * 2, i * 2 + 2), 16),
  )
}

export function convert(raw: string, from: Source, to: Format, strip = false) {
  if (!targets[from].includes(to)) throw Error('不支持该转换方向')
  const bytes = parse(raw, from)
  const size = bytes.length
  if (to === 'hex') return { size, value: '0x' + hex(bytes) }
  if (to === 'decimal') {
    if (!size || size > 32) throw Error('整数需要 1–32 字节')
    return { size, value: BigInt('0x' + hex(bytes)).toString() }
  }
  if (to === 'bytes32' || to === 'uint256') {
    if (size > 32) throw Error('输入超过 32 字节，无法补齐')
    const digits = hex(bytes)
    return {
      size,
      value: '0x' + (to === 'uint256' ? digits.padStart(64, '0') : digits.padEnd(64, '0')),
    }
  }
  if (to === 'ascii' && bytes.some((b) => b > 127)) throw Error('存在非 ASCII 字节')
  let end = size
  if (strip) while (end > 0 && bytes[end - 1] === 0) end--
  try {
    return { size, value: decoder.decode(bytes.subarray(0, end)) }
  } catch {
    throw Error('无效的 UTF-8 字节序列')
  }
}
