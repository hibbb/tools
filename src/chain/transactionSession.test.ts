import { test, expect } from 'vitest'
import { transactionStore } from './transactionSession'
import { padHex } from 'viem'

function memory(): Storage {
  const data = new Map<string, string>()
  return {
    get length() {
      return data.size
    },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v)
    },
    removeItem: (k) => {
      data.delete(k)
    },
    clear: () => data.clear(),
  }
}
const decode = (v: unknown) => {
  if (typeof v !== 'string') throw Error()
  return v
}
const hash = padHex('0xaa')
test('钱包等待期间已有可恢复记录，哈希补填后不能重复开启交易', async () => {
  const storage = memory(),
    make = () =>
      transactionStore(
        'test',
        (v) => v,
        decode,
        () => storage,
      )
  const first = make(),
    record = await first.begin('intent')
  expect(make().read()).toEqual(record)
  await expect(make().begin('duplicate')).rejects.toThrow(/未完成/)
  const sent = first.update(record, 'pending', padHex('0xAA'))
  expect(make().read()).toEqual(sent)
  expect(sent.hash).toBe(hash)
  make().remove(sent.id)
  expect(first.read()).toBeUndefined()
})
test('已准备阶段允许同一记录继续，拒签恢复原部署进度', async () => {
  const storage = memory(),
    store = transactionStore(
      'test',
      (v) => v,
      decode,
      () => storage,
    )
  const first = await store.begin('prepare')
  const prepared = store.update(first, 'prepared', hash)
  await expect(store.begin('migrate')).rejects.toThrow(/未完成/)
  const second = await store.begin('migrate', prepared.id)
  store.cancel(second, prepared)
  expect(store.read()).toEqual(prepared)
})
test('写前拒绝不可恢复记录，只允许删除已损坏的同工具条目', async () => {
  const storage = memory()
  const store = transactionStore(
    'example',
    (v) => (v === 'bad' ? null : v),
    decode,
    () => storage,
  )
  await expect(store.begin('bad')).rejects.toThrow()
  expect(storage.length).toBe(0)
  storage.setItem('tools:transaction:v1:example', '{')
  storage.setItem('unrelated', 'other')
  expect(store.inspect().issue).toBe('damaged')
  await expect(store.begin('ok')).rejects.toThrow()
  store.removeDamaged()
  expect(storage.getItem('unrelated')).toBe('other')
  const saved = await store.begin('ok')
  expect(() => store.removeDamaged()).toThrow()
  expect(store.read()).toEqual(saved)
  const unavailable = transactionStore(
    'example',
    (v) => v,
    decode,
    () => {
      throw Error()
    },
  )
  expect(unavailable.inspect().issue).toBe('unavailable')
  expect(() => unavailable.removeDamaged()).toThrow()
})
test('存储超限或恢复失败时保留原有进度，不允许重复发起', async () => {
  const storage = memory()
  const store = transactionStore(
    'test',
    (v) => v,
    decode,
    () => storage,
  )
  await expect(store.begin('a'.repeat(150000))).rejects.toThrow()
  const prepared = store.update(await store.begin('prepare'), 'prepared', hash)
  const awaiting = await store.begin('migrate', prepared.id)
  storage.setItem = () => {
    throw new Error('quota')
  }
  expect(() => store.update(awaiting, 'pending', hash)).toThrow()
  expect(() => store.cancel(awaiting, prepared)).toThrow()
  expect(store.read()).toEqual(awaiting)
  await expect(store.begin('retry')).rejects.toThrow(/未完成/)
})
