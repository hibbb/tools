import { test, expect, vi } from 'vitest'
import {
  decodeAbiParameters,
  decodeFunctionData,
  encodeAbiParameters,
  getAddress,
  keccak256,
  namehash,
  padHex,
  parseAbiParameters,
  toEventSelector,
  toHex,
  zeroAddress,
  type Hex,
} from 'viem'
import {
  abi,
  identity,
  migration,
  prepareResolver,
  resolverRoles,
  contracts as c,
} from './contracts'
import { graphState, tokenOperators, childNodes } from './history'
import { queryWorker } from './publicProvider'
import { decodePlan, encodePlan } from './session'
import { snapshot } from './node'
import { separateManager, verifyV2Operators } from './inspect'
import { confirm, preview, request } from './transaction'
import { inspectName } from './nameInfo'
import type { RecordEntry } from './contracts'
import type { Wallet } from '../../wallet'

const owner = '0x0000000000000000000000000000000000000011'
const other = '0x0000000000000000000000000000000000000022'
const name = identity(' Example.ETH ')
const hash = padHex('0xab'),
  blockHash = padHex('0xcd')
const log = {
  address: c.registry,
  data: padHex(owner),
  logIndex: '0x0',
  blockNumber: '0x1',
  transactionHash: hash,
  removed: false,
}
const parent = {
  ...log,
  topics: [
    toEventSelector('NewOwner(bytes32,bytes32,address)'),
    namehash('eth'),
    toHex(name.id, { size: 32 }),
  ],
}

test('规范化后只接受单个二级 .eth 名称', () => {
  expect(name.name).toBe('example.eth')
  for (const bad of [
    'sub.x.eth',
    'a.xyz',
    'eth',
    '0x123',
    'a.eth,b.eth',
    'a..eth',
    '[' + '0'.repeat(64) + '].eth',
  ])
    expect(() => identity(bad)).toThrow()
})
test.each([true, false])(
  '限定名称、持有人、接收方、代币编号及迁移元组顺序，wrapped=%s',
  (wrapped) => {
    const tx = migration(name, owner, wrapped, other)
    expect(tx.value).toBe('0x0')
    expect(tx.to).toBe(getAddress(wrapped ? c.wrapper : c.registrar))
    expect(tx.data.slice(0, 10)).toBe(wrapped ? '0xf242432a' : '0xb88d4fde')
    const { args } = decodeFunctionData({ abi, data: tx.data })
    expect(args.slice(0, -1)).toEqual([
      owner,
      getAddress(c.receiver),
      wrapped ? BigInt(name.node) : name.id,
      ...(wrapped ? [1n] : []),
    ])
    expect(
      decodeAbiParameters(
        parseAbiParameters('(string,address,address,address)'),
        args.at(-1) as Hex,
      ),
    ).toEqual([['example', owner, zeroAddress, other]])
  },
)
test('独立解析器只授予原持有人权限，保留不同的收款地址', () => {
  const { tx, salt } = prepareResolver(name, owner, other)
  expect(tx.to).toBe(getAddress(c.factory))
  const deploy = decodeFunctionData({ abi, data: tx.data })
  if (deploy.functionName !== 'deployProxy') throw Error()
  expect(deploy.args[0]).toBe(getAddress(c.implementation))
  expect(deploy.args[1]).toBe(BigInt(keccak256(deploy.args[2])))
  const init = decodeFunctionData({ abi, data: deploy.args[2] })
  if (init.functionName !== 'initialize') throw Error()
  expect(init.args[0]).toEqual([{ account: owner, roleBitmap: resolverRoles }])
  expect(init.args[1]).toHaveLength(1)
  expect(decodeFunctionData({ abi, data: init.args[1][0]! })).toMatchObject({
    functionName: 'setAddress',
    args: [name.dns, 60n, other],
  })
  expect(prepareResolver(name, owner, owner).salt).not.toBe(salt)
})
test('子名称检查严格按合约及父节点过滤', async () => {
  const child = {
    ...parent,
    blockNumber: toHex(10000000),
    topics: [parent.topics[0]!, name.node, padHex('0x22')],
  }
  const found = await childNodes(
    async (f) => (f.address === c.registry ? [child] : []),
    name,
    26653807n,
  )
  expect(found).toHaveLength(1)
  await expect(
    childNodes(async () => [{ ...child, removed: true }], name, 26653807n),
  ).rejects.toThrow(/历史事件/)
})
test('按合约分别读取授权，撤销后清单为空', async () => {
  const grant = {
    ...log,
    address: c.v2,
    blockNumber: toHex(26653800),
    topics: [toEventSelector('ApprovalForAll(address,address,bool)'), padHex(owner), padHex(other)],
    data: padHex('0x01'),
  }
  const { w, mode } = fixture()
  const s = await snapshot(w.provider)
  mode.operator = true
  const current = await verifyV2Operators(s, owner, async () => [grant])
  expect(current).toMatchObject({ owner, registry: c.v2, operators: [other] })
  const renewed = await verifyV2Operators(s, owner, async () => [
    grant,
    { ...grant, logIndex: '0x1', data: padHex('0x00') },
    { ...grant, blockNumber: toHex(26653801), logIndex: '0x2' },
  ])
  expect(renewed.operators).toEqual(current.operators)
  expect(renewed.digest).not.toBe(current.digest)
  expect(renewed.grants).not.toEqual(current.grants)
  await expect(
    verifyV2Operators(s, owner, async () => [{ ...grant, data: padHex('0x02') }]),
  ).rejects.toThrow(/格式异常/)
  const multi = await tokenOperators(
    async () => [
      grant,
      { ...grant, logIndex: '0x1', topics: [...grant.topics.slice(0, 2), padHex('0x33')] },
    ],
    owner,
    s.block.number,
    new Map(),
  )
  expect(multi.operators).toHaveLength(2)
  const revoked = async () => [grant, { ...grant, logIndex: '0x1', data: padHex('0x00') }]
  await expect(verifyV2Operators(s, owner, revoked)).rejects.toThrow(/与历史不一致/)
  mode.operator = false
  expect((await verifyV2Operators(s, owner, revoked)).operators).toEqual([])
  await expect(
    tokenOperators(async () => [{ ...grant, address: c.registrar }], owner, 26653807n, new Map()),
  ).rejects.toThrow(/历史事件/)
})

function emptyGraph(hash: string) {
  return {
    _meta: {
      deployment: 'QmaQ5MLCKaKpLaJhjkjYf2XaepbhQTKqfCt5YsF6N5hnwo',
      block: { number: 26653797, hash },
      hasIndexingErrors: false,
    },
    operatorApprovals: [],
  }
}

test('Subgraph 校验部署、区块、授权范围和完整性，近期 RPC 与索引交接不改变授权标识', async () => {
  const anchor = { hash, number: 26653797n }
  const row = {
    contract: c.v2,
    owner: { id: owner },
    operator: { id: other },
    approved: true,
    updatedAtBlock: '26653797',
  }
  const data = { ...emptyGraph(hash), operatorApprovals: [row] }
  for (const change of [
    { deployment: 'unknown' },
    { hasIndexingErrors: true },
    { block: { ...data._meta.block, hash: blockHash } },
    { block: { hash, number: 1 } },
  ])
    expect(() =>
      graphState({ ...data, _meta: { ...data._meta, ...change } }, owner, anchor),
    ).toThrow()
  for (const rows of [
    [row, row],
    Array(1000).fill(row),
    [{ ...row, contract: c.registry }],
    [{ ...row, owner: { id: other } }],
    [{ ...row, approved: 'false' }],
    [{ ...row, updatedAtBlock: '26653798' }],
    [{ ...row, operator: null }],
  ])
    expect(() => graphState({ ...data, operatorApprovals: rows }, owner, anchor)).toThrow()
  const grant = {
    ...log,
    address: c.v2,
    blockNumber: toHex(anchor.number),
    topics: [toEventSelector('ApprovalForAll(address,address,bool)'), padHex(owner), padHex(other)],
    data: padHex('0x01'),
  }
  const recent = await tokenOperators(async () => [grant], owner, 26653806n, new Map())
  const indexed = await tokenOperators(
    async () => [],
    owner,
    26653807n,
    graphState(data, owner, anchor),
  )
  expect(indexed).toEqual(recent)
  const revoked = await tokenOperators(
    async () => [{ ...grant, blockNumber: toHex(anchor.number + 1n), data: padHex('0x00') }],
    owner,
    26653807n,
    graphState(data, owner, anchor),
  )
  expect(revoked).toMatchObject({ candidates: [other], operators: [], grants: [] })
  expect(revoked.digest).not.toBe(indexed.digest)
})
// Independent approval witness in the simulated chain.
vi.mock('./publicProvider', () => ({
  queryWorker: vi.fn(async (q) => ('graph' in q ? emptyGraph(q.hash) : [])),
  publicProvider: {},
  alchemyProvider: {},
  hostedApprovals: false,

  alchemyEnabled: false,
  alchemyHistory: false,
}))
// Synthetic contract runtimes are confined to this test module.
vi.mock('./contracts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./contracts')>()
  return {
    ...actual,
    runtimes: Object.fromEntries(
      Object.keys(actual.contracts).map((k) => [k, keccak256('0x1234')]),
    ),
  }
})
function fixture() {
  const now = BigInt(Math.floor(Date.now() / 1000))
  const expiry = now + 300000n
  const mode = {
    holder: owner as string,
    manager: owner as string,
    destination: zeroAddress as Hex,
    textValue: '',
    reverse: 'unrelated.eth',
    changeAddress: false,
    code: '0x1234',
    accountCode: '0x',
    implementationCode: '0x1234',
    changeDelegation: false,
    status: 1,
    base: 1n,
    chain: '0x1',
    reorg: false,
    wrongInput: false,
    missingEvent: false,
    locked: false,
    operator: false,
    legacyGrant: false,
    retainedRoles: 0n,
    changeDuringEstimate: false,
    approveDuringEstimate: false,
    approved: false,
    changedProxy: false,
    childResolver: false,
    finalized: true,
    failBase: false,
    baseValue: '0x' as Hex,
  }
  const tx = migration(name, owner, false, zeroAddress)
  const block = {
    hash: blockHash,
    number: toHex(26653807),
    timestamp: toHex(now),
    baseFeePerGas: '0x1',
  }
  const common = { from: owner, to: tx.to, blockNumber: block.number, blockHash }
  const w: Wallet = {
    id: 'mock',
    name: 'mock',
    account: owner,
    provider: {
      on() {},
      removeListener() {},
      async request({ method, params = [] }) {
        switch (method) {
          case 'eth_accounts':
            return [owner]
          case 'eth_chainId':
            return mode.chain
          case 'eth_getBlockByNumber':
            if (params[0] === 'finalized' && !mode.finalized)
              return { ...block, number: toHex(26653807 - 64) }
            return {
              ...block,
              number: ['latest', 'finalized'].includes(String(params[0]))
                ? block.number
                : params[0],
              hash: mode.reorg && params[0] !== 'latest' ? hash : blockHash,
            }
          case 'eth_getCode':
            if (params[0] === owner) return mode.accountCode
            if (params[0] === c.metamask) return mode.implementationCode
            return params[0] === predicted ? '0x' : mode.code
          case 'eth_getLogs': {
            const filter = params[0] as { address: string; topics: (string | null)[] }
            if ((filter as { toBlock?: string }).toBlock !== block.number) return []
            const topic = filter.topics[0]
            if (topic === toEventSelector('ApprovalForAll(address,address,bool)')) {
              if (
                (filter.address === c.registrar && mode.legacyGrant) ||
                (filter.address === c.v2 && mode.operator)
              )
                return [
                  {
                    ...log,
                    address: filter.address,
                    blockNumber: block.number,
                    topics: [topic, padHex(owner), padHex(other)],
                    data: padHex('0x01'),
                  },
                ]
              return []
            }
            if (topic === parent.topics[0])
              return mode.childResolver && filter.address === c.registry
                ? [
                    {
                      ...log,
                      blockNumber: block.number,
                      topics: [topic, name.node, parent.topics[2]],
                    },
                  ]
                : []
            if (topic !== null || mode.destination === zeroAddress) return []
            return [
              {
                ...log,
                blockNumber: block.number,
                address: c.public2,
                data: padHex(mode.destination),
                topics: [toEventSelector('AddrChanged(bytes32,address)'), name.node],
              },
            ]
          }
          case 'eth_estimateGas':
            if (mode.changeDelegation) mode.accountCode = '0x'
            if (mode.changeDuringEstimate) mode.manager = owner
            if (mode.approveDuringEstimate) mode.approved = true
            if (mode.changeAddress) mode.destination = owner
            return '0x32000'
          case 'eth_getBalance':
            return toHex(10n ** 18n)
          case 'eth_gasPrice':
            return toHex(mode.base)
          case 'eth_getTransactionByHash':
            return {
              ...common,
              hash,
              value: '0x0',
              input: mode.wrongInput ? '0x' : tx.data.toLowerCase(),
            }
          case 'eth_getTransactionReceipt':
            return {
              ...common,
              status: '0x1',
              transactionHash: hash,
              logs: mode.missingEvent
                ? []
                : [
                    {
                      address: c.v2,
                      transactionHash: hash,
                      topics: [
                        toEventSelector('TransferSingle(address,address,address,uint256,uint256)'),
                        padHex(c.receiver),
                        padHex(zeroAddress),
                        padHex(owner),
                      ],
                      data: padHex('0x07') + padHex('0x01').slice(2),
                    },
                  ],
            }
          case 'eth_call': {
            const data = (params[0] as { data: Hex }).data
            if (data.startsWith('0xb7d6ca64')) throw Error('unresolvable reverse target')
            const { functionName: f, args } = decodeFunctionData({ abi, data })
            switch (f) {
              case 'addr':
                if (args[1] === 2147492101n) {
                  if (mode.failBase) throw Error('unavailable')
                  return encodeAbiParameters([{ type: 'bytes' }], [mode.baseValue])
                }
                return args.length === 1
                  ? padHex(mode.destination)
                  : encodeAbiParameters(
                      [{ type: 'bytes' }],
                      [
                        args[1] === 60n && mode.destination !== zeroAddress
                          ? mode.destination
                          : '0x',
                      ],
                    )
              case 'text':
                return encodeAbiParameters(
                  [{ type: 'string' }],
                  [mode.textValue && args[1] === 'description' ? mode.textValue : ''],
                )
              case 'contenthash':
                return encodeAbiParameters([{ type: 'bytes' }], ['0x'])
              case 'recordVersions':
                return padHex('0x00')
              case 'resolveWithGateways': {
                const query = decodeFunctionData({ abi, data: args[1] })
                const result =
                  query.functionName === 'addr'
                    ? padHex(mode.destination)
                    : encodeAbiParameters(parseAbiParameters('string'), [mode.reverse])
                return encodeAbiParameters(parseAbiParameters('bytes,address'), [result, c.public2])
              }
              case 'implementation':
                if (mode.changedProxy) return padHex(other)
                return padHex(
                  (params[0] as { to: string }).to.toLowerCase() === c.universal.toLowerCase()
                    ? c.universalProxy
                    : c.universalV2,
                )
              case 'deployProxy':
              case 'predictProxyAddress':
                return padHex(predicted)
              case 'getState':
                return encodeAbiParameters(
                  parseAbiParameters('uint8,uint64,address,uint256,uint256'),
                  [mode.status, expiry + 5356800n, mode.status === 2 ? owner : zeroAddress, 7n, 7n],
                )
              case 'getResolver':
                return padHex(mode.status === 2 ? zeroAddress : c.fallback)
              case 'resolver':
                if (mode.childResolver && args[0] !== name.node) return padHex(c.public2)
                return padHex(mode.destination === zeroAddress ? zeroAddress : c.public2)
              case 'getApproved':
                return padHex(mode.approved ? other : zeroAddress)
              case 'getSubregistry':
                return padHex(zeroAddress)
              case 'nameExpires':
                return toHex(expiry, { size: 32 })
              case 'owner':
                if (mode.childResolver && args[0] !== name.node) return padHex(zeroAddress)
                return padHex(
                  mode.status === 2 ? c.grave : mode.locked ? c.wrapper : (mode.manager as Hex),
                )
              case 'ownerOf':
                return padHex(
                  mode.status === 2 ? c.grave : mode.locked ? c.wrapper : (mode.holder as Hex),
                )
              case 'getData':
                return encodeAbiParameters(parseAbiParameters('address,uint32,uint64'), [
                  owner,
                  196609,
                  expiry + 7776000n,
                ])
              case 'safeTransferFrom':
                return '0x'
              case 'roles':
                if (args[1] === other) return toHex(mode.retainedRoles, { size: 32 })
                return toHex(0x1110000000000000000000000000000101100000n, { size: 32 })
              case 'isApprovedForAll':
                expect(args).toEqual([owner, other])
                return padHex(
                  (params[0] as { to: string }).to.toLowerCase() === c.registrar
                    ? mode.legacyGrant
                      ? '0x01'
                      : '0x00'
                    : mode.operator
                      ? '0x01'
                      : '0x00',
                )
            }
          }
        }
        throw Error('unexpected ' + method)
      },
    },
  }
  return { w, mode }
}
test('模拟、签名前复查、交易输入以及铸造事件均需匹配', async () => {
  const { w, mode } = fixture()
  const rpc = vi.spyOn(w.provider, 'request')
  const review = await preview(w, name.name, '')
  // One pinned snapshot reads the V1 token owner and V2 slot only once.
  const methods = rpc.mock.calls.flatMap(([{ method, params }]) => {
    if (method !== 'eth_call') return []
    return [decodeFunctionData({ abi, data: (params?.[0] as { data: Hex }).data }).functionName]
  })
  expect(methods.filter((method) => method === 'ownerOf')).toHaveLength(1)
  expect(methods.filter((method) => method === 'getState')).toHaveLength(1)
  expect(request(review)).toMatchObject({
    chainId: '0x1',
    from: owner,
    to: getAddress(c.registrar),
    value: '0x0',
  })
  await expect(preview(w, name.name, '', review)).resolves.toBe(review)
  await expect(preview(w, name.name, '', { ...review, expires: 0 })).rejects.toThrow(/过期/)
  mode.status = 2
  await expect(preview(w, name.name, '', review)).rejects.toThrow(/无需重复/)
  await expect(confirm(w.provider, hash, review.plan)).resolves.toBe('success')
  mode.finalized = false
  await expect(confirm(w.provider, hash.replace('ab', 'AB') as Hex, review.plan)).resolves.toBe(
    'included',
  )
  mode.finalized = true
  mode.missingEvent = true
  await expect(confirm(w.provider, hash, review.plan)).rejects.toThrow(/归属/)
  mode.wrongInput = true
  await expect(confirm(w.provider, hash, review.plan)).rejects.toThrow(/交易与预览/)
})
const predicted = '0x0000000000000000000000000000000000000044'
const delegation = '0xef0100' + c.metamask.slice(2)
test('已有 MetaMask 委托的持有人沿用普通单名称交易，不创建或修改委托', async () => {
  const { w, mode } = fixture()
  mode.accountCode = delegation
  mode.manager = other
  const review = await preview(w, name.name, '')
  expect(review.plan.delegate).toBe(c.metamask)
  expect(review.plan.tx).toEqual(migration(name, owner, false, zeroAddress))
  expect(request(review)).not.toHaveProperty('authorizationList')
  await expect(preview(w, name.name, '', review)).resolves.toBe(review)
  mode.status = 2
  await expect(confirm(w.provider, hash, review.plan)).resolves.toBe('success')
  mode.accountCode = '0x'
  await expect(confirm(w.provider, hash, review.plan)).rejects.toThrow(/委托已变化/)
})
test('阻止任意合约、未知或畸形委托及委托实现代码不一致', async () => {
  const { w, mode } = fixture()
  for (const code of ['0x6000', delegation + '00', '0xef0100' + other.slice(2), '0xef0100']) {
    mode.accountCode = code
    await expect(preview(w, name.name, '')).rejects.toThrow(/合约账户|委托实现/)
  }
  mode.accountCode = delegation
  mode.implementationCode = '0xabcd'
  await expect(preview(w, name.name, '')).rejects.toThrow(/合约版本/)
})
test('账户在预览之后或二次模拟过程中切换委托时停止', async () => {
  const { w, mode } = fixture()
  mode.accountCode = delegation
  const review = await preview(w, name.name, '')
  mode.accountCode = '0x'
  await expect(preview(w, name.name, '', review)).rejects.toThrow(/状态或交易参数/)
  mode.accountCode = delegation
  mode.changeDelegation = true
  await expect(preview(w, name.name, '', review)).rejects.toThrow(/委托已变化/)
})
test.each([other, '0x0000000000000000000000000000000000000033'] as const)(
  '独立管理者升级保留收款地址 %s，地址变化中止提交',
  async (destination) => {
    const { w, mode } = fixture()
    mode.manager = other
    mode.destination = destination
    const info = await inspectName(w.provider, name.name)
    const choice = { mode: 'preserve' as const, info, records: info.records, allowPartial: true }
    const review = await preview(w, name.name, '', undefined, choice)
    expect(review.plan).toMatchObject({
      owner,
      manager: other,
      destination,
      primary: false,
      action: 'prepare',
    })
    expect(review.plan.tx).toEqual(prepareResolver(name, owner, destination).tx)
    mode.reverse = name.name
    await expect(preview(w, name.name, '', review)).rejects.toThrow(/状态或交易参数/)
    mode.reverse = 'unrelated.eth'
    mode.changeAddress = true
    await expect(preview(w, name.name, '', review)).rejects.toThrow(/解析记录已变化/)
  },
)
test('未包装名称保留持有人，独立管理者不获得名称角色或全局授权', async () => {
  const { w, mode } = fixture()
  mode.manager = other
  const review = await preview(w, name.name, '')
  expect(separateManager(review.plan)).toBe(true)
  expect(review.plan.manager).toBe(other)
  expect(review.plan.tx).toEqual(migration(name, owner, false, zeroAddress))
  await expect(preview(w, name.name, '', review)).resolves.toBe(review)
  mode.status = 2
  await expect(confirm(w.provider, hash, review.plan)).resolves.toBe('success')
  mode.operator = true
  await expect(confirm(w.provider, hash, review.plan)).rejects.toThrow(/全局授权/)
  mode.operator = false
  mode.retainedRoles = 1n
  await expect(confirm(w.provider, hash, review.plan)).rejects.toThrow(/原管理者/)
})
test('预览后或模拟过程中管理者变化需要重新确认', async () => {
  const { w, mode } = fixture()
  mode.manager = other
  const review = await preview(w, name.name, '')
  mode.manager = owner
  await expect(preview(w, name.name, '', review)).rejects.toThrow(/状态或交易参数/)
  mode.manager = other
  mode.changeDuringEstimate = true
  await expect(preview(w, name.name, '', review)).rejects.toThrow(/管理者或收款信息/)
})
test('错误链、代码变更、非持有人、包装关系异常、锁定、重组和费用上限均阻止预览', async () => {
  for (const [change, reason] of [
    [{ chain: '0x2' }, /主网/],
    [{ code: '0x10' }, /合约版本/],
    [{ holder: other }, /不是名称持有人/],
    [{ holder: c.wrapper, manager: other }, /NameWrapper/],
    [{ locked: true }, /已锁定/],
    [{ reorg: true }, /区块/],
    [{ childResolver: true }, /子名称或解析记录日志来源不一致/],
    [{ base: 10n ** 15n }, /最高网络费/],
  ] as const) {
    const { w, mode } = fixture()
    Object.assign(mode, change)
    await expect(preview(w, name.name, '')).rejects.toThrow(reason)
  }
})

test('双源一致发现子名称时，即使所有者已清除，仍须检查解析器', async () => {
  const { w, mode } = fixture()
  mode.childResolver = true
  const witness = vi.mocked(queryWorker)
  await witness.withImplementation(
    async (q) => {
      if ('graph' in q) return emptyGraph(q.hash)
      if (!('recent' in q) || q.filter.address !== c.registry) return []
      return [
        {
          ...log,
          blockNumber: q.filter.toBlock,
          topics: [parent.topics[0], name.node, parent.topics[2]],
        },
      ]
    },
    async () => {
      await expect(preview(w, name.name, '')).rejects.toThrow(/子名称仍有所有者或解析器/)
    },
  )
})

test('V1 全局授权及其变化不影响迁移，V2 授权来源冲突时阻断', async () => {
  const { w, mode } = fixture()
  mode.legacyGrant = true
  const rpc = vi.spyOn(w.provider, 'request')
  const review = await preview(w, name.name, '')
  await expect(preview(w, name.name, '', review)).resolves.toBe(review)
  mode.legacyGrant = false
  await expect(preview(w, name.name, '', review)).resolves.toBe(review)
  mode.legacyGrant = true
  mode.operator = true
  await expect(preview(w, name.name, '')).rejects.toThrow(/V2 全局授权/)
  mode.operator = false
  mode.status = 2
  await expect(confirm(w.provider, hash, review.plan)).resolves.toBe('success')
  mode.operator = true
  await expect(confirm(w.provider, hash, review.plan)).rejects.toThrow(/V2 全局授权/)
  expect(
    rpc.mock.calls.some(
      ([{ method, params }]) =>
        method === 'eth_getLogs' &&
        [c.registrar, c.wrapper].includes((params?.[0] as { address: typeof c.registrar }).address),
    ),
  ).toBe(false)
})

test('只读检查与迁移策略分离，保留多记录时按确认清单编码', async () => {
  const { w, mode } = fixture()
  mode.destination = other
  mode.textValue = 'hello ENS'
  const info = await inspectName(w.provider, name.name)
  expect(info.records).toEqual([
    { kind: 'address', coin: 60n, value: other },
    { kind: 'text', key: 'description', value: 'hello ENS' },
  ])
  const records: RecordEntry[] = [
    ...info.records,
    { kind: 'text', key: 'custom.key', value: 'new' },
  ]
  const review = await preview(w, name.name, '', undefined, {
    mode: 'preserve',
    info,
    records,
    allowPartial: true,
  })
  expect(review.plan.records).toEqual(
    records
      .slice()
      .sort((a, b) =>
        a.kind === 'address'
          ? -1
          : b.kind === 'address'
            ? 1
            : a.kind === 'text' && b.kind === 'text'
              ? a.key.localeCompare(b.key)
              : 0,
      ),
  )
  expect(review.plan.tx).toEqual(prepareResolver(name, owner, records).tx)
  mode.textValue = 'changed'
  await expect(preview(w, name.name, '', review)).rejects.toThrow(/解析记录已变化/)
  const discard = await preview(w, name.name, '', undefined, {
    mode: 'discard',
    info,
    records: [],
  })
  expect(discard.plan.records).toEqual([])
  expect(discard.plan.tx).toEqual(migration(name, owner, false, zeroAddress))
})

test('阻止模拟时新增的单名称授权', async () => {
  const { w, mode } = fixture()
  const a = await preview(w, name.name, '')
  mode.approveDuringEstimate = true
  await expect(preview(w, name.name, '', a)).rejects.toThrow(/单独授权/)
})
test('部分保留也重新检查失败及原先为空的链，拒绝空清单、新增零地址和未知代理', async () => {
  const { w, mode } = fixture()
  mode.destination = owner
  mode.failBase = true
  const info = await inspectName(w.provider, name.name)
  expect(info.failed).toContain('address:2147492101')
  const run = (records: RecordEntry[] = info.records) =>
    preview(w, name.name, '', undefined, { mode: 'preserve', info, records, allowPartial: true })
  await expect(run()).rejects.toThrow(/读取失败/)
  mode.failBase = false
  Object.assign(info, await inspectName(w.provider, name.name))
  mode.baseValue = other
  await expect(run()).rejects.toThrow(/解析记录已变化/)
  await expect(run([])).rejects.toThrow(/不能为空/)
  await expect(run([{ kind: 'address', coin: 60n, value: zeroAddress }])).rejects.toThrow(
    /新增零地址/,
  )
  mode.baseValue = '0x'
  mode.changedProxy = true
  await expect(run()).rejects.toThrow(/通用解析器实现/)
})

test('已核实的授权只允许本次显式确认，签名前和回执均复查，原管理者仍受限', async () => {
  const { w, mode } = fixture()
  mode.operator = true
  const witness = vi.mocked(queryWorker)
  witness.mockImplementation(async (q) =>
    'graph' in q
      ? emptyGraph(q.hash)
      : 'recent' in q && q.filter.address === c.v2 && mode.operator
        ? [
            {
              ...log,
              address: c.v2,
              blockNumber: toHex(26653807),
              topics: [
                toEventSelector('ApprovalForAll(address,address,bool)'),
                padHex(owner),
                padHex(other),
              ],
              data: padHex('0x01'),
            },
          ]
        : [],
  )
  try {
    const review = await preview(w, name.name, '')
    expect(review.plan.approvals.operators).toEqual([other])
    expect(() => request(review)).toThrow(/确认 V2/)
    expect(() => request(review, { ...review })).toThrow(/确认 V2/)
    const checked = await preview(w, name.name, '', review)
    expect(request(checked, review)).toMatchObject(migration(name, owner, false, zeroAddress))
    const restored = decodePlan(encodePlan(review.plan))
    expect(restored).not.toHaveProperty('approvals')
    mode.manager = other
    await expect(preview(w, name.name, '')).rejects.toThrow(/原管理者/)
    mode.manager = owner
    mode.operator = false
    await expect(preview(w, name.name, '', review)).rejects.toThrow(/授权已变化/)
    const none = await preview(w, name.name, '')
    expect(none.plan.approvals.operators).toEqual([])
    mode.operator = true
    await expect(preview(w, name.name, '', none)).rejects.toThrow(/授权已变化/)
    mode.status = 2
    await expect(confirm(w.provider, hash, restored)).resolves.toBe('success')
    await expect(confirm(w.provider, hash, { ...restored, grants: undefined })).rejects.toThrow(
      /预览之外/,
    )
    mode.operator = false
    await expect(confirm(w.provider, hash, restored)).resolves.toBe('success')
  } finally {
    witness.mockImplementation(async (q) => ('graph' in q ? emptyGraph(q.hash) : []))
  }
})
