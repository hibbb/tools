import { expect, test } from 'vitest'
import { definitions, encode, decode } from './codec'

test('ERC-20 selector, calldata and event topic', () => {
  const fn = definitions('function', 'transfer(address to, uint amount)')[0]!
  expect(fn.signature).toBe('transfer(address,uint256)')
  const args = ['0x' + '0'.repeat(39) + '1', '42']
  const data = '0xa9059cbb' + '1'.padStart(64, '0') + '2a'.padStart(64, '0')
  expect(encode(fn, JSON.stringify(args)).calldata).toBe(data)
  expect(JSON.parse(decode(fn, data))).toEqual(args)
  expect(() => decode(fn, '0x00000000' + data.slice(10))).toThrow(/选择器/)
  expect(() => decode(fn, data + '00')).toThrow()
  expect(
    definitions('event', 'Transfer(address indexed from, address indexed to, uint256 value)')[0]
      ?.selector,
  ).toBe('0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef')
})
test('empty parameters and overloaded JSON ABI with nested tuple arrays', () => {
  const abi = [
    { type: 'function', name: 'f', inputs: [] },
    {
      type: 'function',
      name: 'f',
      inputs: [
        {
          type: 'tuple[]',
          components: [
            { name: 'a', type: 'uint[]' },
            { name: 'b', type: 'string' },
          ],
        },
      ],
    },
  ]
  const defs = definitions('json', JSON.stringify({ abi }))
  expect(defs[1]?.signature).toBe('f((uint256[],string)[])')
  expect(decode(defs[0]!, encode(defs[0]!, '[]').calldata!)).toBe('[]')
  const vals = [[[['9007199254740993', '0'], '你好']]]
  const output = encode(defs[1]!, JSON.stringify(vals))
  expect(output.packed).toBeUndefined()
  expect(JSON.parse(decode(defs[1]!, output.calldata!))).toEqual(vals)
  expect(definitions('function', 'f((uint256[],string)[])')[0]?.selector).toEqual(defs[1]?.selector)
})
test('packed negative integers and bytes, and strict input checks', () => {
  const def = definitions('params', 'int16, bytes1, uint16, string')[0]!
  expect(encode(def, '[-1,"0x42",3,"Hello, world!"]').packed).toBe(
    '0xffff42000348656c6c6f2c20776f726c6421',
  )
  for (const [type, text] of [
    ['int8', '[128]'],
    ['uint8', '[-1]'],
    ['uint', '[9007199254740993]'],
    ['uint', '[1.00000000000000001]'],
    ['bool', '["false"]'],
    ['bytes', '["0xa"]'],
    ['bytes2', '["0xab"]'],
    ['uint8[2]', '[[1]]'],
  ] as const)
    expect(() => encode(definitions('params', type)[0]!, text)).toThrow()
  expect(() => decode(definitions('params', 'bool')[0]!, '0x' + '2'.padStart(64, '0'))).toThrow()
  expect(() =>
    definitions('json', '[{"type":"function","name":"x","inputs":[{"type":"uint9"}]}]'),
  ).toThrow()
})
