import { getAddress, isAddress, zeroAddress, type Address } from 'viem'

export interface Provider {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>
  on(event: string, handler: () => void): void
  removeListener(event: string, handler: () => void): void
}

export type WalletOption = Readonly<{
  id: string
  name: string
  rdns?: string
  icon?: string
  provider: Provider
}>
export type Wallet = WalletOption & { account: Address }
export class WalletError extends Error {}

export function isProvider(value: unknown): value is Provider {
  const p = value as Partial<Provider> | undefined
  return (
    typeof p?.request === 'function' &&
    typeof p.on === 'function' &&
    typeof p.removeListener === 'function'
  )
}

export function accountOf(accounts: unknown) {
  const first = Array.isArray(accounts) ? accounts[0] : undefined
  if (typeof first !== 'string' || !isAddress(first) || first === zeroAddress)
    throw new WalletError('没有可用账户，请在钱包内解锁并重新连接。')
  return getAddress(first)
}

export async function requestWallet(option: WalletOption): Promise<Wallet> {
  if (!window.isSecureContext) throw new WalletError('请在 HTTPS 或本机安全环境中打开。')
  let accounts: unknown
  try {
    accounts = await option.provider.request({ method: 'eth_requestAccounts' })
  } catch (error) {
    const code = (error as { code?: unknown })?.code
    if (code === 4001) throw new WalletError('已取消钱包连接。')
    if (code === -32002) throw new WalletError('已有连接请求，请在所选钱包中处理。')
    throw new WalletError('钱包连接失败，请检查所选钱包是否已解锁。')
  }
  return { ...option, account: accountOf(accounts) }
}
