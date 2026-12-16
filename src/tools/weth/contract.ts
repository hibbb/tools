import {
  encodeFunctionData,
  getAddress,
  keccak256,
  parseAbi,
  parseEther,
  toHex,
  type Address,
  type Hex,
} from 'viem'

// Ethereum mainnet only. See README for the verified runtime and ABI sources.
export const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2'
const runtimeHash = '0xd0a06b12ac47863b5c7be4185c2deaad1c61557033f56c7d4ea74429cbb25e23'
const abi = parseAbi([
  'function deposit() payable',
  'function withdraw(uint256 wad)',
  'function balanceOf(address) view returns (uint256)',
])
export type Direction = 'wrap' | 'unwrap'
export class CheckError extends Error {}
export class SessionError extends CheckError {}
export function amountOf(input: string) {
  if (!/^(?:0|[1-9]\d{0,59})(?:\.\d{1,18})?$/.test(input)) return
  const value = parseEther(input)
  if (value > 0n && value < 2n ** 256n) return value
}
export function checkCode(code: unknown) {
  if (
    typeof code !== 'string' ||
    !/^0x[\da-fA-F]{6248}$/.test(code) ||
    keccak256(code as Hex) !== runtimeHash
  )
    throw new SessionError('WETH9 合约代码校验失败，已停止操作。')
}
export function balanceData(account: Address) {
  return encodeFunctionData({ abi, functionName: 'balanceOf', args: [account] })
}
export function transaction(from: Address, direction: Direction, amount: bigint) {
  if (amount <= 0n || amount >= 2n ** 256n) throw new CheckError('金额超出范围。')
  const wrap = direction === 'wrap'
  return {
    from: getAddress(from),
    to: WETH,
    chainId: '0x1',
    value: toHex(wrap ? amount : 0n),
    data: wrap
      ? encodeFunctionData({ abi, functionName: 'deposit' })
      : encodeFunctionData({ abi, functionName: 'withdraw', args: [amount] }),
  }
}

function sameAddress(value: unknown, target: Address) {
  return typeof value === 'string' && value.toLowerCase() === target.toLowerCase()
}
export function receiptStatus(
  value: unknown,
  hash: Hex,
  account: Address,
  direction: Direction,
  amount: bigint,
) {
  if (value === null) return 'pending'
  const r = value as Record<string, unknown>
  if (
    !r ||
    typeof r.blockNumber !== 'string' ||
    !/^0x[1-9a-f][0-9a-f]{0,63}$/i.test(r.blockNumber) ||
    typeof r.blockHash !== 'string' ||
    !/^0x[0-9a-f]{64}$/i.test(r.blockHash) ||
    BigInt(r.blockHash) === 0n ||
    typeof r.transactionHash !== 'string' ||
    r.transactionHash.toLowerCase() !== hash.toLowerCase() ||
    !sameAddress(r.to, WETH) ||
    !sameAddress(r.from, account)
  )
    return 'unknown'
  if (r.status === '0x0') return 'failed'
  if (r.status !== '0x1' || !Array.isArray(r.logs)) return 'unknown'
  const event = direction === 'wrap' ? 'Deposit' : 'Withdrawal'
  const topic = keccak256(toHex(event + '(address,uint256)'))
  const sender = '0x' + account.slice(2).padStart(64, '0').toLowerCase()
  const matches = r.logs.some(
    (log) =>
      sameAddress(log?.address, WETH) &&
      !log.removed &&
      log.topics?.length === 2 &&
      log.topics[0] === topic &&
      log.topics[1]?.toLowerCase() === sender &&
      log.data?.toLowerCase() === toHex(amount, { size: 32 }),
  )
  return matches ? 'success' : 'unknown'
}
