export type Words = 12 | 24
export type Fields = { account: string; change: string; start: string; count: string }
export const defaults: Fields = { account: '0', change: '0', start: '0', count: '1' }
export type Params = { account: number; change: number; start: number; count: number }
export type Account = { index: number; path: string; address: string; publicKey: string }
export type Secret = 'entropy' | 'mnemonic' | 'privateKey'
export type Command =
  | { type: 'generate'; params: Params; words: Words }
  | { type: 'derive'; params: Params }
  | { type: 'reveal'; field: Secret; index: number }
export type Reply =
  | { type: 'accounts'; accounts: Account[] }
  | { type: 'secret'; field: Secret; value: string }
  | { type: 'error' }
export type RequestMessage = Command & { id: number }
export type ResponseMessage = Reply & { id: number }

export function validate(
  fields: Fields,
): { params: Params; error?: never } | { error: string; params?: never } {
  const valid = (s: string) => /^(0|[1-9]\d{0,9})$/.test(s) && Number(s) < 2 ** 31
  if (!valid(fields.account) || !valid(fields.start))
    return { error: '账户号与起始索引须为 0 至 2147483647 的整数，不带前导零' }
  if (!['0', '1'].includes(fields.change)) return { error: '分支只能是 0 或 1' }
  if (!valid(fields.count) || Number(fields.count) < 1 || Number(fields.count) > 20)
    return { error: '生成数量须为 1 至 20 的整数' }
  const start = Number(fields.start),
    count = Number(fields.count)
  if (start + count > 2 ** 31) return { error: '末尾索引不能超过 2147483647' }
  return {
    params: { account: Number(fields.account), change: Number(fields.change), start, count },
  }
}
export function pathFor({ account, change, start }: Params, index = start) {
  return `m/44'/60'/${account}'/${change}/${index}`
}
