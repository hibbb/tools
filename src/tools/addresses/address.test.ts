import { expect, test } from 'vitest'
import { address, extract } from './address'

const a = '0x5AEDA56215b167893e80B4fE645BA6d5Bab767DE'
const b = '0x0000000000000000000000000000000000000001'
const bad = a.replace('5A', '5a')
test('EIP-55 normalization and reversible bytes32', () => {
  const result = address(a.toLowerCase())
  expect(result.checksum).toBe(a)
  expect(address(result.upper).checksum).toBe(a)
  expect(address(result.padded).checksum).toBe(a)
  expect(address(a).verified).toBe(true)
  expect(() => address(bad)).toThrow(/EIP-55/)
  expect(() => address('0x1' + result.padded.slice(3))).toThrow()
})
test('batch skips invalid checksums and substrings of longer hex', () => {
  expect(extract([a, b, bad, a.toLowerCase(), a + 'f', 'abc' + b].join(','), true)).toEqual({
    count: 2,
    invalid: 1,
    duplicates: 1,
    result: b + '\n' + a,
  })
})
