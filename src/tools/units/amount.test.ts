import { expect, test } from 'vitest'
import { gasFee, parseAmount, showAmount, precision, uintMax, groupNumber } from './amount'

test('Wei, Gwei, ETH and hex preserve all 256 bits', () => {
  expect(parseAmount('1.000000000000000001', 18)).toBe(1000000000000000001n)
  expect(showAmount(1n, 9)).toBe('0.000000001')
  expect(parseAmount('0x0de0b6b3a7640000', 'hex')).toBe(10n ** 18n)
  for (const scale of [0, 6, 8, 18, 255, 'hex'] as const)
    expect(parseAmount(showAmount(uintMax, scale), scale)).toBe(uintMax)
  expect(groupNumber('1000000000.123456')).toBe('1,000,000,000.123456')
})
test('refuses overflow, partial parsing and rounding', () => {
  for (const raw of ['-1', '1e5', '1.0000001', '1,000', '.', String(uintMax + 1n)])
    expect(() => parseAmount(raw, 6)).toThrow()
  expect(() => precision('256')).toThrow()
  expect(() => parseAmount('0x', 'hex')).toThrow()
  expect(() => gasFee(String(uintMax), '1')).toThrow()
  expect(gasFee('21000', '1.000000001')).toBe(21000000021000n)
})
