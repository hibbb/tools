import { parseEther, toHex, type Address, type Hex } from 'viem'
import {
  balanceData,
  checkCode,
  CheckError,
  SessionError,
  receiptStatus,
  transaction,
  WETH,
  type Direction,
} from './contract'
import { freshHead, blockOf, requestRead, RpcTimeout, type Block } from '../../chain/read'
import { transactionPreviewLifetime } from '../../chain/transactionTiming'
import { accountOf, type Wallet, type Provider } from '../../wallet'

export type Intent = {
  account: Address
  direction: Direction
  amount: bigint
  after?: Hex
  nonce?: Hex
}
export type Review = Intent & { gas: bigint; fee: bigint; tip: bigint; expires: number }

const operations = {
  eth_accounts: '核对账户',
  eth_chainId: '核对网络',
  eth_getCode: '读取 WETH9 代码',
  eth_getBalance: '读取 ETH 余额',
  eth_call: '模拟合约调用',
  eth_estimateGas: '估算 Gas 用量',
  eth_getBlockByNumber: '读取区块基础费',
  eth_maxPriorityFeePerGas: '查询优先费',
  eth_gasPrice: '查询备用 Gas 价格',
  eth_getTransactionByHash: '核对交易内容',
  eth_getTransactionReceipt: '读取交易回执',
}

// Provider messages can contain request parameters. Expose only known causes and numeric codes.
class ReadError extends CheckError {
  constructor(
    operation: string,
    method: string,
    readonly code: number | undefined,
    reason: string,
  ) {
    super(`${operation}失败（${method}${code === undefined ? '' : '，' + code}）。${reason}`)
  }
}

function readError(error: unknown, method: keyof typeof operations, operation: string) {
  const e = error as {
    code?: number
    message?: string
    data?: { originalError?: { code?: number; message?: string } }
  }
  const detail = e?.data?.originalError ?? e
  const raw = detail?.code ?? e?.code
  const code = Number.isSafeInteger(raw) ? raw : undefined
  const message = typeof detail?.message === 'string' ? detail.message : ''
  let reason = '请检查钱包的主网 RPC 连接。'
  if (code === 4001) reason = '钱包已取消请求。'
  else if (code === 4100) reason = '请重新授权连接钱包。'
  else if (code === 4900 || code === 4901) reason = '请在钱包内重新连接 Ethereum 主网。'
  else if (code === 4200 || code === -32601 || code === -32004) reason = '钱包或节点不支持此方法。'
  else if (code === -32602) reason = '钱包或节点不接受请求参数。'
  else if (code === 429 || code === -32005 || /rate limit|too many requests/i.test(message))
    reason = '节点请求过于频繁，请稍后再试。'
  else if (/insufficient funds|insufficient balance/i.test(message))
    reason = '节点报告余额不足，请预留 ETH 支付网络费。'
  else if (code === 3 || /revert/i.test(message)) reason = '合约模拟已回退，请核对金额及账户状态。'
  return new ReadError(operation, method, code, reason)
}

// Only reads time out. Never retry or time out a signing request automatically.
async function read(
  p: Provider,
  method: keyof typeof operations,
  params: unknown[] = [],
  operation = operations[method],
) {
  try {
    return await requestRead(p, method, params)
  } catch (error) {
    if (error instanceof RpcTimeout)
      throw new CheckError(`${operation}超时（${method}），请检查钱包节点。`)
    if (error instanceof CheckError) throw error
    throw readError(error, method, operation)
  }
}
function quantity(input: unknown) {
  if (typeof input !== 'string' || !/^0x[0-9a-fA-F]{1,64}$/.test(input))
    throw new CheckError('钱包节点返回了无效数值。')
  return BigInt(input)
}
async function mainnet(p: Provider) {
  if ((await read(p, 'eth_chainId')) !== '0x1')
    throw new SessionError('仅支持 Ethereum 主网。请在钱包中切换至主网后重新连接。')
}
async function checkSession({ provider, account }: Wallet) {
  if (accountOf(await read(provider, 'eth_accounts')) !== account)
    throw new SessionError('钱包账户已更改，请重新连接。')
  await mainnet(provider)
}
type Funds = { eth: bigint; weth: bigint }

export class BalanceError extends CheckError {
  constructor(
    message: string,
    readonly funds: Funds,
  ) {
    super(message)
  }
}

async function getBlock(provider: Provider, tag: string) {
  const raw = await read(provider, 'eth_getBlockByNumber', [tag, false])
  try {
    return blockOf(raw)
  } catch {
    throw new CheckError('节点返回的区块信息无效，请更换节点或重试。')
  }
}

async function verifyBlock(wallet: Wallet, block: Block) {
  const end = await getBlock(wallet.provider, block.tag)
  if (end.number !== block.number || end.hash.toLowerCase() !== block.hash.toLowerCase())
    throw new CheckError('核验期间区块已变化，请刷新余额后重试。')
  await checkSession(wallet)
  if (!freshHead(block.timestamp, Date.now(), 180000)) throw new CheckError('节点区块时间异常。')
}

async function readSnapshot(wallet: Wallet) {
  const { provider: p, account } = wallet
  await checkSession(wallet)
  const block = await getBlock(p, 'latest')
  if (!freshHead(block.timestamp, Date.now(), 180000)) throw new CheckError('节点区块时间异常。')
  checkCode(await read(p, 'eth_getCode', [WETH, block.tag]))
  const [eth, weth] = await Promise.all([
    read(p, 'eth_getBalance', [account, block.tag]),
    read(p, 'eth_call', [{ to: WETH, data: balanceData(account) }, block.tag], '读取 WETH 余额'),
  ])
  if (typeof weth !== 'string' || weth.length !== 66) throw new SessionError('WETH 余额数据异常。')
  return { block, funds: { eth: quantity(eth), weth: quantity(weth) } }
}

export async function balances(wallet: Wallet) {
  const { block, funds } = await readSnapshot(wallet)
  await verifyBlock(wallet, block)
  return funds
}

async function simulate(wallet: Wallet, intent: Intent) {
  const { account, amount, direction } = intent
  if (account !== wallet.account) throw new CheckError('账户与预览不一致。')
  const tx = transaction(account, direction, amount)
  const { block, funds } = await readSnapshot(wallet)
  const shortWeth = direction === 'unwrap' && amount > funds.weth
  if (shortWeth || BigInt(tx.value) >= funds.eth) {
    await verifyBlock(wallet, block)
    throw new BalanceError(shortWeth ? 'WETH 余额不足。' : 'ETH 余额不足，请预留网络费。', funds)
  }
  const p = wallet.provider
  // Keep chainId on the actual transaction. Strict RPCs reject extra fields on calls.
  const call = { from: tx.from, to: tx.to, value: tx.value, data: tx.data }
  const [result, estimate] = await Promise.all([
    read(p, 'eth_call', [call, block.tag]),
    // Keep estimation live. Some wallets only accept the transaction parameter.
    read(p, 'eth_estimateGas', [call]),
  ])
  const gas = quantity(estimate)
  const base = quantity(block.baseFee)
  if (result !== '0x' || gas < 21000n || gas > 100000n || base === 0n)
    throw new CheckError('模拟结果或网络费异常，已停止操作。')
  return { tx, block, gas, base, funds, available: funds.eth - BigInt(tx.value) }
}

async function priorityFee(provider: Provider, base: bigint) {
  try {
    return quantity(await read(provider, 'eth_maxPriorityFeePerGas'))
  } catch (error) {
    if (
      !(error instanceof ReadError) ||
      [4001, 4100, 4900, 4901, 429, -32005].includes(error.code ?? 0)
    )
      throw error
    // Same wallet node, same EIP-1559 fee ceiling. No public RPC or hard-coded tip.
    const price = quantity(await read(provider, 'eth_gasPrice'))
    if (price <= base)
      throw new CheckError('备用 Gas 价格未高于区块基础费，无法可靠估算优先费。请稍后重试。')
    return price - base
  }
}

export async function preview(wallet: Wallet, intent: Intent) {
  const { block, gas, base, funds, available } = await simulate(wallet, intent)
  const tip = await priorityFee(wallet.provider, base)
  const review = {
    ...intent,
    gas: (gas * 12n) / 10n,
    fee: base * 2n + tip,
    tip,
    expires: Date.now() + transactionPreviewLifetime,
  }
  // Reject anomalous fee quotes rather than passing them through to the wallet.
  if (review.gas * review.fee > parseEther('0.01'))
    throw new CheckError('预估最高网络费超过本工具的 0.01 ETH 保护限额，请稍后再试。')
  if (review.gas * review.fee > available)
    throw new CheckError('ETH 不足以支付金额及预估最高网络费。')
  await verifyBlock(wallet, block)
  return { review, funds }
}

export async function preflight(wallet: Wallet, review: Review) {
  if (Date.now() >= review.expires) throw new CheckError('预览已过期，请重新预览。')
  const { tx, block, gas, base, available } = await simulate(wallet, review)
  if (gas > review.gas || base + review.tip > review.fee || available < review.gas * review.fee)
    throw new CheckError('余额或网络费已变化，请重新预览。')
  await verifyBlock(wallet, block)
  if (Date.now() >= review.expires) throw new CheckError('预览已过期，请重新预览。')
  return {
    after: block.tag,
    tx: {
      ...tx,
      gas: toHex(review.gas),
      maxFeePerGas: toHex(review.fee),
      maxPriorityFeePerGas: toHex(review.tip),
    },
  }
}

async function matchingTransaction(p: Provider, hash: Hex, intent: Intent) {
  const actual = (await read(p, 'eth_getTransactionByHash', [hash])) as Record<
    string,
    unknown
  > | null
  const expected = transaction(intent.account, intent.direction, intent.amount)
  const matches = (value: unknown, target: string) =>
    typeof value === 'string' && value.toLowerCase() === target.toLowerCase()
  if (
    !actual ||
    !matches(actual.hash, hash) ||
    !matches(actual.from, expected.from) ||
    !matches(actual.to, WETH) ||
    !matches(actual.input, expected.data) ||
    quantity(actual.value) !== BigInt(expected.value) ||
    (actual.chainId != null && quantity(actual.chainId) !== 1n) ||
    (actual.blockNumber != null &&
      intent.after &&
      quantity(actual.blockNumber) <= BigInt(intent.after))
  )
    return
  const nonce = toHex(quantity(actual.nonce))
  if (intent.nonce !== undefined && intent.nonce !== nonce) return
  return { nonce, blockHash: actual.blockHash, blockNumber: actual.blockNumber }
}

export async function checkReceipt(
  p: Provider,
  hash: Hex,
  intent: Intent,
  original: Hex | undefined,
  remember: (nonce: Hex) => void,
) {
  await mainnet(p)
  const receipt = await read(p, 'eth_getTransactionReceipt', [hash])
  const status = receiptStatus(receipt, hash, intent.account, intent.direction, intent.amount)
  if (status === 'unknown') return status
  const tx = await matchingTransaction(p, hash, intent)
  if (!tx) return receipt === null ? 'pending' : 'unknown'
  let unbound = false
  if (original !== hash) {
    const nonce =
      intent.nonce ??
      (original ? (await matchingTransaction(p, original, intent))?.nonce : undefined)
    if (nonce && nonce !== tx.nonce) return 'unknown'
    unbound = !nonce
  }

  if (status === 'success' || status === 'failed') {
    const { blockNumber, blockHash } = receipt as { blockNumber: string; blockHash: string }
    if (
      tx.blockNumber !== blockNumber ||
      typeof tx.blockHash !== 'string' ||
      tx.blockHash.toLowerCase() !== blockHash.toLowerCase()
    )
      return 'unknown'
    const block = await getBlock(p, blockNumber)
    if (
      block.number !== BigInt(blockNumber) ||
      block.hash.toLowerCase() !== blockHash.toLowerCase()
    )
      return 'unknown'
  }
  await mainnet(p)
  if (unbound) return 'unbound'
  if (status === 'pending' && !intent.nonce && original === hash) remember(tx.nonce)
  return status
}
