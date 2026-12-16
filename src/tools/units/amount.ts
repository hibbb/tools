import { formatUnits } from 'viem'

export const uintMax = (1n << 256n) - 1n
export function precision(raw: string) {
  if (!/^\d{1,3}$/.test(raw) || Number(raw) > 255) throw Error('Decimals 须为 0 至 255 的整数。')
  return Number(raw)
}
export function parseAmount(raw: string, decimals: number | 'hex') {
  const input = raw.trim()
  let n: bigint
  if (decimals === 'hex') {
    const digits = input.replace(/^0x/i, '')
    if (!/^[0-9a-f]{1,64}$/i.test(digits)) throw Error('请输入 1 至 64 位十六进制数。')
    n = BigInt('0x' + digits)
  } else {
    if (input.length > 340 || !/^(?:\d+\.?\d*|\.\d+)$/.test(input))
      throw Error('请输入非负十进制数，不含分隔符或科学计数法。')
    const [whole, part = ''] = input.split('.')
    if (part.length > decimals)
      throw Error(decimals ? '小数位数不能超过 ' + decimals + ' 位。' : '最小单位必须为整数。')
    n = BigInt((whole || '0') + part.padEnd(decimals, '0'))
  }
  if (n > uintMax) throw Error('数值超出 uint256 范围。')
  return n
}
export function gasFee(gas: string, price: string) {
  const total = parseAmount(gas, 0) * parseAmount(price, 9)
  if (total > uintMax) throw Error('费用超出 uint256 范围。')
  return total
}
export function showAmount(n: bigint, d: number | 'hex') {
  return d === 'hex' ? '0x' + n.toString(16) : formatUnits(n, d)
}
export function groupNumber(v: string) {
  const [whole, part] = v.split('.')
  return whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (part ? '.' + part : '')
}
