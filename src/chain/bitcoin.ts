import { hex } from '@scure/base'
import { Address, OutScript } from '@scure/btc-signer/payment.js'
import { NETWORK, TEST_NETWORK } from '@scure/btc-signer/utils.js'

export const networks = ['Mainnet', 'Testnet / Signet'] as const
export type Network = (typeof networks)[number]
const codecs = { Mainnet: Address(NETWORK), 'Testnet / Signet': Address(TEST_NETWORK) }
export const types = { pkh: 'P2PKH', sh: 'P2SH', wpkh: 'P2WPKH', wsh: 'P2WSH', tr: 'P2TR' } as const

export function decodeAddress(raw: string) {
  const input = raw.trim()
  if (input.length > 90 || !/^[a-zA-Z0-9]+$/.test(input)) throw Error()
  const network = /^(bc1|[13])/i.test(input) ? networks[0] : networks[1]
  const codec = codecs[network]
  const descriptor = codec.decode(input)
  if (!['pkh', 'sh', 'wpkh', 'wsh', 'tr'].includes(descriptor.type)) throw Error()
  const type = types[descriptor.type as keyof typeof types]
  const version = type === 'P2TR' ? 1 : type === 'P2WPKH' || type === 'P2WSH' ? 0 : undefined
  const bytes = OutScript.encode(descriptor)
  const address = codec.encode(OutScript.decode(bytes))
  // Normalize only after the Bech32 decoder has rejected mixed case.
  if (address !== (version === undefined ? input : input.toLowerCase())) throw Error()
  return {
    network,
    address,
    type,
    version,
    encoding: version === undefined ? 'Base58Check' : version === 0 ? 'Bech32' : 'Bech32m',
    script: '0x' + hex.encode(bytes),
    program: version === undefined ? undefined : hex.encode(bytes.slice(2)),
  }
}

export function parseScript(raw: string) {
  const script = raw.trim().replace(/^0x/i, '').toLowerCase()
  if (
    !/^(?:76a914[0-9a-f]{40}88ac|a914[0-9a-f]{40}87|0014[0-9a-f]{40}|(?:00|51)20[0-9a-f]{64})$/.test(
      script,
    )
  )
    throw Error()
  const decoded = OutScript.decode(hex.decode(script))
  return { script, decoded }
}

export function fromScript(raw: string, network: Network) {
  const { script, decoded } = parseScript(raw)
  const result = decodeAddress(codecs[network].encode(decoded))
  if (result.network !== network || result.script !== '0x' + script) throw Error()
  return result
}

export function mainnetBitcoin(script: string) {
  try {
    return fromScript(script, 'Mainnet').address
  } catch {
    return undefined
  }
}
