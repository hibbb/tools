import { concatHex, encodeAbiParameters, keccak256, type Hex } from 'viem'
import { account, word } from '../../chain/inputs'

export type Mode = 'address' | 'amount' | 'raw'
export function leaf(value: string, mode: Mode) {
  if (mode === 'raw') return word(value)
  const row = value.trim().split(/\s*,\s*|\s+/)
  if (row.length !== (mode === 'amount' ? 2 : 1)) throw Error('每行请按所选格式填写一个叶子。')
  const owner = account(row[0]!)
  let encoded: Hex
  if (mode === 'amount') {
    const n = row[1]!
    if (!/^\d{1,78}$/.test(n) || BigInt(n) >= 1n << 256n)
      throw Error('数量应为 uint256 范围内的十进制整数。')
    encoded = encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [owner, BigInt(n)])
  } else encoded = encodeAbiParameters([{ type: 'address' }], [owner])
  return keccak256(keccak256(encoded))
}
function pair(a: Hex, b: Hex) {
  return keccak256(concatHex(a < b ? [a, b] : [b, a]))
}

export function build(input: string, mode: Mode) {
  if (input.length > 160000) throw Error('输入过长，请缩短到 160,000 字符以内。')
  const seen = new Set<Hex>()
  const entries: { value: string; hash: Hex; proof: Hex[] }[] = []
  for (const [i, line] of input.split(/\r?\n/).entries()) {
    const value = line.trim()
    if (!value) continue
    if (entries.length >= 1024) throw Error('每次最多 1,024 个叶子。')
    try {
      const hash = leaf(value, mode)
      if (seen.has(hash)) throw Error('叶子重复，请核对。')
      seen.add(hash)
      entries.push({ value, hash, proof: [] })
    } catch (e) {
      throw Error(`第 ${i + 1} 行 · ${(e as Error).message}`)
    }
  }
  if (!entries.length) throw Error('请先填写叶子。')
  // OpenZeppelin complete binary tree: place sorted leaves from the end of the heap.
  const sorted = [...entries].sort((a, b) => (a.hash < b.hash ? -1 : 1))
  const nodes = new Array<Hex>(2 * entries.length - 1)
  sorted.forEach(({ hash }, i) => (nodes[nodes.length - 1 - i] = hash))
  for (let i = entries.length - 2; i >= 0; i--)
    nodes[i] = pair(nodes[i * 2 + 1]!, nodes[i * 2 + 2]!)
  sorted.forEach((entry, i) => {
    for (let j = nodes.length - 1 - i; j > 0; j = Math.floor((j - 1) / 2))
      entry.proof.push(nodes[j % 2 ? j + 1 : j - 1]!)
  })
  return { mode, root: nodes[0]!, entries }
}
export function verify(root: string, hash: string, proof: string) {
  if (proof.length > 10000) throw Error('证明过长。')
  let list: unknown
  try {
    list = JSON.parse(proof)
  } catch {
    throw Error('Proof 须为 JSON 数组。')
  }
  if (!Array.isArray(list) || list.length > 64 || !list.every((v) => typeof v === 'string'))
    throw Error('Proof 须为不超过 64 项的 bytes32 数组。')
  const calculated = list.map(word).reduce(pair, word(hash))
  return { calculated, ok: word(root) === calculated }
}
