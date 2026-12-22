import { expect, test } from 'vitest'
import { decodeAddress, extractBitcoin, fromScript, networks, lookup } from './bitcoin'

// ENSIP-9 Base58Check examples and BIP-350 native witness test vectors.
const vectors = [
  [
    '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa',
    'P2PKH',
    '76a91462e907b15cbf27d5425399ebf6f0fb50ebb88f1888ac',
  ],
  ['3Ai1JZ8pdJb2ksieUV8FsxSNVJCpoPi8W6', 'P2SH', 'a91462e907b15cbf27d5425399ebf6f0fb50ebb88f1887'],
  [
    'BC1QW508D6QEJXTDG4Y5R3ZARVARY0C5XW7KV8F3T4',
    'P2WPKH',
    '0014751e76e8199196d454941c45d1b3a323f1433bd6',
  ],
  [
    'tb1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3q0sl5k7',
    'P2WSH',
    '00201863143c14c5166804bd19203356da136c985678cd4d27a1b8c6329604903262',
  ],
  [
    'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0',
    'P2TR',
    '512079be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798',
  ],
] as const
test.each(vectors)('Bitcoin %s ↔ scriptPubKey', (input, type, script) => {
  const network = input.startsWith('tb') ? networks[1] : networks[0]
  const row = decodeAddress(input)
  expect(row).toMatchObject({
    type,
    network,
    script: '0x' + script,
    address: input.startsWith('BC') ? input.toLowerCase() : input,
  })
  expect(fromScript('0X' + script.toUpperCase(), network)).toEqual(row)
  for (const n of networks) {
    const converted = fromScript(script, n)
    expect(converted.network).toBe(n)
    expect(decodeAddress(converted.address)).toEqual(converted)
    expect(converted.script).toBe(row.script)
  }
})
test('reject invalid checksum, mixed case, unsupported versions and nonstandard scripts', () => {
  for (const value of [
    vectors[0][0].toLowerCase(),
    vectors[2][0].replace('BC', 'bc'),
    'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqh2y7hd',
    'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kemeawh',
    'BC1SW50QGDZ25J',
    'bc1pw5dgrnzv',
    'bitcoin:' + vectors[0][0],
  ])
    expect(() => decodeAddress(value)).toThrow()
  for (const script of [
    '',
    '6a',
    '5120' + 'ff'.repeat(32),
    '0114' + '00'.repeat(20),
    '0014' + '00'.repeat(21),
    vectors[0][2] + '00',
    '004c14' + '11'.repeat(20),
    '5120' + 'zz'.repeat(32),
  ])
    expect(() => fromScript(script, networks[0])).toThrow()
})
test('batch canonicalization, boundaries, ordering and limits', () => {
  const [[a], [b], [c], [d]] = vectors
  const result = extractBitcoin(
    [b, a, c, c.toLowerCase(), d, a.toLowerCase(), 'abc' + b, c + 'abc1234567890'.repeat(5)].join(
      ', ',
    ),
    true,
  )
  expect(result).toMatchObject({
    count: 4,
    invalid: 1,
    duplicates: 1,
    groups: [{ result: [a, b, c.toLowerCase()].join('\n') }, { result: d }],
  })
  expect(extractBitcoin(b + ' ' + a, false).groups[0]?.result).toBe(b + '\n' + a)
  expect(() => extractBitcoin('a'.repeat(250001), false)).toThrow()
  expect(() => extractBitcoin((a + ' ').repeat(1001), false)).toThrow()
})

test('script input requires a network and is not accepted in address comparisons', () => {
  for (const [address, , script] of vectors) {
    expect(lookup(script, undefined, true)).toEqual({ script: true })
    expect(lookup('0x' + script, undefined, true)).toEqual({ script: true })
    expect(lookup(script).error).toBeTruthy()
    expect(lookup(address, networks[1], true).data).toEqual(decodeAddress(address))
  }
  expect(lookup('0x5120ff', undefined, true).error).toBeTruthy()
})
