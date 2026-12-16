import { expect, test } from 'vitest'
import { duration, parseTime, showTime } from './time'

test('dates round trip at millisecond precision', () => {
  const ms = Date.UTC(2024, 1, 29, 3, 4, 5, 7)
  for (const f of ['local', 'utc', 's', 'ms'] as const)
    expect(parseTime(showTime(ms, f), f)).toBe(ms)
  expect(parseTime('1970-01-01T00:00:00.123Z', 'utc')).toBe(123)
  expect(parseTime('0x3e8', 'ms')).toBe(1000)
  expect(parseTime('0x3e8', 's')).toBe(1000000)
  expect(parseTime('253402300799.999', 's')).toBe(253402300799999)
  expect(duration(-90061005)).toBe('−1 天 1 小时 1 分 1.005 秒')
})
test('rejects silent calendar rollover and ambiguous units', () => {
  for (const date of ['2023-02-29 12:00', '2024-04-31 00:00', '2024-01-01 24:00'])
    expect(() => parseTime(date, 'utc')).toThrow()
  for (const v of ['0.0001', '-1', '1e3', '253402300800']) expect(() => parseTime(v, 's')).toThrow()
  expect(() => parseTime('0.1', 'ms')).toThrow()
})
