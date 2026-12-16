import { checked } from './time'

export type Zone = {
  id: string
  city: string
  code: string
  standard: number
  summer?: string
  alias?: string
}

export const beijing: Zone = {
  id: 'Asia/Shanghai',
  city: '北京 · 上海',
  code: 'CST',
  standard: 480,
  alias: '北京时间',
}
export const utc: Zone = { id: 'UTC', city: '协调世界时', code: 'UTC', standard: 0 }
export const zones: Zone[] = [
  beijing,
  utc,
  {
    id: 'America/New_York',
    city: '纽约 · 美东',
    code: 'EST',
    standard: -300,
    summer: 'EDT',
    alias: 'ET',
  },
  {
    id: 'America/Los_Angeles',
    city: '洛杉矶 · 美西',
    code: 'PST',
    standard: -480,
    summer: 'PDT',
    alias: 'PT',
  },
  {
    id: 'America/Chicago',
    city: '芝加哥 · 美中',
    code: 'CST',
    standard: -360,
    summer: 'CDT',
    alias: 'CT',
  },
  {
    id: 'America/Denver',
    city: '丹佛 · 山地',
    code: 'MST',
    standard: -420,
    summer: 'MDT',
    alias: 'MT',
  },
  { id: 'Europe/London', city: '伦敦 · 英国', code: 'GMT', standard: 0, summer: 'BST' },
  { id: 'Europe/Berlin', city: '柏林 · 中欧', code: 'CET', standard: 60, summer: 'CEST' },
  { id: 'Asia/Dubai', city: '迪拜', code: 'GST', standard: 240 },
  { id: 'Asia/Kolkata', city: '新德里 · 印度', code: 'IST', standard: 330 },
  { id: 'Asia/Singapore', city: '新加坡', code: 'SGT', standard: 480 },
  { id: 'Asia/Hong_Kong', city: '香港', code: 'HKT', standard: 480 },
  { id: 'Asia/Tokyo', city: '东京', code: 'JST', standard: 540 },
  { id: 'Asia/Seoul', city: '首尔', code: 'KST', standard: 540 },
  { id: 'Australia/Sydney', city: '悉尼', code: 'AEST', standard: 600, summer: 'AEDT' },
]

const minute = 60000
const day = 86400000
const two = (n: number) => String(n).padStart(2, '0')
export function offsetText(offset: number) {
  const n = Math.abs(offset)
  return (offset < 0 ? '-' : '+') + two(Math.floor(n / 60)) + ':' + two(n % 60)
}

// Use the browser's IANA rules for the requested instant. The catalog only labels the offset.
const formatters = new Map<string, Intl.DateTimeFormat>()
export function offsetAt(ms: number, zone: Zone) {
  if (zone.id === 'UTC' || zone.id.startsWith('fixed:')) return zone.standard
  let formatter = formatters.get(zone.id)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', { timeZone: zone.id, timeZoneName: 'longOffset' })
    formatters.set(zone.id, formatter)
  }
  const label = formatter.formatToParts(ms).find((p) => p.type === 'timeZoneName')?.value
  if (label === 'GMT') return 0
  const match = /^GMT([+-])(\d\d):(\d\d)$/.exec(label ?? '')
  if (!match) throw Error('浏览器无法读取该时区的偏移。')
  return (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3]))
}
export function wallText(wall: number) {
  return new Date(wall)
    .toISOString()
    .slice(0, -1)
    .replace('T', ' ')
    .replace(/\.000$/, '')
}
export function describe(ms: number, zone: Zone) {
  const offset = offsetAt(ms, zone)
  const wall = ms + offset * minute
  const [date, time] = wallText(wall).split(' ')
  const summer = !!zone.summer && offset === zone.standard + 60
  const code = summer
    ? zone.summer!
    : offset === zone.standard
      ? zone.code
      : 'UTC' + offsetText(offset)
  const weekday = '周' + '日一二三四五六'[new Date(wall).getUTCDay()]
  return {
    offset,
    wall,
    date,
    time,
    weekday,
    code,
    summer,
    iso: new Date(wall).toISOString().slice(0, -1) + offsetText(offset),
  }
}
export function dayChange(wall: number, base: number) {
  const diff = Math.floor(wall / day) - Math.floor(base / day)
  if (!diff) return ''
  if (diff === 1) return '次日'
  if (diff === -1) return '前日'
  return diff > 0 ? `晚 ${diff} 天` : `早 ${-diff} 天`
}
export function zoneLabel(z: Zone) {
  if (z.id.startsWith('fixed:') && !z.code.startsWith('UTC'))
    return z.code + ' · UTC' + offsetText(z.standard) + ' · 固定偏移'
  return [z.city, z.alias, z.summer ? z.code + ' / ' + z.summer : z.code]
    .filter(Boolean)
    .join(' · ')
}
function fixed(offset: number, label = 'UTC' + offsetText(offset)): Zone {
  return { id: 'fixed:' + label, city: '固定偏移', standard: offset, code: label }
}
const ambiguous: Record<string, Zone[]> = {
  CST: [fixed(480, '中国 CST'), fixed(-360, '北美 CST'), fixed(-300, '古巴 CST')],
  IST: [fixed(330, '印度 IST'), fixed(120, '以色列 IST'), fixed(60, '爱尔兰 IST')],
  BST: [fixed(60, '英国 BST'), fixed(360, '孟加拉国 BST')],
  GST: [fixed(240, '海湾 GST'), fixed(-120, '南乔治亚 GST')],
}
type Source = { zone: Zone; alternative?: Zone; choices?: Zone[] }
function sourceFor(suffix: string, selected: Zone): Source {
  if (!suffix) {
    const alternative = selected.id.startsWith('fixed:')
      ? zones.find((z) => z.summer && (z.code === selected.code || z.summer === selected.code))
      : undefined
    return { zone: selected, alternative }
  }
  const token = suffix
    .toUpperCase()
    .replace(/^\(([^()]+)\)$/, '$1')
    .replace(/\s+/g, '')
    .replace('−', '-')
  if (['Z', 'UTC'].includes(token)) return { zone: utc }
  const offset = /^(?:UTC|GMT)?([+-])(\d{1,2})(?::?(\d\d))?$/.exec(token)
  if (offset) {
    const hours = Number(offset[2]),
      minutes = Number(offset[3] ?? 0)
    if (minutes >= 60 || hours * 60 + minutes > 840)
      throw Error('请核对 UTC 偏移，分钟须小于 60，偏移最多 14 小时。')
    return { zone: fixed((offset[1] === '-' ? -1 : 1) * (hours * 60 + minutes)) }
  }
  if (Object.hasOwn(ambiguous, token)) return { zone: selected, choices: ambiguous[token] }
  for (const z of zones) {
    const city = z.id.split('/').at(-1)!.toUpperCase().replaceAll('_', '')
    if (
      z.alias === token ||
      (token === 'NEWDELHI' && z.id === 'Asia/Kolkata') ||
      z.id.toUpperCase() === token ||
      city === token.replaceAll('_', '') ||
      z.city.split(' · ').includes(token)
    )
      return { zone: z }
    if (z.code === token || z.summer === token) {
      if (!z.summer) return { zone: z }
      return { zone: fixed(z.standard + (token === z.summer ? 60 : 0), token), alternative: z }
    }
  }
  throw Error('无法识别时区。请使用城市选择框，或在时间后注明 UTC 偏移。')
}

const months =
  'january february march april may june july august september october november december'.split(' ')
function datePrefix(raw: string) {
  const text = raw
    .trim()
    .replace(/，/g, ',')
    .replace(/(\s|T)(\d{1,2})\s*(AM|PM)\b/i, '$1$2:00 $3')
  const named = /^(?:(\d{1,2})\s+([a-z]+)|([a-z]+)\s+(\d{1,2})),?\s+(\d{4}),?\s+(?:at\s+)?/i.exec(
    text,
  )
  if (!named) return text
  const token = (named[2] ?? named[3]!).toLowerCase()
  const month = months.findIndex((m) => m === token || m.slice(0, 3) === token) + 1
  return `${named[5]}-${month}-${named[1] ?? named[4]} ${text.slice(named[0].length)}`
}
function parseWall(raw: string) {
  if (raw.length > 160) throw Error('请只输入活动日期、时间和时区。')
  const match =
    /^(\d{4}|\+010000)[年/-](\d{1,2})[月/-](\d{1,2})日?(?:\s+|T)(\d{1,2}):(\d\d)(?::(\d\d)(?:\.(\d{1,3}))?)?\s*(?:(AM|PM)(?![a-z]))?\s*(.*)$/i.exec(
      datePrefix(raw),
    )
  if (!match) throw Error('请填写完整日期和时间，例如 2026-07-10 9:00 PM ET。')
  const [, year, month, date, h, m, s, ms, period, suffix] = match
  let hour = Number(h)
  if (period) {
    if (hour < 1 || hour > 12) throw Error('使用 AM / PM 时，小时应为 1 至 12。')
    hour = (hour % 12) + (period.toUpperCase() === 'PM' ? 12 : 0)
  }
  const normalized = `${year}-${two(Number(month))}-${two(Number(date))}T${two(hour)}:${m}:${s ?? '00'}.${(ms ?? '').padEnd(3, '0')}Z`
  const wall = Date.parse(normalized)
  if (!Number.isFinite(wall) || new Date(wall).toISOString() !== normalized)
    throw Error('日期或时间无效，请检查年月日和时分秒。')
  return { wall, suffix: suffix!.trim() }
}

export type EventTime = {
  zone: Zone
  wall?: number
  ms?: number
  error?: string
  choices?: Zone[]
  instants?: number[]
  alternative?: Zone
  warning?: string
}
export function eventTime(raw: string, selected: Zone, preferred?: number): EventTime {
  if (!raw.trim()) return { zone: selected }
  try {
    const { wall, suffix } = parseWall(raw)
    const { zone, choices, alternative } = sourceFor(suffix, selected)
    if (choices)
      return { zone, wall, choices, error: `${suffix} 有多种含义，请确认公告指的是哪一个。` }
    // A local clock can map to zero, one or two instants. Only keep exact round trips.
    const offsets = new Set([
      offsetAt(wall - day, zone),
      offsetAt(wall, zone),
      offsetAt(wall + day, zone),
    ])
    const instants = [...offsets]
      .map((n) => wall - n * minute)
      .filter((ms) => ms + offsetAt(ms, zone) * minute === wall)
      .sort((a, b) => a - b)
    if (!instants.length)
      return { zone, wall, error: '该城市在这一天拨快了时钟，输入的当地时间不存在。' }
    if (instants.length > 1 && !instants.includes(preferred ?? NaN))
      return { zone, wall, instants, error: '时钟回拨，这个时间出现两次。请选择公告对应的时刻。' }
    const ms = checked(instants.length > 1 ? preferred! : instants[0]!)
    const actual = alternative && describe(ms, alternative)
    if (alternative && actual && actual.offset !== zone.standard)
      return {
        zone,
        wall,
        ms,
        alternative,
        warning: `按公告的 ${zone.code}（UTC${offsetText(zone.standard)}）换算。此时${alternative.city.split(' · ')[0]}使用 ${actual.code}（UTC${offsetText(actual.offset)}），请核对主办方的意思。`,
      }
    return { zone, wall, ms, instants: instants.length > 1 ? instants : undefined }
  } catch (e) {
    return {
      zone: selected,
      error: e instanceof RangeError ? '浏览器不支持此时区，请更新浏览器。' : (e as Error).message,
    }
  }
}
