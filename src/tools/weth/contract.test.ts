import { describe, expect, it } from 'vitest'
import { getAddress, formatEther, toHex, keccak256 } from 'viem'
import { amountOf, receiptStatus, balanceData, checkCode, transaction, WETH } from './contract'

const account = '0x1111111111111111111111111111111111111111'
const hash = keccak256('0x1234')
describe('WETH9', () => {
  it('fixes network, contract, value and calldata', () => {
    expect(WETH).toBe(getAddress('0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2'))
    expect(transaction(account, 'wrap', 42n)).toEqual({
      from: account,
      chainId: '0x1',
      to: WETH,
      value: '0x2a',
      data: '0xd0e30db0',
    })
    expect(transaction(account, 'unwrap', 42n)).toEqual({
      from: account,
      chainId: '0x1',
      to: WETH,
      value: '0x0',
      data: '0x2e1a7d4d' + '0'.repeat(62) + '2a',
    })
    expect(balanceData(account)).toBe('0x70a08231' + '0'.repeat(24) + account.slice(2))
    expect(() => checkCode('0x' + '01'.repeat(3124))).toThrow()
  })
  it('preserves 1 wei and uint256 limits', () => {
    expect(amountOf('0.000000000000000001')).toBe(1n)
    expect(amountOf(formatEther(2n ** 256n - 1n))).toBe(2n ** 256n - 1n)
    expect(amountOf(formatEther(2n ** 256n))).toBeUndefined()
  })
  it.each([
    '',
    '0',
    '0.00',
    '-1',
    '+1',
    '00.2',
    '1e4',
    ' 1',
    '1.',
    '0.0000000000000000001',
    '1,000',
    '1.2.3',
  ])('rejects %j', (s) => expect(amountOf(s)).toBeUndefined())
  it('checks receipt direction, sender, event source, status and amount', () => {
    const log = {
      address: WETH,
      topics: [keccak256(toHex('Deposit(address,uint256)')), toHex(BigInt(account), { size: 32 })],
      data: toHex(1n, { size: 32 }),
    }
    const receipt = {
      blockNumber: '0x2',
      blockHash: keccak256('0x5678'),
      from: account,
      to: WETH,
      status: '0x1',
      transactionHash: hash,
      logs: [log],
    }
    const status = (r: unknown) => receiptStatus(r, hash, account, 'wrap', 1n)
    expect(status(receipt)).toBe('success')
    expect(status(null)).toBe('pending')
    expect(status({ ...receipt, status: '0x0' })).toBe('failed')
    for (const change of [
      { blockNumber: undefined },
      { blockNumber: '0x0' },
      { blockHash: undefined },
      { blockHash: '0x12', status: '0x0' },
      { blockHash: '0x' + '0'.repeat(64) },
      { logs: [] },
      { from: WETH },
      { to: account },
      { transactionHash: '0x12' },
      { logs: [{ ...log, address: account }] },
      { logs: [{ ...log, removed: true }] },
    ])
      expect(status({ ...receipt, ...change })).toBe('unknown')
    expect(receiptStatus(receipt, hash, account, 'unwrap', 1n)).toBe('unknown')
    expect(receiptStatus(receipt, hash, account, 'wrap', 2n)).toBe('unknown')
  })
})
