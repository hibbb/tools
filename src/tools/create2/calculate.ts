import { concatHex, getAddress, keccak256, toHex, type Hex } from 'viem'
import { account, word } from '../../chain/inputs'

export function calculate(factory: string, salt: string, code: string, hashed: boolean) {
  const deployer = account(factory)
  const n = salt.trim()
  if (!/^(?:\d{1,78}|0x[a-f0-9]{1,64})$/i.test(n) || BigInt(n) >= 1n << 256n)
    throw Error('Salt 须为 uint256 范围内的十进制或 0x 十六进制整数。')
  const padded = toHex(BigInt(n), { size: 32 })
  const raw = code.trim().toLowerCase()
  if (!hashed && (raw.length > 262146 || !/^0x(?:[0-9a-f]{2})*$/.test(raw)))
    throw Error('Init Code 须为以 0x 开头的完整字节，最多 128 KiB。')
  const hash = hashed ? word(raw) : keccak256(raw as Hex)
  const preimage = concatHex(['0xff', deployer, padded, hash])
  const digest = keccak256(preimage)
  return { deployer, padded, hash, preimage, digest, result: getAddress('0x' + digest.slice(-40)) }
}
