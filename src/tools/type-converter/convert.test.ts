import { it, expect } from 'vitest'
import { convert } from './convert'

it('distinguishes text, uint256 and fixed bytes', () => {
  expect(convert('42', 'utf8', 'hex').value).toBe('0x3432')
  expect(convert('42', 'decimal', 'hex').value).toBe('0x2a')
  expect(convert('42', 'decimal', 'uint256').value).toBe('0x' + '00'.repeat(31) + '2a')
  expect(convert('42', 'utf8', 'bytes32').value).toBe('0x3432' + '00'.repeat(30))
  expect(convert('0x2A', 'hex', 'bytes32').value).toBe('0x2a' + '00'.repeat(31))
  expect(convert('00', 'decimal', 'hex').value).toBe('0x00')
})
it.each(['9007199254740993', String(2n ** 256n - 1n), '0'])('round trips %s', (n) => {
  const encoded = convert(n, 'decimal', 'uint256').value
  expect(convert(encoded, 'bytes32', 'decimal').value).toBe(n)
})
it.each(['你好', '🚀', 'A\0B\0', '\uFEFFA', ' 42\n'])(
  'preserves Unicode and control characters %j',
  (text) => {
    expect(convert(convert(text, 'utf8', 'hex').value, 'hex', 'utf8').value).toBe(text)
  },
)
it('only strips trailing zero bytes on request', () => {
  expect(convert('41004200', 'hex', 'ascii', true).value).toBe('A\0B')
  expect(convert('0x', 'hex', 'utf8').value).toBe('')
  expect(convert('🚀'.repeat(8), 'utf8', 'bytes32').size).toBe(32)
})
it.each(['-1', '1e6', '4.2', '0x2a', String(2n ** 256n)])('rejects %s', (s) =>
  expect(() => convert(s, 'decimal', 'hex')).toThrow(),
)
it('enforces strict lengths, encoding and syntax', () => {
  for (const hex of ['0xabc', '0xGG', 'ff', 'c0af', '00 11'])
    expect(() => convert(hex, 'hex', 'utf8')).toThrow()
  expect(() => convert('0x', 'hex', 'decimal')).toThrow()
  expect(() => convert('A', 'bytes32', 'hex')).toThrow()
  expect(() => convert('aa', 'bytes32', 'hex')).toThrow()
  expect(() => convert('🚀'.repeat(9), 'utf8', 'bytes32')).toThrow()
  expect(() => convert('X'.repeat(65537), 'ascii', 'hex')).toThrow()
  expect(() => convert('é', 'ascii', 'hex')).toThrow()
  expect(() => convert('\ud800', 'utf8', 'hex')).toThrow()
})
