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
