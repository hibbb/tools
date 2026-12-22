export type Words = 12 | 24
export type Fields = { account: string; change: string; start: string; count: string }
export const defaults: Fields = { account: '0', change: '0', start: '0', count: '1' }
export type Params = { account: number; change: number; start: number; count: number }
export const types = {
  44: 'Legacy',
  49: 'Nested SegWit',
  84: 'Native SegWit',
  86: 'Taproot',
} as const
export const purposes = [44, 49, 84, 86] as const
export type Purpose = keyof typeof types
export type Network = 'Mainnet' | 'Testnet'
export type BitcoinData = {
  purpose: Purpose
  network: Network
  script: string
  program: string
  redeem?: string
}
export type Account = {
  index: number
  path: string
  address: string
  publicKey: string
  btc?: BitcoinData
}
export type Secret = 'entropy' | 'mnemonic' | 'privateKey' | 'wif'
export type Command =
  | { type: 'generate'; params: Params; words: Words }
  | { type: 'derive'; params: Params }
  | { type: 'reveal'; field: Secret; index: number; target: Account }
export type Reply =
  | { type: 'accounts'; accounts: Account[] }
  | { type: 'secret'; field: Secret; value: string }
  | { type: 'error' }
export type RequestMessage = Command & { id: number; network?: Network }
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

export function bitcoinPath(p: Params, network: Network, purpose: Purpose, index = p.start) {
  return `m/${purpose}'/${network === 'Mainnet' ? 0 : 1}'/${p.account}'/${p.change}/${index}`
}
export function checkParams(p: Params) {
  if (
    ![p.start, p.account, p.change, p.count].every(Number.isInteger) ||
    !validate({
      account: String(p.account),
      start: String(p.start),
      count: String(p.count),
      change: String(p.change),
    }).params
  )
    throw Error('Invalid parameters')
}
