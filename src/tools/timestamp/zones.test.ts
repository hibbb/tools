import { expect, test } from 'vitest'
import { utc, zones, beijing, dayChange, describe, eventTime, wallText } from './zones'

const parse = (input: string) => eventTime(input, utc)
const ny = zones.find((z) => z.alias === 'ET')!
const london = zones.find((z) => z.id === 'Europe/London')!

test('同一城市按活动日切换，欧美各自采用本地规则', () => {
  const codes = (month: number, day: number) =>
    [ny, london].map((z) => describe(Date.UTC(2026, month - 1, day, 18), z).code)
  expect(codes(3, 7)).toEqual(['EST', 'GMT'])
  expect(codes(3, 9)).toEqual(['EDT', 'GMT'])
  expect(codes(4, 1)).toEqual(['EDT', 'BST'])
  expect(codes(10, 27)).toEqual(['EDT', 'GMT'])
  expect(codes(11, 2)).toEqual(['EST', 'GMT'])
  expect(parse('2026-07-10 9:00 PM ET').ms).toBe(Date.UTC(2026, 6, 11, 1))
  expect(parse('2026-01-10 9:00 PM ET').ms).toBe(Date.UTC(2026, 0, 11, 2))
  expect(parse('2026-07-10 9:00 PM EST').warning).toContain('EDT')
  expect(parse('2026-07-10 9:00 PM EST').ms).toBe(Date.UTC(2026, 6, 11, 2))
})
test('跳过和回拨的时刻必须核对，能精确选择两次回拨时间', () => {
  const gap = parse('2026-03-08 02:30 ET')
  expect(gap.ms).toBeUndefined()
  expect(gap.error).toContain('不存在')
  const repeat = '2026-11-01 01:30:00.007 ET'
  const result = parse(repeat)
  expect(result.ms).toBeUndefined()
  expect(result.instants).toEqual([
    Date.UTC(2026, 10, 1, 5, 30, 0, 7),
    Date.UTC(2026, 10, 1, 6, 30, 0, 7),
  ])
  for (const ms of result.instants!) expect(eventTime(repeat, utc, ms).ms).toBe(ms)
  expect(parse('2026-03-29 01:30 Europe/London').ms).toBeUndefined()
})
test('半小时时差、南半球夏令时、ISO 偏移和中英文日期', () => {
  expect(parse('Jul 10, 2026 9:00 PM PT').ms).toBe(Date.UTC(2026, 6, 11, 4))
  expect(parse('10 July 2026 at 12:00 AM UTC').ms).toBe(Date.UTC(2026, 6, 10))
  expect(parse('2026年7月10日 12:00 PM 北京时间').ms).toBe(Date.UTC(2026, 6, 10, 4))
  expect(parse('2026-07-10T09:30:00.001+05:30').ms).toBe(Date.UTC(2026, 6, 10, 4, 0, 0, 1))
  expect(parse('2026/7/10 12:00 UTC+8').ms).toBe(Date.UTC(2026, 6, 10, 4))
  expect(parse('2026-01-10 12:00 Sydney').ms).toBe(Date.UTC(2026, 0, 10, 1))
  expect(parse('2026-07-10 9 PM New York').ms).toBe(Date.UTC(2026, 6, 11, 1))
  expect(parse('2026-07-10 21:00 America/New_York').ms).toBe(Date.UTC(2026, 6, 11, 1))
  expect(parse('2026-01-10 12:00 悉尼').ms).toBe(Date.UTC(2026, 0, 10, 1))
  expect(parse('2026-07-10 12:00 悉尼').ms).toBe(Date.UTC(2026, 6, 10, 2))
})
test('歧义、无效时间和不完整输入不生成时间戳', () => {
  for (const suffix of ['CST', 'IST', 'BST', 'GST']) {
    const e = parse('2026-01-10 14:00 ' + suffix)
    expect(e.ms).toBeUndefined()
    expect(e.choices!.length).toBeGreaterThan(1)
  }
  for (const raw of [
    '2026-02-29 14:00 UTC',
    '2026-07-10 09:00 UTC+15',
    '2026-07-10 09:00 +08:90',
    '2026-07-10 24:00',
    '2026-07-10 13:00 pm',
    '2026-07-10 09:00 ABC',
    'Julybad 10, 2026 12:00',
    '09:00 PT',
  ])
    expect(parse(raw).ms).toBeUndefined()
})
test('每个城市可以往返同一时刻，跨年正确标记日期', () => {
  for (const ms of [0, Date.UTC(2026, 11, 31, 20, 0, 0, 999), 253402300799999]) {
    for (const z of zones) {
      const city = describe(ms, z)
      expect(eventTime(wallText(city.wall), z, ms).ms).toBe(ms)
      expect(Date.parse(city.iso)).toBe(ms)
    }
  }
  const e = parse('2026-12-31 21:00 ET')
  const bj = describe(e.ms!, beijing)
  expect(bj.date).toBe('2027-01-01')
  expect(dayChange(bj.wall, e.wall!)).toBe('次日')
})
