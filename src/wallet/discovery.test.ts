import { expect, it, vi } from 'vitest'
import { parseAnnouncement } from './discovery'
import { accountOf } from './provider'

const provider = { on: vi.fn(), request: vi.fn(), removeListener: vi.fn() }
const info = {
  uuid: '00000000-1111-4222-8333-444444444444',
  name: 'Wallet',
  rdns: 'com.example.wallet',
  icon: 'data:image/png;base64,AAAA',
}

it('snapshots provider metadata without requesting access', () => {
  const message = { info: { ...info }, provider }
  const result = parseAnnouncement(message)
  message.info.name = 'Other'
  expect(result?.name).toBe(info.name)
  expect(result?.provider).toBe(provider)
  expect(result?.icon).toBe(info.icon)
  expect(provider.request).not.toHaveBeenCalled()
})
it.each([
  { name: '\u202eWallet' },
  { uuid: 'not-a-uuid' },
  { rdns: 'https://example.com' },
  { name: '' },
])('rejects malformed metadata %j', (change) => {
  expect(parseAnnouncement({ provider, info: { ...info, ...change } })).toBeUndefined()
})
it('ignores malformed providers and untrusted images', () => {
  expect(parseAnnouncement({ info, provider: { request: vi.fn() } })).toBeUndefined()
  expect(
    parseAnnouncement({
      get provider() {
        throw Error()
      },
      info,
    }),
  ).toBeUndefined()
  for (const icon of [
    'data:text/html,script',
    'https://example.com/track',
    'javascript:alert(1)',
  ]) {
    expect(parseAnnouncement({ provider, info: { ...info, icon } })?.icon).toBeUndefined()
  }
})
it('rejects unusable wallet accounts', () => {
  for (const accounts of [[], ['0x1234'], ['0x' + '0'.repeat(40)], null])
    expect(() => accountOf(accounts)).toThrow()
})
