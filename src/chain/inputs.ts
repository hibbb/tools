import { address } from '../tools/addresses/address'

export function account(input: string) {
  if (!/^(?:0x)?[0-9a-f]{40}$/i.test(input.trim()))
    throw Error('请输入完整的 20 字节 Ethereum 地址。')
  return address(input).checksum
}
export function attempt<T>(compute: () => T): { value?: T; error?: string } {
  try {
    return { value: compute() }
  } catch (e) {
    return { error: e instanceof Error ? e.message : '请检查输入。' }
  }
}
