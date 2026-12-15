import { HDKey, HARDENED_OFFSET } from '@scure/bip32'
import { entropyToMnemonic, mnemonicToSeedSync } from '@scure/bip39'
import { wordlist } from '@scure/bip39/wordlists/english'
import { privateKeyToAccount } from 'viem/accounts'
import { bytesToHex } from 'viem'
import { pathFor, type Params, type Words, type Account } from './model'

export function randomEntropy(words: Words) {
  if (!globalThis.isSecureContext || !globalThis.crypto?.getRandomValues)
    throw Error('Secure random unavailable')
  return crypto.getRandomValues(new Uint8Array(words === 12 ? 16 : 32))
}
export function mnemonic(entropy: Uint8Array) {
  return entropyToMnemonic(entropy, wordlist)
}

// BIP-32 libraries may skip invalid child keys. Never label a different key with the requested path.
function child(parent: HDKey, index: number) {
  const node = parent.deriveChild(index)
  if (node.index !== index) {
    node.wipePrivateData()
    throw Error('Invalid child')
  }
  return node
}
function branch(entropy: Uint8Array, params: Params) {
  const seed = mnemonicToSeedSync(mnemonic(entropy))
  try {
    let node = HDKey.fromMasterSeed(seed)
    for (const index of [
      44 + HARDENED_OFFSET,
      60 + HARDENED_OFFSET,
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
  } finally {
    seed.fill(0)
  }
}
function withKey<T>(parent: HDKey, index: number, use: (key: `0x${string}`) => T): T {
  const node = child(parent, index)
  try {
    if (!node.privateKey) throw Error('Missing private key')
    return use(bytesToHex(node.privateKey))
  } finally {
    node.wipePrivateData()
  }
}
export function derive(entropy: Uint8Array, params: Params): Account[] {
  const parent = branch(entropy, params)
  try {
    return Array.from({ length: params.count }, (_, offset) => {
      const index = params.start + offset
      return withKey(parent, index, (key) => {
        const { address, publicKey } = privateKeyToAccount(key)
        return { address, publicKey, index, path: pathFor(params, index) }
      })
    })
  } finally {
    parent.wipePrivateData()
  }
}
export function revealKey(entropy: Uint8Array, params: Params, index: number) {
  if (!Number.isInteger(index) || index < params.start || index >= params.start + params.count)
    throw Error('Invalid selection')
  const parent = branch(entropy, params)
  try {
    return withKey(parent, index, (key) => key)
  } finally {
    parent.wipePrivateData()
  }
}
