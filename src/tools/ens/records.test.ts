import { addChain, emptyRecords } from './records'
import { test, expect } from 'vitest'
import {
  encodeAbiParameters,
  encodeFunctionResult,
  multicall3Abi,
  zeroAddress,
  toHex,
  type Hex,
} from 'viem'
import { namehash } from 'viem/ens'
import { walletRecords } from './walletRecords'
import { readProfile } from './resolvio'

const address = '0x1111111111111111111111111111111111111111'
const name = 'example.eth'
const entry = { chain: 'eth', coin: 60, exists: true, value: address }
const profile = {
  name,
  addresses: [entry, { ...entry, chain: 'base', coin: 2147492101 }],
  texts: [
    { key: 'avatar', exists: false },
    { key: 'url', exists: true, value: 'https://example.com' },
  ],
  contenthash: { exists: true, value: 'ipfs://example' },
}
test('Resolvio 正查校验名称与记录，反查核对资料中的地址', () => {
  const result = readProfile(profile, 'EXAMPLE.eth')
  expect(result).toMatchObject({
    name,
    address,
    hash: namehash(name),
    addresses: [{ label: 'Base', value: address }],
    texts: [{ label: 'url', value: 'https://example.com' }],
    content: 'ipfs://example',
  })
  const reverse = { address, name, hasReverseRecord: true, profile }
  expect(readProfile(reverse, address).reverse).toBe(true)
  expect(() => readProfile({ ...reverse, name: 'wrong.eth' }, address)).toThrow()
  expect(() => readProfile({ ...reverse, hasReverseRecord: false }, address)).toThrow()
  expect(() =>
    readProfile({ ...reverse, profile: { ...profile, addresses: [] } }, address),
  ).toThrow()
  expect(() => readProfile(profile, 'wrong.eth')).toThrow()
  expect(() => readProfile({ ...profile, addresses: [entry, entry] }, name)).toThrow()
  expect(() =>
    readProfile({ ...profile, addresses: [{ ...entry, value: zeroAddress }] }, name),
  ).toThrow()
})
test('只有文本记录也能显示，拒绝无效或超长的内容', () => {
  const result = readProfile(
    {
      ...profile,
      addresses: [],
      texts: [
        ...profile.texts,
        { key: 'name', exists: true, value: '\u202ex' },
        { key: 'email', exists: true, value: 'x'.repeat(8193) },
      ],
    },
    name,
  )
  expect(result.address).toBeUndefined()
  expect(result.failed).toBe(2)
  expect(result.texts).toHaveLength(1)
})
test('钱包附加记录在指定区块聚合查询，部分失败不影响其他项', async () => {
  const answer = (value: Hex) => ({
    success: true,
    returnData: encodeAbiParameters([{ type: 'bytes' }, { type: 'address' }], [value, address]),
  })
  const replies = Array.from({ length: 20 }, () => answer('0x'))
  replies[0] = answer(encodeAbiParameters([{ type: 'string' }], ['https://example.com/avatar']))
  replies[1] = { success: false, returnData: '0x' }
  replies[12] = answer(encodeAbiParameters([{ type: 'bytes' }], [address]))
  replies[19] = answer(encodeAbiParameters([{ type: 'bytes' }], [toHex('test')]))
  const data = encodeFunctionResult({
    abi: multicall3Abi,
    functionName: 'aggregate3',
    result: replies,
  })
  let tag
  const details = await walletRecords(
    async (_, params) => {
      tag = params?.[1]
      return data
    },
    '0x123',
    name,
    namehash(name),
  )
  expect(tag).toBe('0x123')
  expect(details).toMatchObject({
    failed: 1,
    resolver: address,
    texts: [{ label: 'avatar', value: 'https://example.com/avatar' }],
    addresses: [{ label: 'Base', value: address }],
    content: toHex('test'),
  })
})

test('网络标识冲突和无效地址不会混入可复制的附加记录', () => {
  const addresses = [
    entry,
    { ...entry, chain: 'op', coin: 2147492101 },
    { ...entry, chain: 'op', coin: 2147483658 },
    { ...entry, chain: 'btc', coin: 0, value: 'not a bitcoin address' },
    { ...entry, chain: 'sol', coin: 501, value: '1'.repeat(31) },
  ]
  expect(readProfile({ ...profile, addresses }, name)).toMatchObject({
    failed: 3,
    address,
    addresses: [{ label: 'Optimism', value: address }],
  })
})

test('Bitcoin 主网 Base58Check、Bech32、Bech32m 和 Solana 地址格式', () => {
  const sol = {
    ...entry,
    chain: 'sol',
    coin: 501,
    value: 'So11111111111111111111111111111111111111112',
  }
  for (const value of [
    '1BoatSLRHtKNngkdXEeobR76b53LETtpyT',
    'bc1q9g4z52329g4z52329g4z52329g4z52329g4z52329g4z52329g4q26gexc',
    'bc1p9g4z52329g4z52329g4z52329g4z52329g4z52329g4z52329g4qqdgs7y',
  ]) {
    const btc = { ...entry, chain: 'btc', coin: 0, value }
    expect(readProfile({ ...profile, addresses: [btc, sol] }, name).addresses).toEqual([
      { label: 'Bitcoin', value },
      { label: 'Solana', value: sol.value },
    ])
    expect(
      readProfile(
        { ...profile, addresses: [{ ...btc, value: value.slice(0, -1) + 'x' }, sol] },
        name,
      ).failed,
    ).toBe(1)
  }
})
test('非收款脚本和异常长度不作为有效附加地址', () => {
  const result = emptyRecords()
  addChain(result, 0, '0x51024e73', true)
  addChain(result, 501, '0x12', true)
  expect(result.failed).toBe(2)
  expect(result.addresses.every((r) => r.unverified)).toBe(true)
  const btc = { ...entry, coin: 0, chain: 'btc', value: 'bc1pfeessrawgf' }
  expect(readProfile({ ...profile, addresses: [entry, btc] }, name).failed).toBe(1)
})
