import { HDKey, HARDENED_OFFSET } from '@scure/bip32'
import { entropyToMnemonic } from '@scure/bip39'
import { wordlist } from '@scure/bip39/wordlists/english'
import type { Words, Params } from './model'
export function randomEntropy(words: Words) {
  if (words !== 12 && words !== 24) throw Error()
  if (!globalThis.isSecureContext || !globalThis.crypto?.getRandomValues)
    throw Error('Secure random unavailable')
  return crypto.getRandomValues(new Uint8Array(words === 12 ? 16 : 32))
}
export function mnemonic(entropy: Uint8Array) {
  return entropyToMnemonic(entropy, wordlist)
}

// BIP-32 libraries may skip invalid child keys. Never label a different key with the requested path.
export function child(parent: HDKey, index: number) {
  const node = parent.deriveChild(index)
  if (node.index !== index) {
    node.wipePrivateData()
    throw Error('Invalid child')
  }
  return node
}
export function branch(seed: Uint8Array, params: Params, purpose: number, coin: number) {
  let node = HDKey.fromMasterSeed(seed)
  for (const index of [
    purpose + HARDENED_OFFSET,
    coin + HARDENED_OFFSET,
    params.account + HARDENED_OFFSET,
    params.change,
  ]) {
    const parent = node
    try {
      node = child(parent, index)
    } finally {
      parent.wipePrivateData()
    }
  }
  return node
}
