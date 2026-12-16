export type Format = 's' | 'ms' | 'local' | 'utc'

export function checked(ms: number) {
  if (!Number.isSafeInteger(ms) || ms < 0 || ms > 253402300799999)
    throw Error('时间须在 Unix 纪元至 UTC 9999 年底之间。')
  return ms
}
export function dateText(ms: number, utc: boolean) {
  const d = new Date(ms)
  if (!utc) d.setUTCMinutes(d.getUTCMinutes() - d.getTimezoneOffset())
  return d.toISOString().slice(0, -1).replace('T', ' ')
}
export function showTime(ms: number, format: Format) {
  if (format === 's') return String(ms / 1000)
  if (format === 'ms') return String(ms)
  const text = dateText(ms, format === 'utc')
  // A wall time occurs twice during a DST rollback. Preserve the later instant explicitly.
  if (format === 'local' && Date.parse(text.replace(' ', 'T')) !== ms) {
    const offset = -new Date(ms).getTimezoneOffset()
    return (
      text +
      (offset < 0 ? '-' : '+') +
      String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0') +
      ':' +
      String(Math.abs(offset) % 60).padStart(2, '0')
    )
  }
  return text
}
export function parseTime(raw: string, format: Format) {
  const input = raw.trim()
  if (format === 's' || format === 'ms') {
    if (!/^(?:0x[0-9a-f]{1,14}|\d{1,15})$/i.test(input)) {
      if (format !== 's' || !/^\d{1,12}\.\d{1,3}$/.test(input))
        throw Error('请输入非负时间戳或 0x 整数。秒最多保留 3 位小数。')
      const [s, part] = input.split('.')
      return checked(Number(s) * 1000 + Number(part!.padEnd(3, '0')))
    }
    return checked(Number(input) * (format === 'ms' ? 1 : 1000))
  }
  const match =
    /^((?:\d{4}|\+010000)-\d\d-\d\d)[ T](\d\d:\d\d)(:\d\d)?(?:\.(\d{1,3}))?(Z|[+-]\d\d:\d\d)?$/.exec(
      input,
    )
  if (
    !match ||
    (!match[3] && match[4]) ||
    (match[5] && (format === 'local' ? match[5] === 'Z' : match[5] !== 'Z'))
  )
    throw Error('请按 YYYY-MM-DD HH:mm:ss.SSS 格式输入日期和时间。')
  const normalized =
    match[1] + ' ' + match[2] + (match[3] ?? ':00') + '.' + (match[4] ?? '').padEnd(3, '0')
  const ms = Date.parse(normalized.replace(' ', 'T') + (format === 'utc' ? 'Z' : (match[5] ?? '')))
  if (!Number.isFinite(ms) || dateText(ms, format === 'utc') !== normalized)
    throw Error('这个日期或时刻不存在，请核对输入。')
  return checked(ms)
}
export function duration(delta: number) {
  const seconds = Math.floor(Math.abs(delta) / 1000)
  const ms = Math.abs(delta) % 1000
  return (
    (delta < 0 ? '−' : '') +
    Math.floor(seconds / 86400) +
    ' 天 ' +
    (Math.floor(seconds / 3600) % 24) +
    ' 小时 ' +
    (Math.floor(seconds / 60) % 60) +
    ' 分 ' +
    ((seconds % 60) + ms / 1000).toFixed(ms ? 3 : 0) +
    ' 秒'
  )
}
