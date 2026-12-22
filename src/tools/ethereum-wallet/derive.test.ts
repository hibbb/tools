import { expect, it, vi, afterEach } from 'vitest'
import { mnemonicToEntropy, mnemonicToSeedSync } from '@scure/bip39'
import { wordlist } from '@scure/bip39/wordlists/english'
import { HDKey } from '@scure/bip32'
import { privateKeyToAccount } from 'viem/accounts'
import { getAddress, bytesToHex, hexToBytes } from 'viem'
import { derive, mnemonic, randomEntropy, revealKey } from './derive'
import { defaults, validate } from './model'

const entropy = mnemonicToEntropy('test '.repeat(11) + 'junk', wordlist)
const params = { account: 0, change: 0, start: 0, count: 1 }
it('matches BIP-39 English zero-entropy vectors', () => {
  expect(mnemonic(new Uint8Array(16))).toBe('abandon '.repeat(11) + 'about')
  expect(mnemonic(new Uint8Array(32))).toBe('abandon '.repeat(23) + 'art')
  const seed = mnemonicToSeedSync(mnemonic(new Uint8Array(16)), 'TREZOR')
  expect(bytesToHex(seed)).toBe(
    '0xc55257c360c07c72029aebc1b53c05ed0362ada38ead3e3e9efa3708e53495531f09a6987599d18264c1e1c92f2cf141630c7a3c4ab7c81b2f001698e7463b04',
  )
})
it('matches BIP-32 vector 1 and EIP-55', () => {
  const root = HDKey.fromMasterSeed(hexToBytes('0x000102030405060708090a0b0c0d0e0f'))
  expect(bytesToHex(root.privateKey!)).toBe(
    '0xe8f32e723decf4051aefac8e2c93c9c5b214313817cdb01a1494b917c8436b35',
  )
  expect(getAddress('0x52908400098527886e0f7030069857d2e4169ee7')).toBe(
    '0x52908400098527886E0F7030069857D2E4169EE7',
  )
})
it('matches the published viem fixture and separates the account from the address index', () => {
  const rows = derive(entropy, { ...params, count: 3 })
  expect(rows[0]?.address).toBe('0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266')
  expect(rows[1]?.address).toBe('0x70997970C51812dc3A010C7d01b50e0d17dc79C8')
  expect(derive(entropy, { ...params, account: 1 })[0]?.address).toBe(
    '0x8C8d35429F74ec245F8Ef2f4Fd1e551cFF97d650',
  )
  expect(derive(entropy, { ...params, start: 2 })[0]).toEqual(rows[2])
  expect(Object.keys(rows[0]!).sort()).toEqual(['address', 'index', 'path', 'publicKey'])
  const key = revealKey(entropy, params, rows[0]!)
  expect(privateKeyToAccount(key).address).toBe(rows[0]?.address)
  for (const patch of [{ index: 1 }, { path: 'x' }, { publicKey: 'x' }, { address: 'x' }])
    expect(() => revealKey(entropy, params, { ...rows[0]!, ...patch })).toThrow()
})
it('rejects invalid or overflowing batches', () => {
  for (const fields of [
    { start: '2147483647', count: '2' },
    { start: '-1' },
    { count: '21' },
    { account: '1.2' },
    { change: '2' },
    { count: '' },
  ]) {
    expect(validate({ ...defaults, ...fields }).error).toBeTruthy()
  }
  expect(validate({ ...defaults, start: '2147483647' }).params?.start).toBe(2147483647)
})
afterEach(() => vi.unstubAllGlobals())
it('fails closed without secure randomness', () => {
  vi.stubGlobal('isSecureContext', false)
  expect(() => randomEntropy(12)).toThrow()
  vi.stubGlobal('isSecureContext', true)
  vi.stubGlobal('crypto', {
    getRandomValues() {
      throw Error('unavailable')
    },
  })
  expect(() => randomEntropy(24)).toThrow()
})
