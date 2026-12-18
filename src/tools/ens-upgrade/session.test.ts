import { addressCoins, commonSelectors } from './records'
import { test, expect } from 'vitest'
import { padHex, zeroAddress } from 'viem'
import { decodePlan, encodePlan } from './session'
import { identity, prepareResolver, migration, type RecordEntry } from './contracts'
import type { ReceiptPlan } from './inspect'
const owner = '0x0000000000000000000000000000000000000011'
const manager = '0x0000000000000000000000000000000000000022'
const resolver = '0x0000000000000000000000000000000000000033'
const name = identity('example.eth'),
  records: RecordEntry[] = [
    { kind: 'address', coin: 60n, value: owner },
    { kind: 'text', key: 'description', value: 'hello' },
  ]
const plan: ReceiptPlan = {
  name,
  owner,
  manager,
  wrapped: false,
  reservedExpiry: 3500000000n,
  destination: owner,
  oldDestination: owner,
  nextResolver: resolver,
  action: 'prepare',
  records,
  coins: addressCoins(commonSelectors()),
  primary: false,
  tx: prepareResolver(name, owner, records).tx,
}
test('恢复记录只保存公开确认数据，从固定合约及记录重建交易，不恢复预览', () => {
  const stored = encodePlan(plan)
  expect(stored).not.toHaveProperty('tx')
  expect(stored).not.toHaveProperty('gas')
  expect(decodePlan(JSON.parse(JSON.stringify(stored)))).toEqual({
    ...plan,
    delegate: undefined,
    prepared: undefined,
  })
  expect(decodePlan({ ...stored, indexed: false, operators: [manager] })).toEqual({
    ...plan,
    delegate: undefined,
    prepared: undefined,
  })
  const migrate = {
    ...plan,
    action: 'migrate' as const,
    prepared: padHex('0xab'),
    tx: migration(name, owner, false, resolver),
  }
  expect(decodePlan(encodePlan(migrate))).toEqual({ ...migrate, delegate: undefined })
  expect(() => decodePlan({ ...stored, nextResolver: zeroAddress })).toThrow()
  expect(() => decodePlan({ ...stored, destination: manager })).toThrow()
})
