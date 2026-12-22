import { test, expect, vi } from 'vitest'
import {
  type Hex,
  decodeFunctionData,
  encodeAbiParameters,
  keccak256,
  padHex,
  stringToHex,
  toEventSelector,
  toHex,
  zeroAddress,
} from 'viem'
import {
  canonicalRecords,
  exportRecords,
  importRecords,
  identity,
  contracts as c,
  prepareResolver,
  abi,
  type RecordEntry,
} from './contracts'
import {
  discoverSelectors,
  readEntry,
  readEntries,
  ethDestination,
  defaultCoin,
  effectiveAddress,
  verifyRecords,
} from './records'
import type { Snapshot } from './node'

const name = identity('example.eth'),
  owner = '0x0000000000000000000000000000000000000011'
const rows: RecordEntry[] = [
  { kind: 'address', coin: 60n, value: owner },
  { kind: 'address', coin: defaultCoin, value: '0x0000000000000000000000000000000000000022' },
  { kind: 'address', coin: 501n, value: padHex('0xab') },
  { kind: 'text', key: 'custom.键', value: ' 原始文字 🌏 ' },
  { kind: 'contenthash', value: ('0xe30101701220' + 'ab'.repeat(32)) as `0x${string}` },
]
test('记录清单保持原始字节和 Unicode，顺序确定，拒绝精度损失及重复键', () => {
  const canonical = canonicalRecords(rows)
  expect(importRecords(exportRecords(rows))).toEqual(canonical)
  expect(prepareResolver(name, owner, rows)).toEqual(
    prepareResolver(name, owner, rows.slice().reverse()),
  )
  expect(() =>
    importRecords('[{"kind":"address","coin":9007199254740993,"value":"0xab"}]'),
  ).toThrow(/coin type/)
  expect(() => canonicalRecords([...rows, rows[0]!])).toThrow(/重复/)
  expect(() => canonicalRecords([{ kind: 'address', coin: 501n, value: '0x12' }])).toThrow(/Solana/)
  expect(() => canonicalRecords([{ kind: 'address', coin: 0n, value: owner }])).toThrow(/Bitcoin/)
  expect(ethDestination([{ kind: 'address', coin: defaultCoin, value: owner }])).toBe(owner)
  expect(
    ethDestination([
      { kind: 'address', coin: 60n, value: zeroAddress },
      { kind: 'address', coin: defaultCoin, value: owner },
    ]),
  ).toBe(zeroAddress)
  const outer = decodeFunctionData({ abi, data: prepareResolver(name, owner, rows).tx.data })
  expect(outer.functionName).toBe('deployProxy')
  if (outer.functionName === 'deployProxy') {
    const init = decodeFunctionData({ abi, data: outer.args[2] })
    if (init.functionName !== 'initialize') throw Error()
    expect(init.args[1].map((data) => decodeFunctionData({ abi, data }).functionName)).toEqual([
      'setAddress',
      'setAddress',
      'setAddress',
      'setContenthash',
      'setText',
    ])
  }
})
test('显式 EVM 地址缺失时不重复复制默认回退地址', async () => {
  const rpc = vi.fn()
  const client = { readContract: vi.fn().mockResolvedValue(false) }
  const s = { rpc, client, call: () => ({}) } as unknown as Snapshot
  await expect(
    readEntry(s, name, c.public3, { kind: 'address', coin: 60n }),
  ).resolves.toBeUndefined()
  expect(rpc).not.toHaveBeenCalled()
})
test('文本值 0x 与空字节有不同语义，迁移时保留原文', async () => {
  const rpc = vi.fn().mockResolvedValue(encodeAbiParameters([{ type: 'string' }], ['0x']))
  const s = { rpc, block: { tag: '0x1' } } as unknown as Snapshot
  const selector = { kind: 'text', key: 'custom' } as const
  await expect(readEntry(s, name, c.public2, selector)).resolves.toEqual({
    ...selector,
    value: '0x',
  })
})
test('从旧、新 TextChanged 发现键并处理 VersionChanged 清空', async () => {
  const event = (signature: string, data: `0x${string}`, i: number, key?: string) => ({
    address: c.public2,
    topics: [toEventSelector(signature), name.node, ...(key ? [keccak256(stringToHex(key))] : [])],
    data,
    blockNumber: toHex(26653800),
    logIndex: toHex(i),
    transactionHash: padHex('0xab'),
    removed: false,
  })
  const logs = [
    event(
      'TextChanged(bytes32,string,string)',
      encodeAbiParameters([{ type: 'string' }], ['deleted']),
      0,
      'deleted',
    ),
    event('VersionChanged(bytes32,uint64)', encodeAbiParameters([{ type: 'uint64' }], [1n]), 1),
    event(
      'TextChanged(bytes32,string,string,string)',
      encodeAbiParameters([{ type: 'string' }, { type: 'string' }], ['arbitrary', 'value']),
      2,
      'arbitrary',
    ),
  ]
  const s = {
    block: { tag: toHex(26653807), number: 26653807n },
    client: { readContract: vi.fn().mockResolvedValue(1n) },
    call: () => ({}),
  } as unknown as Snapshot
  expect(await discoverSelectors(s, name, c.public2, async () => logs)).toEqual({
    selectors: [{ kind: 'text', key: 'arbitrary' }],
    unsupported: [],
  })
})

test('拒绝 EIP-55 拼写错误、跨字段的孤立代理字符及链上非法 UTF-8', async () => {
  expect(() =>
    canonicalRecords([
      { kind: 'address', coin: 60n, value: '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d358' },
    ]),
  ).toThrow(/大小写/)
  expect(() => canonicalRecords([{ kind: 'text', key: 'name\ud83d', value: '\ude00abc' }])).toThrow(
    /文本/,
  )
  const s = {
    rpc: async () => encodeAbiParameters([{ type: 'bytes' }], ['0xff']),
  } as unknown as Snapshot
  await expect(
    readEntry(s, name, c.public2, { kind: 'text', key: 'description' }),
  ).rejects.toThrow()
})
test('默认 EVM 回退需验证真实地址和显式存储状态', async () => {
  const fallback: RecordEntry[] = [{ kind: 'address', coin: defaultCoin, value: owner }]
  expect(effectiveAddress(fallback, 60n)).toEqual({ value: owner, inherited: true })
  expect(effectiveAddress(fallback, 60n, false).value).toBeUndefined()
  const rpc = vi
    .fn()
    .mockResolvedValueOnce(encodeAbiParameters([{ type: 'bytes' }], [owner]))
    .mockResolvedValueOnce(padHex('0x01'))
  const s = { client: { readContract: rpc }, call: () => ({}) } as unknown as Snapshot
  await expect(verifyRecords(s, name, owner, fallback, [60n])).rejects.toThrow(/回退/)
  rpc.mockResolvedValueOnce([encodeAbiParameters([{ type: 'bytes' }], [zeroAddress]), owner])
  await expect(verifyRecords(s, name, owner, fallback, [60n], true)).rejects.toThrow(/实际地址/)
})
test('禁止 P2A、无效 Taproot 公钥、未知见证版本和非规范脚本进入迁移', async () => {
  for (const value of [
    '0x51024e73',
    '0x5120' + 'ff'.repeat(32),
    '0x5202751e',
    '0x0014aa',
  ] as Hex[]) {
    const record = { kind: 'address', coin: 0n, value } as const
    expect(() => canonicalRecords([record])).toThrow(/Bitcoin/)
    expect(() => importRecords(JSON.stringify([{ ...record, coin: '0' }]))).toThrow(/Bitcoin/)
    expect(() => prepareResolver(name, owner, [record])).toThrow(/Bitcoin/)
    const rpc = async () => encodeAbiParameters([{ type: 'bytes' }], [value])
    const result = await readEntries(
      { rpc, block: { tag: '0x1' } } as unknown as Snapshot,
      name,
      c.public2,
      [record],
    )
    expect(result.records).toHaveLength(0)
    expect(result.failed[0]).toContain(value)
  }
})
test('五类 Bitcoin 收款脚本从源记录到部署交易逐字节保持一致', async () => {
  for (const value of [
    '0x76a91462e907b15cbf27d5425399ebf6f0fb50ebb88f1888ac',
    '0xa91462e907b15cbf27d5425399ebf6f0fb50ebb88f1887',
    '0x0014751e76e8199196d454941c45d1b3a323f1433bd6',
    '0x00201863143c14c5166804bd19203356da136c985678cd4d27a1b8c6329604903262',
    '0x512079be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798',
  ] as const) {
    const rpc = async () => encodeAbiParameters([{ type: 'bytes' }], [value])
    const selector = { kind: 'address', coin: 0n } as const
    const { records } = await readEntries(
      { rpc, block: { tag: '0x1' } } as unknown as Snapshot,
      name,
      c.public2,
      [selector],
    )
    const restored = importRecords(exportRecords(records))
    expect(restored).toEqual([{ ...selector, value }])
    const deploy = decodeFunctionData({ abi, data: prepareResolver(name, owner, restored).tx.data })
    if (deploy.functionName !== 'deployProxy') throw Error()
    const init = decodeFunctionData({ abi, data: deploy.args[2] })
    if (init.functionName !== 'initialize') throw Error()
    const write = decodeFunctionData({ abi, data: init.args[1][0]! })
    expect(write.functionName).toBe('setAddress')
    expect(write.args.slice(1)).toEqual([0n, value])
  }
})
test('拒绝 JSON 转义后超出恢复上限的清单', () => {
  expect(() =>
    exportRecords(
      ['a', 'b', 'c'].map((key) => ({ kind: 'text', key, value: '\u0000'.repeat(6000) })),
    ),
  ).toThrow(/过大/)
})
