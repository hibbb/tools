import { Address, WIF } from '@scure/btc-signer/payment.js'
import { NETWORK, TEST_NETWORK } from '@scure/btc-signer/utils.js'
import { bech32, bech32m, hex } from '@scure/base'
import { it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { bitcoinAccounts, bitcoinSecret } from './bitcoin'
const p = { account: 0, change: 0, start: 0, count: 1 }
const entropy = new Uint8Array(16)
it('matches BIP49 testnet, BIP84 and BIP86 receiving vectors', () => {
  const main = bitcoinAccounts(entropy, p, 'Mainnet')
  expect(main.map((a) => a.address)).toEqual([
    '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA',
    '37VucYSaXLCAsxYyAPfbSi9eh4iEcbShgf',
    'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu',
    'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr',
  ])
  expect(bitcoinAccounts(entropy, p, 'Testnet')[1]?.address).toBe(
    '2Mww8dCYPUpKHofjgcXcBCEGmniw9CoaiD2',
  )
})
// Independent embit 0.8.0 fixtures. SHA256 of concatenated ASCII path, address,
// compressed SEC hex, scriptPubKey hex and WIF in index then purpose order.
// Zero entropy, empty passphrase, account equals change, indices 0 and 1.
it.each([
  [16, 'Mainnet', 0, '6dbc14d20fe026ae05d2e56acae36afa490447decc65ad8497b4702fa2d3dff6'],
  [16, 'Mainnet', 1, '9f8bab7bf0c5d846f01f64802b1fa5d8b5ba7b9106ea13c7e2083f37356599b7'],
  [16, 'Testnet', 0, 'b1bee3bfe575ab0a1a2c2e885c138cf7c72871df0504879e7d8b5d45242384e0'],
  [16, 'Testnet', 1, '4252bb96a1c90a38408660eb5d56f7e60a701c21e7b85cf784083b09dbfe9dd1'],
  [32, 'Mainnet', 0, '5d502279b946438ca19de035360fe101a325d175a1e5401426febbc8417bba01'],
  [32, 'Mainnet', 1, '328d96f0a867953c1c2c975a74c6fcf1870b8a79e15d9b5da8d529da52285322'],
  [32, 'Testnet', 0, '3187a8a2f74c7dbde1a077beaa544fa7cbd5624c1d2a0c4670a04f62b368e735'],
  [32, 'Testnet', 1, '8e537b9f16f69eb0e2344b690b543c08fb1246bd90d71593eb3aae37244c7437'],
] as const)('matches embit for %i bytes %s branch %i', (size, network, change, digest) => {
  const e = new Uint8Array(size)
  const params = { ...p, count: 2, account: change, change }
  const hash = createHash('sha256')
  for (const row of bitcoinAccounts(e, params, network)) {
    hash.update(
      row.path +
        row.address +
        row.publicKey +
        row.btc!.script +
        bitcoinSecret(e, params, network, row, 'wif'),
    )
  }
  expect(hash.digest('hex')).toBe(digest)
})
it('rejects stale or tampered targets and invalid ranges', () => {
  const a = bitcoinAccounts(entropy, p, 'Mainnet')[3]!
  for (const patch of [
    { address: 'x' },
    { path: 'x' },
    { publicKey: 'x' },
    { index: 1 },
    { btc: { ...a.btc!, purpose: 84 as const } },
  ]) {
    expect(() => bitcoinSecret(entropy, p, 'Mainnet', { ...a, ...patch }, 'privateKey')).toThrow()
  }
  expect(() => bitcoinSecret(entropy, p, 'Testnet', a, 'wif')).toThrow()
  expect(() => bitcoinAccounts(entropy, { ...p, start: 2147483647, count: 2 }, 'Mainnet')).toThrow()
  const rows = bitcoinAccounts(entropy, { ...p, start: 2147483628, count: 20 }, 'Testnet')
  expect(rows).toHaveLength(80)
  expect(new Set(rows.map((a) => a.address)).size).toBe(80)
  expect(rows.at(-1)?.path).toBe("m/86'/1'/0'/0/2147483647")
})

it('checks witness versions, checksums, network and raw key encoding', () => {
  const rows = bitcoinAccounts(entropy, p, 'Mainnet')
  for (const row of rows) {
    const wif = bitcoinSecret(entropy, p, 'Mainnet', row, 'wif')
    expect(
      hex.encode(WIF(NETWORK).decode(wif)) ===
        bitcoinSecret(entropy, p, 'Mainnet', row, 'privateKey'),
    ).toBe(true)
    expect(() => Address(TEST_NETWORK).decode(row.address)).toThrow()
    expect(Object.keys(row).sort()).toEqual(['address', 'btc', 'index', 'path', 'publicKey'])
  }
  for (const row of rows.slice(2)) {
    const version = row.btc!.purpose === 86 ? 1 : 0
    const wrong = version ? bech32 : bech32m
    const words = [version, ...wrong.toWords(hex.decode(row.btc!.program))]
    expect(() => Address(NETWORK).decode(wrong.encode('bc', words))).toThrow()
    expect(() => Address(NETWORK).decode('B' + row.address.slice(1))).toThrow()
    expect(() => Address(NETWORK).decode(row.address.slice(0, -1) + 'x')).toThrow()
  }
})
