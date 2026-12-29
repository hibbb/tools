import styles from './Timestamp.module.css'
import { useLocale, useText } from '../../ui/language'
import { useState, useEffect, type ClipboardEvent } from 'react'
import { Header, Select } from '../../ui/Controls'
import { css, Modes, Result, Notice, Workbench } from '../../ui/Workbench'
import { parseTime, checked, showTime, duration, type Format } from './time'

import { BeijingTime, WorldTimes, ZoneSelect, Clarify } from './WorldTimes'
import { utc, eventTime, wallText, offsetText, describe, type Zone, type EventTime } from './zones'
import { attempt } from '../../chain/inputs'

type InputFormat = Format | 'event'
const formats = [
  ['s', 'Unix 秒'],
  ['ms', 'Unix 毫秒'],
  ['local', '本地时间'],
  ['utc', 'UTC'],
] as const
const modes = [...formats, ['event', '活动时间']] as const
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
function now() {
  return Math.floor(Date.now() / 1000) * 1000
}

function TimeResults({ ms }: { ms?: number }) {
  const t = useText()

  return (
    <section className={css.results}>
      {formats.map(([k, label]) => (
        <Result key={k} label={t(label)} value={ms === undefined ? undefined : showTime(ms, k)} />
      ))}
      <Result
        label={t('Hex 秒')}
        value={ms === undefined || ms % 1000 ? undefined : '0x' + (ms / 1000).toString(16)}
        display={ms !== undefined && ms % 1000 ? t('含毫秒，无整数秒表示') : undefined}
      />
      <Result label={t('Hex 毫秒')} value={ms === undefined ? undefined : '0x' + ms.toString(16)} />
    </section>
  )
}
function Clock({ target, useNow }: { target?: number; useNow: (ms: number) => void }) {
  const t = useText()

  const [time, setTime] = useState(now)
  useEffect(() => {
    const timer = setInterval(() => setTime(now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <section className={styles.clock}>
      <div className="row">
        <div>
          <p>{t('当前 Unix 秒')}</p>
          <div className={css.metric}>{time / 1000}</div>
        </div>
        <button className="primary" onClick={() => useNow(now())}>
          {t('使用当前时间')}
        </button>
      </div>
      {target !== undefined && (
        <p>
          {target > time ? t('倒计时 ') : target < time ? t('已过去 ') : t('当前时刻 ')}
          {t(duration(Math.abs(target - time)))}
        </p>
      )}
    </section>
  )
}
function display(ms: number, format: InputFormat, source: Zone) {
  return format === 'event' ? wallText(describe(ms, source).wall) : showTime(ms, format)
}
function read(raw: string, format: InputFormat, source: Zone, choice?: number): EventTime {
  if (format === 'event') return eventTime(raw, source, choice)
  const parsed = raw.trim() ? attempt(() => parseTime(raw, format)) : {}
  return { zone: utc, ms: parsed.value, error: parsed.error }
}

export default function Timestamp() {
  const t = useText()
  const locale = useLocale()

  const [format, setFormat] = useState<InputFormat>('s')
  const [selected, setSelected] = useState<Zone>(utc)
  const [value, setValue] = useState(() => showTime(now(), 's'))
  const [choice, setChoice] = useState<number>()
  const [mode, setMode] = useState<'offset' | 'diff'>('offset')
  const [amount, setAmount] = useState('1'),
    [unit, setUnit] = useState('86400')
  const [end, setEnd] = useState('')
  const [endChoice, setEndChoice] = useState<number>()
  const event = read(value, format, selected, choice)
  const time = event.ms
  const source = event.zone
  const localInfo =
    time !== undefined && format === 'event' && source.summer ? describe(time, source) : undefined
  const finish = read(end, format, source, endChoice)
  const base =
    time === undefined
      ? undefined
      : (event.wall ??
        (format === 'local' ? time - new Date(time).getTimezoneOffset() * 60000 : time))
  const math = attempt(() => {
    if (time === undefined) return
    if (mode === 'diff') return finish.ms
    if (!amount) return
    if (!/^[+-]?\d{1,12}$/.test(amount)) throw Error('请输入整数，用负数表示减去。')
    return checked(time + Number(amount) * Number(unit) * 1000)
  })
  const result = math.value
  function useTime(ms: number) {
    setValue(display(ms, format, source))
    setChoice(ms)
    if (format === 'event') setSelected(source)
  }
  function changeFormat(next: InputFormat, to = format === 'event' ? source : selected) {
    if (next === format && next !== 'event') return
    setFormat(next)
    setSelected(to)
    setChoice(time)
    setValue(time === undefined ? '' : display(time, next, to))
    setEndChoice(finish.ms)
    setEnd(finish.ms === undefined ? '' : display(finish.ms, next, to))
  }
  function chooseZone(z: Zone) {
    setSelected(z)
    if (event.wall !== undefined) setValue(wallText(event.wall))
    setChoice(undefined)
    setEndChoice(undefined)
  }
  function paste(e: ClipboardEvent<HTMLInputElement>) {
    const raw = e.clipboardData.getData('text').trim()
    if (format === 'event') return
    const parsed = eventTime(raw, utc)
    if (parsed.wall === undefined) return
    if (
      format !== 's' &&
      format !== 'ms' &&
      !/(?:Z|[a-z]{2,}|(?:UTC|GMT)[+-]\d{1,2}|[+-]\d\d:?\d\d|北京时间|\))$/i.test(raw)
    )
      return
    e.preventDefault()
    // The pasted zone may still need disambiguation. Keep the end instant explicit.
    setFormat('event')
    setSelected(utc)
    setEnd(finish.ms === undefined ? '' : new Date(finish.ms).toISOString())
    setEndChoice(undefined)
    setValue(raw)
    setChoice(undefined)
  }
  const table = time !== undefined && base !== undefined && (
    <WorldTimes
      ms={time}
      base={base}
      source={format === 'event' ? source.id : undefined}
      select={(z) => changeFormat('event', z)}
    />
  )
  return (
    <>
      <Header
        title={t('时间戳转换')}
        subtitle={t('换算 Unix 时间戳，或粘贴活动时间查看北京和各地的日期与时间。')}
      >
        <p>
          {t(
            '活动时间支持 2026-07-10 21:00 ET、Jul 10, 2026 9:00 PM PT 和 2026-07-10T21:00:00+05:30 等写法。请包含年份和日期。未写时区时使用所选公告时区。',
          )}
        </p>
        <p>
          {t(
            'ET、PT 等按城市和活动日期自动切换夏令时。EST、EDT 等明确缩写按固定偏移处理。修改公告时区时，输入的日期和时间保持不变。点击城市时，同一时刻会换算到当地。复制城市时间时会附带 UTC 偏移。',
          )}
        </p>
        <p>
          {t(
            '时区数据来自浏览器。活动时间遇到回拨时需确认具体时刻。原有本地时间模式取较早一次，也可附带偏移。时间戳支持十进制和 0x 十六进制，从 Unix 纪元至 UTC 9999 年底，精确到毫秒。一天按 24 小时计算。',
          )}
        </p>
      </Header>
      <Workbench>
        <Clock target={time} useNow={useTime} />
        <section>
          <Modes
            value={format}
            options={
              locale === 'en'
                ? modes.map(
                    ([key, label]) =>
                      [key, key === 's' ? 'Unix (s)' : key === 'ms' ? 'Unix (ms)' : label] as const,
                  )
                : modes
            }
            onChange={(next) => {
              if (next !== format) changeFormat(next)
            }}
            label={t('输入格式')}
          />
          {format === 'event' && <ZoneSelect event={event} onChange={chooseZone} />}
          <label>
            {t('输入时间')}
            <input
              value={value}
              spellCheck={false}
              autoComplete="off"
              onPaste={paste}
              placeholder={
                format === 'event'
                  ? '2026-07-10 9:00 PM ET'
                  : format === 's' || format === 'ms'
                    ? t('十进制、0x 十六进制或粘贴活动时间')
                    : 'YYYY-MM-DD HH:mm:ss.SSS'
              }
              onChange={(e) => {
                if (format === 'event') setSelected(source)
                setValue(e.target.value)
                setChoice(undefined)
              }}
            />
          </label>
          {format === 'event' ? (
            <>
              <Clarify event={event} choose={chooseZone} pick={setChoice} />
              {localInfo ? (
                <p>
                  {t('公告当地时间 ·')} {t(localInfo.code)} · UTC{offsetText(localInfo.offset)} ·{' '}
                  {localInfo.summer ? t('夏令时') : t('标准时（冬令时）')}
                </p>
              ) : (
                <p>{t('可直接输入 2026-07-10 9:00 PM ET，或选好公告时区再填日期和时间。')}</p>
              )}
            </>
          ) : (
            <>
              <Notice message={event.error} />
              <p>
                {t('本地时区 ·')} {zone}
              </p>
            </>
          )}
          {time !== undefined && base !== undefined && <BeijingTime ms={time} base={base} />}
        </section>
        {format === 'event' && table}
        <TimeResults ms={time} />
        <section>
          <Modes
            value={mode}
            options={[
              ['offset', '时间加减'],
              ['diff', '时间差'],
            ]}
            onChange={setMode}
          />
          {mode === 'offset' ? (
            <div className={css.bar}>
              <label>
                {t('偏移量（可为负数）')}
                <input value={amount} onChange={(e) => setAmount(e.target.value)} />
              </label>
              <div className={css.field}>
                {t('单位')}
                <Select
                  name={t('偏移单位')}
                  value={unit}
                  onChange={setUnit}
                  options={[
                    ['1', t('秒')],
                    ['60', t('分钟')],
                    ['3600', t('小时')],
                    ['86400', t('天')],
                  ]}
                />
              </div>
            </div>
          ) : (
            <label>
              {t('结束时间（')}
              {format === 'event'
                ? t('未注明时区时沿用公告时区')
                : t(modes.find(([k]) => k === format)?.[1] ?? '')}
              {t('）')}
              <input
                value={end}
                onChange={(e) => {
                  setEnd(e.target.value)
                  setEndChoice(undefined)
                }}
              />
            </label>
          )}
          {mode === 'diff' && format === 'event' ? (
            <Clarify
              event={finish}
              pick={setEndChoice}
              choose={(z) => {
                if (finish.wall !== undefined) {
                  const candidate = eventTime(wallText(finish.wall), z)
                  if (candidate.ms !== undefined)
                    setEnd(
                      wallText(finish.wall) + ' UTC' + offsetText(describe(candidate.ms, z).offset),
                    )
                  else setEnd(wallText(finish.wall) + ' ' + z.id)
                  setEndChoice(undefined)
                }
              }}
            />
          ) : (
            <Notice message={mode === 'diff' ? finish.error : math.error} />
          )}
          {result !== undefined &&
            time !== undefined &&
            (mode === 'offset' ? (
              <div>
                <Result
                  label={t('计算结果')}
                  value={
                    format === 'event' ? describe(result, source).iso : showTime(result, format)
                  }
                />
                <button className="quiet" onClick={() => useTime(result)}>
                  {t('用作输入时间')}
                </button>
              </div>
            ) : (
              <div>
                <Result
                  label={t('结束 − 输入')}
                  display={t(duration(result - time))}
                  value={duration(result - time)}
                />
                <Result label={t('总秒数')} value={String((result - time) / 1000)} />
              </div>
            ))}
        </section>
        {format !== 'event' && table}
      </Workbench>
    </>
  )
}
