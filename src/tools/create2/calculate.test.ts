import { expect, test } from 'vitest'
import { zeroAddress } from 'viem'
import { calculate } from './calculate'

test('EIP-1014 examples 0, 1 and 6, and init code hash mode', () => {
  const first = calculate(zeroAddress, '0', '0x00', false)
  expect(first.preimage).toHaveLength(172)
  expect(first.result).toBe('0x4D1A2e2bB4F88F0250f26Ffff098B0b30B26BF38')
  expect(calculate(zeroAddress, '0x00', first.hash, true)).toEqual(first)
  expect(calculate('0xdeadbeef' + '0'.repeat(32), '0', '0x00', false).result).toBe(
    '0xB928f69Bb1D91Cd65274e3c79d8986362984fDA3',
  )
  expect(calculate(zeroAddress, '0', '0x', false).result).toBe(
    '0xE33C0C7F7df4809055C3ebA6c09CFe4BaF1BD9e0',
  )
})
test('reject truncation and ambiguous data', () => {
  for (const salt of ['-1', String(1n << 256n), '0x', '1.0'])
    expect(() => calculate(zeroAddress, salt, '0x', false)).toThrow()
  expect(() => calculate(zeroAddress, '0', '0xa', false)).toThrow()
  expect(() => calculate(zeroAddress, '0', '0x00', true)).toThrow()
  expect(() => calculate('0x' + '0'.repeat(64), '0', '0x00', false)).toThrow()
})
