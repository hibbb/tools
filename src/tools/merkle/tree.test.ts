import { expect, test } from 'vitest'
import { build, verify } from './tree'
const rows = [1, 2, 3, 4, 5].map((i) => '0x' + String(i).padStart(40, '0') + ', ' + i * 100)
test('matches independent @openzeppelin/merkle-tree 1.0.8 vectors for odd leaf counts', () => {
  const tree = build(rows.join('\n'), 'amount')
  expect(tree.root).toBe('0xe666286b361e93fbeb9053af98fdee178b813e6d21693fcbadc6391b463c29a8')
  expect(tree.entries[0]?.proof).toEqual([
    '0x1af08557ea6a5ef48ce4a94635532ab512630f8c7989a256979c786ef043640d',
    '0xe692ca1fcaa854f041ba94bdd25d262287a0fc7df7d5850527f7f3f988bcfcac',
    '0xab566a38079078a66defb22d5004a27e7a15016421d42645dbe10dbdb550b9e9',
  ])
  expect(build(rows.slice(0, 3).join('\n'), 'amount').root).toBe(
    '0x8a85cf898ab62a50cffef6e365a3c0ddf4e6039d82c7d713d7a4a03e09a1288f',
  )
  expect(build([...rows].reverse().join('\n'), 'amount').root).toBe(tree.root)
  for (const entry of tree.entries) {
    expect(verify(tree.root, entry.hash, JSON.stringify(entry.proof)).ok).toBe(true)
    expect(verify(tree.root, entry.hash, JSON.stringify([tree.root])).ok).toBe(false)
  }
})
test('raw single leaf, invalid proofs, duplicate entries and overflow', () => {
  const hash = '0x' + 'cd'.repeat(32)
  expect(build(hash, 'raw').root).toBe(hash)
  expect(verify(hash, hash, '[]').ok).toBe(true)
  for (const proof of ['null', '["0x1234"]', '{}', '[0]'])
    expect(() => verify(hash, hash, proof)).toThrow()
  expect(() => build(rows[0] + '\n' + rows[0], 'amount')).toThrow(/重复/)
  expect(() => build('0x' + 'a'.repeat(40) + ',' + String(1n << 256n), 'amount')).toThrow()
})
