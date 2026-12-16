import { sha256 } from '@noble/hashes/sha2'
import { keccak_256, sha3_256 } from '@noble/hashes/sha3'
import { ripemd160 } from '@noble/hashes/legacy'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils'

export type InputMode = 'utf8' | 'hex' | 'bytes' | 'file'
export const algorithms = ['Keccak-256', 'SHA-256', 'SHA3-256', 'RIPEMD-160'] as const
export function newHashes() {
  const hashes = [keccak_256.create(), sha256.create(), sha3_256.create(), ripemd160.create()]
  return {
    update(chunk: Uint8Array) {
      for (const hash of hashes) hash.update(chunk)
    },
    finish() {
      return hashes.map((hash) => '0x' + bytesToHex(hash.digest()))
    },
  }
}
export function toBytes(mode: Exclude<InputMode, 'file'>, input: string) {
  if (input.length > 262144) throw Error('输入过长，请改用文件模式。')
  if (mode === 'utf8') {
    if (/[\ud800-\udfff]/u.test(input)) throw Error('包含不完整的 Unicode 字符。')
    return new TextEncoder().encode(input)
  }
  if (mode === 'hex') {
    const hex = input.trim().replace(/^0x/i, '')
    if (hex.length % 2 || /[^0-9a-f]/i.test(hex)) throw Error('Hex 每字节需要两位十六进制数字。')
    return hexToBytes(hex)
  }
  const v = input.trim()
  if (!v) return new Uint8Array()
  const chunks = v.split(/\s*,\s*|\s+/)
  if (!chunks.every((s) => /^\d{1,3}$/.test(s) && Number(s) <= 255))
    throw Error('请用空格或逗号分隔 0–255 的十进制字节。')
  return Uint8Array.from(chunks, Number)
}
export function digest(data: Uint8Array) {
  const hashes = newHashes()
  hashes.update(data)
  return hashes.finish()
}
