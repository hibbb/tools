import { hex } from '@scure/base'
import { mnemonicToSeedSync } from '@scure/bip39'
import { Address, OutScript, p2pkh, p2sh, p2tr, p2wpkh, WIF } from '@scure/btc-signer/payment.js'
import { NETWORK, TEST_NETWORK, equalBytes } from '@scure/btc-signer/utils.js'
import { branch, child, mnemonic } from './hd'
import {
  bitcoinPath,
  checkParams,
  purposes,
  type Account,
  type Params,
  type Purpose,
  type Secret,
  type Network,
} from './model'

function config(network: Network) {
  if (network === 'Mainnet') return NETWORK
  if (network === 'Testnet') return TEST_NETWORK
  throw Error('Invalid network')
}
function output(pub: Uint8Array, purpose: Purpose, network: Network) {
  const net = config(network)
  // BIP-86 uses the internal x-only key, with no script tree.
  const pay =
    purpose === 86
      ? p2tr(pub.slice(1), undefined, net)
      : purpose === 84
        ? p2wpkh(pub, net)
        : purpose === 49
          ? p2sh(p2wpkh(pub, net), net)
          : p2pkh(pub, net)
  const decoded = Address(net).decode(pay.address)
  const expected = { 44: 'pkh', 49: 'sh', 84: 'wpkh', 86: 'tr' }[purpose]
  if (decoded.type !== expected || !equalBytes(OutScript.encode(decoded), pay.script)) throw Error()
  const redeem = 'redeemScript' in pay ? pay.redeemScript : undefined
  if (purpose === 49 && (!redeem || !equalBytes(redeem, p2wpkh(pub, net).script))) throw Error()
  const program = pay.script.slice(
    purpose === 44 ? 3 : 2,
    purpose === 44 ? -2 : purpose === 49 ? -1 : undefined,
  )
  if (program.length !== (purpose === 86 ? 32 : 20)) throw Error()
  return {
    address: pay.address,
    btc: {
      purpose,
      network,
      script: hex.encode(pay.script),
      program: hex.encode(program),
      redeem: redeem && hex.encode(redeem),
    },
  }
}

// Keep private nodes inside the worker. Only a verified reveal can read one key.
function visit(
  entropy: Uint8Array,
  p: Params,
  network: Network,
  selected: Account | undefined,
  consume: (row: Account, key: Uint8Array) => void,
) {
  checkParams(p)
  config(network)
  if (
    selected &&
    (!selected.btc ||
      selected.btc.network !== network ||
      !purposes.includes(selected.btc.purpose) ||
      !Number.isInteger(selected.index) ||
      selected.index < p.start ||
      selected.index >= p.start + p.count)
  )
    throw Error()
  const seed = mnemonicToSeedSync(mnemonic(entropy))
  try {
    for (const purpose of purposes) {
      if (selected && purpose !== selected.btc?.purpose) continue
      const parent = branch(seed, p, purpose, network === 'Mainnet' ? 0 : 1)
      try {
        for (let index = p.start; index < p.start + p.count; index++) {
          if (selected && index !== selected.index) continue
          const node = child(parent, index)
          try {
            const pub = node.publicKey
            if (!pub || pub.length !== 33 || !node.privateKey) throw Error()
            const row = {
              index,
              path: bitcoinPath(p, network, purpose, index),
              publicKey: hex.encode(pub),
              ...output(pub, purpose, network),
            }
            if (
              selected &&
              (selected.path !== row.path ||
                selected.publicKey !== row.publicKey ||
                selected.address !== row.address ||
                selected.btc?.script !== row.btc.script ||
                selected.btc.program !== row.btc.program ||
                selected.btc.redeem !== row.btc.redeem)
            )
              throw Error()
            consume(row, node.privateKey)
          } finally {
            node.wipePrivateData()
          }
        }
      } finally {
        parent.wipePrivateData()
      }
    }
  } finally {
    seed.fill(0)
  }
}
export function bitcoinAccounts(entropy: Uint8Array, p: Params, network: Network) {
  const rows: Account[] = []
  visit(entropy, p, network, undefined, (row) => rows.push(row))
  return rows.sort((a, b) => a.index - b.index)
}
export function bitcoinSecret(
  entropy: Uint8Array,
  p: Params,
  network: Network,
  target: Account,
  field: Secret,
) {
  if (!target) throw Error()
  let value = ''
  visit(entropy, p, network, target, (_, key) => {
    if (field === 'wif') value = WIF(config(network)).encode(key)
    if (field === 'privateKey') value = hex.encode(key)
    if (field === 'mnemonic') value = mnemonic(entropy)
    if (field === 'entropy') value = hex.encode(entropy)
  })
  if (!value) throw Error()
  return value
}
