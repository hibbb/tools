import {
  decodeAbiParameters,
  keccak256,
  parseEther,
  toHex,
  toEventSelector,
  padHex,
  zeroAddress,
  type Hex,
} from 'viem'
import type { Wallet, Provider } from '../../wallet'
import { transactionHash } from '../../chain/transactionSession'
import { blockOf, quantity } from '../../chain/read'
import { transactionPreviewLifetime } from '../../chain/transactionTiming'
import { check, contracts as c, prepareResolver, UpgradeError } from './contracts'
import {
  ApprovalRisk,
  type Approvals,
  accountDelegate,
  checkApproval,
  inspect,
  resolution,
  separateManager,
  verifyV2Operators,
  verifyPrepared,
  verifySourceRecords,
  type MigrationChoice,
  type Plan,
  type ReceiptPlan,
} from './inspect'
import { inclusion, session, snapshot, same, type Snapshot } from './node'
import { readName, checkInfo, state } from './nameInfo'
import { sameRecords, verifyRecords } from './records'
import { preferredLogs, newHistoryCache, type HistoryCache } from './indexed'
import { childNodes, filteredLogs } from './history'

export type Review = {
  plan: Plan
  gas: bigint
  fee: bigint
  tip: bigint
  expires: number
  block: bigint
  historyCache: HistoryCache
}
function sameApprovals(a: Approvals, b: Approvals) {
  return (
    a.owner === b.owner &&
    a.chainId === b.chainId &&
    a.registry === b.registry &&
    a.digest === b.digest
  )
}

export function unchanged(a: Plan, b: Plan) {
  return (
    a.name.name === b.name.name &&
    a.choice.mode === b.choice.mode &&
    sameRecords(a.records, b.records) &&
    sameRecords(a.sourceRecords, b.sourceRecords) &&
    a.oldDestination === b.oldDestination &&
    a.owner === b.owner &&
    a.delegate === b.delegate &&
    a.manager === b.manager &&
    a.wrapped === b.wrapped &&
    a.expiry === b.expiry &&
    a.reservedExpiry === b.reservedExpiry &&
    a.resolver === b.resolver &&
    a.destination === b.destination &&
    a.primary === b.primary &&
    a.nextResolver === b.nextResolver &&
    a.action === b.action &&
    a.prepared === b.prepared &&
    a.tx.to === b.tx.to &&
    a.tx.data === b.tx.data
  )
}

// A V1 manager can edit records while the wallet node scans historical events.
async function recheckSource(
  w: Wallet,
  plan: Plan,
  anchor: Snapshot['block'],
  signal?: AbortSignal,
) {
  const s = await snapshot(w.provider, signal)
  const checkedBlock = anchor.number
  check(
    s.block.number > checkedBlock ||
      (s.block.number === checkedBlock && s.block.hash === anchor.hash),
    '节点落后或区块已变化，请重新检查。',
  )
  check((await accountDelegate(s, plan.owner)) === plan.delegate, '账户委托已变化，请重新检查。')
  const current = await readName(s, plan.name)
  await checkApproval(s, plan.name, plan.wrapped)
  if (plan.choice.info) checkInfo(plan.choice.info, current)
  else
    check(
      current.status === 'v1' &&
        current.owner === plan.owner &&
        current.manager === plan.manager &&
        current.resolver === plan.resolver &&
        current.wrapped === plan.wrapped,
      '持有人、管理者或收款信息已变化，请重新检查。',
    )
  await verifySourceRecords(s, current, plan.choice)
  if (s.block.number > checkedBlock) {
    const getLogs = preferredLogs(s, newHistoryCache())
    const from = checkedBlock + 1n
    const anchorBlock = blockOf(await s.rpc('eth_getBlockByNumber', [anchor.tag, false]))
    check(
      anchorBlock.number === checkedBlock && anchorBlock.hash === anchor.hash,
      '授权核验区块已变化，请重新检查。',
    )
    const approvals = await verifyV2Operators(s, plan.owner, getLogs)
    check(sameApprovals(plan.approvals, approvals), 'V2 全局授权已变化，请重新检查。')
    const children = await childNodes(getLogs, plan.name, s.block.number, from)
    check(!children.length, '子名称状态已变化，请重新预览。')
    if (plan.records.length) await s.verify('universal', 'factory', 'implementation')
    if (plan.prepared) {
      check(plan.created, '缺少解析器部署区块。')
      await verifyPrepared(s, plan, plan.created, plan.prepared)
    }
    if (plan.choice.mode === 'preserve' && plan.resolver !== zeroAddress) {
      const filter = {
        address: plan.resolver,
        topics: [null, plan.name.node],
        fromBlock: toHex(from),
        toBlock: s.block.tag,
      }
      check(!filteredLogs(await getLogs(filter), filter).length, '解析记录已变化，请重新预览。')
    }
  }
  await s.finish()
}

async function checkFormerManager(s: Snapshot, plan: ReceiptPlan, tokenId: bigint) {
  const { owner, manager, nextResolver } = plan
  const { client, call } = s
  const [roles, operator] = await Promise.all([
    client.readContract({ ...call(c.v2), functionName: 'roles', args: [tokenId, manager] }),
    client.readContract({
      ...call(c.v2),
      functionName: 'isApprovedForAll',
      args: [owner, manager],
    }),
  ])
  check(roles === 0n && !operator, '原管理者仍有 V2 名称权限或全局授权，请核对。')
  if (nextResolver === zeroAddress) return
  const base = call(nextResolver)
  const root = await client.readContract({ ...base, functionName: 'ROOT_RESOURCE' })
  // PermissionedResolverLib.resource(uint256) hashes a full 32-byte coin type.
  const eth = BigInt(keccak256(toHex(60n, { size: 32 })))
  const permissions = await Promise.all(
    [root, eth].map((resource) =>
      client.readContract({ ...base, functionName: 'roles', args: [resource, manager] }),
    ),
  )
  check(
    permissions.every((bits) => bits === 0n),
    '原管理者仍有解析器权限，请暂停使用该名称收款并核对。',
  )
}

export async function preview(
  w: Wallet,
  input: string,
  proof: string,
  previous?: Review,
  choice: MigrationChoice | undefined = previous?.plan.choice,
  signal?: AbortSignal,
): Promise<Review> {
  if (previous) check(Date.now() < previous.expires, '预览已过期，请重新检查。')
  const historyCache = previous?.historyCache ?? newHistoryCache()
  const { plan, s } = await inspect(w, input, proof, choice, historyCache, signal)
  const { rpc, block } = s
  if (previous) {
    check(sameApprovals(previous.plan.approvals, plan.approvals), 'V2 全局授权已变化，请重新检查。')
    check(
      unchanged(previous.plan, plan) && block.number >= previous.block,
      '名称状态或交易参数已变化，请重新检查。',
    )
  }
  const [result, estimate, funds, price] = await Promise.all([
    rpc('eth_call', [{ ...plan.tx }, block.tag]),
    rpc('eth_estimateGas', [{ ...plan.tx }]),
    rpc('eth_getBalance', [plan.owner, block.tag]),
    rpc('eth_gasPrice'),
  ])
  check(
    typeof result === 'string' &&
      (plan.action === 'migrate'
        ? result === '0x'
        : /^0x[\da-f]{64}$/i.test(result) &&
          decodeAbiParameters([{ type: 'address' }], result as Hex)[0] === plan.nextResolver),
    '模拟交易返回异常。',
  )
  const units = quantity(estimate),
    base = quantity(block.baseFee)
  const quoted = quantity(price)
  check(
    units >= 21000n && units <= 1500000n && base > 0n && quoted > 0n,
    '网络费估算异常，请稍后重试。',
  )
  const tip = quoted > base ? quoted - base : 0n
  const review = previous ?? {
    plan,
    gas: (units * 12n) / 10n,
    tip,
    fee: base * 2n + tip,
    expires: Date.now() + transactionPreviewLifetime,
    block: block.number,
    historyCache,
  }
  check(review.gas * review.fee <= parseEther('0.01'), '单笔最高网络费超过 0.01 ETH，请稍后再试。')
  check(review.gas * review.fee <= quantity(funds), 'ETH 余额不足以支付最高网络费。')
  check(units <= review.gas && base + review.tip <= review.fee, '网络费已变化，请重新预览。')
  if (previous) await recheckSource(w, plan, block, signal)
  await s.finish()
  await session(w, signal)
  check(
    Date.now() < review.expires && Math.abs(Date.now() - block.timestamp) < 180000,
    '预览或区块已过期，请重新检查。',
  )
  return review
}

export function request(review: Review, consent?: Review) {
  const { approvals, owner } = review.plan
  check(
    approvals.owner === owner &&
      approvals.registry === c.v2 &&
      approvals.chainId === 1 &&
      (!approvals.operators.length || consent === review),
    '请重新确认 V2 全局授权风险。',
  )
  return {
    ...review.plan.tx,
    chainId: '0x1',
    gas: toHex(review.gas),
    maxFeePerGas: toHex(review.fee),
    maxPriorityFeePerGas: toHex(review.tip),
  }
}

export async function confirm(
  p: Provider,
  hash: Hex,
  plan: ReceiptPlan,
  signal?: AbortSignal,
  report?: (result: Approvals) => void,
) {
  const receipt = await inclusion(p, hash, plan.tx, signal)
  if (!receipt) return 'pending'
  if (!receipt.success) return 'failed'
  const { name, owner, nextResolver, destination } = plan
  const s = await snapshot(p, signal)
  check(s.block.number >= receipt.block.number, '节点未同步至回执区块。')
  check(
    (await accountDelegate(s, owner)) === plan.delegate,
    '交易已上链，但账户委托已变化，请在钱包中核对。',
  )
  if (plan.action === 'prepare') {
    await s.verify('factory', 'implementation')
    await verifyPrepared(s, plan, receipt.block.tag, hash)
  } else {
    await s.verify('v2', 'registrar', 'registry')
    const slot = await state(s, name)
    const minted = receipt.logs.some(
      (l) =>
        l &&
        !l.removed &&
        same(l.address, c.v2) &&
        transactionHash(l.transactionHash) === transactionHash(hash) &&
        l.topics?.length === 4 &&
        l.topics[0] ===
          toEventSelector('TransferSingle(address,address,address,uint256,uint256)') &&
        l.topics[2] === padHex(zeroAddress) &&
        l.topics[3]?.toLowerCase() === padHex(owner).toLowerCase() &&
        l.data === toHex(slot.tokenId, { size: 32 }) + toHex(1n, { size: 32 }).slice(2),
    )
    const [holder, old, roles] = await Promise.all([
      s.client.readContract({ ...s.call(c.registrar), functionName: 'ownerOf', args: [name.id] }),
      s.client.readContract({ ...s.call(c.registry), functionName: 'owner', args: [name.node] }),
      s.client.readContract({
        ...s.call(c.v2),
        functionName: 'roles',
        args: [slot.tokenId, owner],
      }),
    ])
    check(
      minted &&
        slot.status === 2 &&
        slot.latestOwner === owner &&
        slot.expiry === plan.reservedExpiry &&
        slot.resolver === nextResolver &&
        slot.subregistry === zeroAddress &&
        // REGISTRATION_ROLE_BITMAP plus ROLE_WAS_RESERVED on migrated names.
        roles === 0x1110000000000000000000000000000101100000n &&
        same(holder, c.grave) &&
        same(old, c.grave),
      '已上链，名称归属或权限未能核实。',
    )
    const approvals = await verifyV2Operators(s, owner, preferredLogs(s))
    if (approvals.grants.some((id) => !plan.grants?.includes(id))) {
      await s.finish()
      throw new ApprovalRisk(
        '交易已上链，发现预览之外的 V2 全局授权，请核对或撤销后重新核验，勿重复发送。',
        approvals,
      )
    }
    report?.(approvals)
    if (separateManager(plan)) await checkFormerManager(s, plan, slot.tokenId)
    if (plan.records.length) {
      check(plan.prepared, '缺少解析器部署交易证明。')
      await s.verify('universal', 'factory', 'implementation')
      const preparation = await inclusion(
        p,
        plan.prepared,
        prepareResolver(name, owner, plan.records).tx,
        signal,
      )
      check(
        preparation?.success && preparation.block.number <= s.block.number,
        '解析器准备交易未能再次核实。',
      )
      await verifyPrepared(s, plan, preparation.block.tag, plan.prepared)
      await verifyRecords(s, name, nextResolver, plan.records, plan.coins, true)
      try {
        const unchangedAddress = destination === plan.oldDestination
        const primary = await resolution(s, name, destination, nextResolver, unchangedAddress)
        if (unchangedAddress && plan.primary !== undefined)
          check(primary === plan.primary, '主名称状态已变化。')
      } catch {
        throw new UpgradeError('名称已迁移，收款地址或主名称尚未核实。请暂停使用该名称收款并复查。')
      }
    }
  }
  await s.finish()
  const anchored = blockOf(await s.rpc('eth_getBlockByNumber', [receipt.block.tag, false]))
  check(
    anchored.number === receipt.block.number && anchored.hash === receipt.block.hash,
    '回执区块发生变化，请重新核验。',
  )
  if (plan.action === 'migrate') {
    try {
      const final = blockOf(await s.rpc('eth_getBlockByNumber', ['finalized', false]))
      if (
        final.number < receipt.block.number ||
        final.number > s.block.number ||
        (final.number === receipt.block.number && final.hash !== receipt.block.hash)
      )
        return 'included'
    } catch {
      signal?.throwIfAborted()
      return 'included'
    }
  }
  return 'success'
}
