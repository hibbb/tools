import { expect, test } from 'vitest'
import { digest, toBytes, newHashes } from './digest'

test('abc vectors across encodings and chunks', () => {
  const expected = [
    '0x4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45',
    '0xba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    '0x3a985da74fe225b2045c172d6bd390bd855f086e3e9d525b46bfe24511431532',
    '0x8eb208f7e05d987a9b044a8e98c6b087f15a0bfc',
  ]
  for (const [mode, raw] of [
    ['utf8', 'abc'],
    ['hex', '0x616263'],
    ['bytes', '97, 98 99'],
  ] as const)
    expect(digest(toBytes(mode, raw))).toEqual(expected)
  const state = newHashes()
  state.update(toBytes('utf8', 'ab'))
  state.update(toBytes('hex', '63'))
  expect(state.finish()).toEqual(expected)
})
test('empty hash, zero bytes, spaces and invalid input', () => {
  expect(digest(toBytes('hex', '0x'))[0]).toBe(
    '0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470',
  )
  expect([...toBytes('hex', '000f')]).toEqual([0, 15])
  expect([...toBytes('utf8', ' \n')]).toEqual([32, 10])
  for (const raw of ['1,,2', '-1', '256', '0x10']) expect(() => toBytes('bytes', raw)).toThrow()
  expect(() => toBytes('utf8', '\ud800')).toThrow()
  expect(() => toBytes('hex', 'abc')).toThrow()
})
