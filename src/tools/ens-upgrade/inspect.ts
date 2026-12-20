import {
  decodeFunctionResult,
  encodeFunctionData,
  namehash,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
} from 'viem'
import { getEnsName, normalize, packetToBytes } from 'viem/ens'
import type { Wallet } from '../../wallet'
import { validTransactionHash, transactionHash } from '../../chain/transactionSession'
import {
  abi,
  check,
  contracts as c,
  identity,
  migration,
  prepareResolver,
  canonicalRecords,
  evmCoin,
  type RecordEntry,
  resolverRoles,
  UpgradeError,
  PreparedResolverRequired,
  type Name,
} from './contracts'
import { preferredLogs, type HistoryCache } from './indexed'
import { blockOf } from '../../chain/read'
import { queryWorker } from './publicProvider'
import { graphState, logsOf, tokenOperators, childNodes, type GetLogs } from './history'
import { checkInfo, readName, type NameInfo } from './nameInfo'
import {
  addressCoins,
  discoverSelectors,
  commonSelectors,
  ethDestination,
  readEntries,
  sameRecords,
  supportedResolver,
  verifyRecords,
} from './records'

export type MigrationChoice = {
  mode: 'discard' | 'preserve'
  info?: NameInfo
  records: RecordEntry[]
  allowPartial?: boolean
}

import { inclusion, same, session, snapshot, type Snapshot, type Tx } from './node'

export type Approvals = Awaited<ReturnType<typeof verifyV2Operators>>
export class ApprovalRisk extends UpgradeError {
  constructor(
    message: string,
    readonly approvals: Approvals,
  ) {
    super(message)
  }
}

export type Plan = {
  approvals: Approvals
  grants: Hex[]
  choice: MigrationChoice
  records: RecordEntry[]
  coins: bigint[]
  sourceRecords: RecordEntry[]
  oldDestination: Address
  name: Name
  owner: Address
  delegate?: Address
  manager: Address
  wrapped: boolean
  expiry: bigint
  reservedExpiry: bigint
  resolver: Address
  destination: Address
  primary: boolean | undefined
  nextResolver: Address
  action: 'prepare' | 'migrate'
  tx: Tx
  created?: Hex
  prepared?: Hex
}

export type ReceiptPlan = Pick<
  Plan,
  | 'name'
  | 'owner'
  | 'delegate'
  | 'manager'
  | 'wrapped'
  | 'reservedExpiry'
  | 'destination'
  | 'oldDestination'
  | 'primary'
  | 'nextResolver'
  | 'action'
  | 'tx'
  | 'coins'
  | 'records'
  | 'prepared'
> & { grants?: Hex[] }

// For wrapped names the registry points to NameWrapper, not an independent manager.
export function separateManager(plan: Pick<Plan, 'wrapped' | 'manager' | 'owner'>) {
  return !plan.wrapped && plan.manager !== zeroAddress && plan.manager !== plan.owner
}

// Accept only an existing 23-byte EIP-7702 designator pointing to the pinned
// implementation. This tool never asks for a delegation authorization.
export async function accountDelegate(s: Snapshot, owner: Address) {
  const code = (await s.code(owner)).toLowerCase()
  if (code === '0x') return
  check(/^0xef0100[0-9a-f]{40}$/.test(code), '暂不支持合约账户。请使用 ENS App 核对接收资格。')
  check(code === '0xef0100' + c.metamask.slice(2), '未识别该账户的 EIP-7702 委托实现，已停止升级。')
  await s.verify('metamask')
  return c.metamask
}

export async function verifyV2Operators(s: Snapshot, owner: Address, getLogs: GetLogs) {
  const height = s.block.number - 10n
  const anchor = blockOf(await s.rpc('eth_getBlockByNumber', [toHex(height), false]))
  check(anchor.number === height && BigInt(anchor.hash) !== 0n, '授权快照区块异常。')
  const raw = await queryWorker(
    { graph: true, owner: owner.toLowerCase(), hash: anchor.hash },
    s.signal,
  )
  const states = graphState(raw, owner, anchor)
  const { candidates, operators, grants, digest } = await tokenOperators(
    getLogs,
    owner,
    s.block.number,
    states,
  )
  for (const operator of candidates) {
    const approved = await s.client.readContract({
      ...s.call(c.v2),
      functionName: 'isApprovedForAll',
      args: [owner, operator],
    })
    check(approved === operators.includes(operator), 'V2 授权与历史不一致。')
  }
  return { owner, registry: c.v2, chainId: 1, block: s.block.number, operators, grants, digest }
}

function addrCall(n: Name) {
  return encodeFunctionData({ abi, functionName: 'addr', args: [n.node] })
}
export async function resolution(
  s: Snapshot,
  name: Name,
  destination: Address,
  expected?: Address,
  comparePrimary = true,
) {
  const [data, resolver] = await s.client.readContract({
    ...s.call(c.universal),
    functionName: 'resolveWithGateways',
    args: [name.dns, addrCall(name), []],
  })
  check(
    (!expected || resolver === expected) &&
      decodeFunctionResult({ abi, functionName: 'addr', data }) === destination,
    '通用解析器返回的收款地址或解析器不一致。',
  )
  if (destination === zeroAddress || !comparePrimary) return false
  try {
    const reverse = await getEnsName(s.client, {
      address: destination,
      universalResolverAddress: c.universal,
      blockNumber: s.block.number,
      strict: true,
    })
    return reverse === name.name
  } catch {
    // reverseWithGateways can revert on the forward lookup of an unrelated,
    // expired primary name. We already verified this name's forward address.
    try {
      const reverseName = destination.slice(2).toLowerCase() + '.addr.reverse'
      const query = encodeFunctionData({ abi, functionName: 'name', args: [namehash(reverseName)] })
      const [answer] = await s.client.readContract({
        ...s.call(c.universal),
        functionName: 'resolveWithGateways',
        args: [toHex(packetToBytes(reverseName)), query, []],
      })
      const primary = decodeFunctionResult({ abi, functionName: 'name', data: answer })
      return primary !== '' && normalize(primary) === name.name
    } catch {
      return undefined
    }
  }
}

export async function verifyPrepared(
  s: Snapshot,
  plan: Pick<ReceiptPlan, 'nextResolver' | 'owner' | 'name' | 'records' | 'coins'>,
  created: Hex,
  hash: Hex,
) {
  const { call, client } = s
  const { nextResolver: proxy, owner, name, records, coins } = plan
  const implementation = await client.readContract({
    ...call(c.factory),
    functionName: 'verifyContract',
    args: [proxy],
  })
  check(same(implementation, c.implementation), '解析器代理实现不符。')
  const base = call(proxy)
  const root = await client.readContract({ ...base, functionName: 'ROOT_RESOURCE' })
  const [roles, count, id, total, logs] = await Promise.all([
    client.readContract({ ...base, functionName: 'roles', args: [root, owner] }),
    client.readContract({ ...base, functionName: 'roleCount', args: [root] }),
    client.readContract({ ...base, functionName: 'getRecordId', args: [name.node] }),
    client.readContract({ ...base, functionName: 'getRecordCount' }),
    preferredLogs(s)({ address: proxy, topics: [], fromBlock: created, toBlock: s.block.tag }),
  ])
  const events = logsOf(logs, s.block.number)
  check(
    events.length > 0 &&
      events.every(
        (l) =>
          same(l.address, proxy) &&
          transactionHash(l.transactionHash) === transactionHash(hash) &&
          l.blockNumber === created,
      ) &&
      roles === resolverRoles &&
      count === resolverRoles &&
      id === 1n &&
      total === 1n,
    '解析器权限、记录关联或部署历史不符，请勿继续。',
  )
  await verifyRecords(s, name, proxy, records, coins)
}

export async function verifySourceRecords(
  s: Snapshot,
  info: NameInfo,
  choice: MigrationChoice,
  getLogs?: GetLogs,
) {
  if (choice.mode === 'discard') return []
  const resolver = info.resolver
  check(resolver !== zeroAddress, '原名称没有可核验的解析器。')
  const key = supportedResolver(resolver)
  check(key, '暂不支持复制此解析器的记录。')
  await s.verify(key)
  const original = choice.info?.records ?? []
  const selectors = [
    ...commonSelectors(),
    ...(choice.info?.selectors ?? []),
    ...original,
    ...choice.records,
  ]
  if (choice.info?.complete && getLogs) {
    const history = await discoverSelectors(s, info.name, resolver, getLogs)
    check(!history.unsupported.length, '发现尚不支持的解析记录，请重新检查。')
    selectors.push(...history.selectors)
  }
  const source = await readEntries(s, info.name, resolver, selectors)
  check(!source.failed.length, '原解析记录读取失败，请重新检查。')
  check(
    sameRecords(source.records, original),
    '原解析记录已变化或存在未展示的记录，请重新检查名称。',
  )
  return source.records
}

export async function checkApproval({ client, call }: Snapshot, name: Name, wrapped: boolean) {
  const token = wrapped ? BigInt(name.node) : name.id
  check(
    (await client.readContract({
      ...call(wrapped ? c.wrapper : c.registrar),
      functionName: 'getApproved',
      args: [token],
    })) === zeroAddress,
    '该名称存在单独授权，请先核对并撤销。',
  )
}
async function build(
  s: Snapshot,
  w: Wallet,
  name: Name,
  proof: string,
  selected?: MigrationChoice,
  cache?: HistoryCache,
): Promise<Plan> {
  const { call, client, block } = s
  const owner = w.account
  const current = await readName(s, name)
  const { slot, expiry, manager, resolver, wrapped } = current
  check(slot.status !== 2, '该名称已在 ENSv2 注册，无需重复升级。')
  check(
    slot.status === 1 &&
      slot.latestOwner === zeroAddress &&
      same(slot.resolver, c.fallback) &&
      slot.subregistry === zeroAddress,
    '未发现可迁移的 V1 保留位，请核对名称及到期状态。',
  )
  const time = BigInt(Math.floor(block.timestamp / 1000))
  check(expiry > time + 86400n, '名称已到期或不足一天到期，请先在 ENS App 续费。')
  const offset = slot.expiry - expiry - 62n * 86400n
  check(offset === 0n || offset === 1n, 'V1 和 V2 的到期日期不一致，请通过 ENS App 核对。')
  check(
    current.owner === owner,
    wrapped ? '当前账户不是包装名称的持有人。' : '当前账户不是名称持有人。请使用持有该名称的钱包。',
  )
  check(!wrapped || same(manager, c.wrapper), '包装名称的注册表管理地址与 NameWrapper 不一致。')
  const delegate = await accountDelegate(s, owner)
  await s.verify('wrapper', 'receiver', 'grave', 'fallback', 'legacy')
  if (wrapped) {
    const { fuses, wrapperExpiry } = current
    check((fuses & 1) === 0, '已锁定的名称需要专用迁移流程，请使用 ENS App。')
    check(
      fuses === 196608 &&
        wrapperExpiry === expiry + 90n * 86400n &&
        (await client.readContract({
          ...call(c.wrapper),
          functionName: 'isWrapped',
          args: [name.node],
        })),
      '包装权限或到期状态异常。',
    )
  }
  await checkApproval(s, name, wrapped)
  const choice = selected ?? { mode: 'discard', records: [] }
  check(selected || resolver === zeroAddress, '请选择原解析记录的处理方式。')
  if (choice.info) checkInfo(choice.info, current)
  check(choice.mode === 'discard' || choice.info, '请先检查原解析记录。')
  const records = choice.mode === 'preserve' ? canonicalRecords(choice.records) : []
  check(
    choice.mode === 'discard' || choice.info?.complete || choice.allowPartial,
    '记录发现不完整，请先确认保留范围。',
  )
  if (choice.mode === 'preserve') {
    check(!choice.info?.addressFailure, '原地址读取失败，请重新检查名称。')
    check(records.length, '保留清单不能为空。放弃全部解析请明确选择放弃解析。')
    for (const r of records) {
      if (r.kind === 'address' && evmCoin(r.coin) && r.value === zeroAddress)
        check(
          choice.info?.records.some(
            (old) => old.kind === 'address' && old.coin === r.coin && old.value === zeroAddress,
          ),
          '不能新增零地址。请核对收款地址或移除此条记录。',
        )
    }
  }
  const getLogs = preferredLogs(s, cache)
  // New V2 all-token approvals affect every acquired name and must be known.
  const approvals = await verifyV2Operators(s, owner, getLogs)
  if (!wrapped && manager !== zeroAddress && manager !== owner) {
    if (approvals.operators.includes(manager)) {
      await s.finish()
      throw new ApprovalRisk('原管理者仍有 V2 全局授权。请先撤销该授权，再重新检查。', approvals)
    }
    check(
      !(await client.readContract({
        ...call(c.v2),
        functionName: 'isApprovedForAll',
        args: [owner, manager],
      })),
      '原管理者拥有 V2 全局授权。',
    )
  }
  const children = await childNodes(getLogs, name, block.number)
  for (const node of children) {
    const [holder, childResolver] = await Promise.all(
      (['owner', 'resolver'] as const).map((functionName) =>
        client.readContract({ ...call(c.registry), functionName, args: [node] }),
      ),
    )
    check(
      holder === zeroAddress && childResolver === zeroAddress,
      '子名称仍有所有者或解析器，请使用 ENS App。',
    )
  }
  const sourceRecords = await verifySourceRecords(s, current, choice, getLogs)
  let oldDestination = zeroAddress as Address
  if (resolver !== zeroAddress && supportedResolver(resolver)) {
    try {
      const original = await client.readContract({
        ...call(resolver),
        functionName: 'addr',
        args: [name.node],
      })
      oldDestination = original
    } catch (e) {
      if (choice.mode === 'preserve') throw e
    }
  }
  const destination = ethDestination(records)
  let primary: boolean | undefined = false
  if (records.length) {
    await s.verify('universal', 'factory', 'implementation')
    if (destination !== zeroAddress && destination === oldDestination)
      primary = await resolution(s, name, destination)
  }
  const coins = addressCoins([
    ...commonSelectors(),
    ...(choice.info?.selectors ?? []),
    ...sourceRecords,
    ...records,
  ])
  const common = {
    approvals,
    grants: approvals.grants,
    coins,
    choice,
    records,
    sourceRecords,
    oldDestination,
    name,
    owner,
    delegate,
    manager,
    wrapped,
    expiry,
    reservedExpiry: slot.expiry,
    resolver,
    destination,
    primary,
  }
  let nextResolver: Address = zeroAddress
  let created: Hex | undefined
  let prepared: Hex | undefined
  if (records.length > 0) {
    const { salt, tx } = prepareResolver(name, owner, records)
    nextResolver = await client.readContract({
      ...call(c.factory),
      functionName: 'predictProxyAddress',
      args: [owner, salt],
    })
    check(nextResolver !== zeroAddress, '无法预测解析器地址。')
    if ((await s.code(nextResolver)) === '0x') {
      check(!proof, '此准备交易与当前名称或收款地址不匹配。')
      return { ...common, nextResolver, action: 'prepare', tx }
    }
    if (!validTransactionHash(proof))
      throw new PreparedResolverRequired('已存在解析器，请填入原准备交易哈希以验证并继续。')
    prepared = proof
    const result = await inclusion(w.provider, proof, tx, s.signal)
    check(result?.success && result.block.number <= block.number, '未能核实解析器准备交易。')
    created = result.block.tag
    await verifyPrepared(s, { ...common, nextResolver }, created, proof)
  } else check(!proof, '此名称不需要准备交易，请清空交易哈希。')
  return {
    ...common,
    created,
    prepared,
    nextResolver,
    action: 'migrate',
    tx: migration(name, owner, wrapped, nextResolver),
  }
}
export async function inspect(
  w: Wallet,
  input: string,
  proof = '',
  choice?: MigrationChoice,
  cache?: HistoryCache,
  signal?: AbortSignal,
) {
  const name = identity(input)
  await session(w, signal)
  const s = await snapshot(w.provider, signal)
  try {
    const plan = await build(s, w, name, proof.trim().toLowerCase(), choice, cache)
    return { plan, s }
  } catch (e) {
    signal?.throwIfAborted()
    if (e instanceof UpgradeError) throw e
    throw new UpgradeError('无法核验名称与解析记录，请核对主网节点或使用 ENS App。')
  }
}
