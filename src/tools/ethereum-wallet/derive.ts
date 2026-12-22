import type { HDKey } from '@scure/bip32'
import { mnemonicToSeedSync } from '@scure/bip39'
import { mnemonic, child, branch as hdBranch } from './hd'
import { privateKeyToAccount } from 'viem/accounts'
import { bytesToHex } from 'viem'
import { pathFor, type Params, type Account } from './model'

export { mnemonic, randomEntropy } from './hd'

function branch(entropy: Uint8Array, params: Params) {
  const seed = mnemonicToSeedSync(mnemonic(entropy))
  try {
    return hdBranch(seed, params, 44, 60)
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
export function revealKey(entropy: Uint8Array, params: Params, target: Account) {
  const { index } = target
  if (!Number.isInteger(index) || index < params.start || index >= params.start + params.count)
    throw Error('Invalid selection')
  const parent = branch(entropy, params)
  try {
    return withKey(parent, index, (key) => {
      const { address, publicKey } = privateKeyToAccount(key)
      if (
        target.btc ||
        target.path !== pathFor(params, index) ||
        target.address !== address ||
        target.publicKey !== publicKey
      )
        throw Error('Account mismatch')
      return key
    })
  } finally {
    parent.wipePrivateData()
  }
}
