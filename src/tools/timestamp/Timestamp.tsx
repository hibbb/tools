import { useState, useEffect } from 'react'
import { Header, Select } from '../../ui/Controls'
import { css, Modes, Result, Notice, Workbench } from '../../ui/Workbench'
import { parseTime, checked, showTime, duration, type Format } from './time'

const formats = [
  ['s', 'Unix 秒'],
  ['ms', 'Unix 毫秒'],
  ['local', '本地时间'],
  ['utc', 'UTC'],
] as const
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
function now() {
  return Math.floor(Date.now() / 1000) * 1000
}

function TimeResults({ ms }: { ms?: number }) {
  return (
    <section className={css.results}>
      {formats.map(([k, label]) => (
        <Result key={k} label={label} value={ms === undefined ? undefined : showTime(ms, k)} />
      ))}
      <Result
        label="Hex 秒"
        value={ms === undefined || ms % 1000 ? undefined : '0x' + (ms / 1000).toString(16)}
        display={ms !== undefined && ms % 1000 ? '含毫秒，无整数秒表示' : undefined}
      />
      <Result label="Hex 毫秒" value={ms === undefined ? undefined : '0x' + ms.toString(16)} />
    </section>
  )
}
function Clock({ target, useNow }: { target?: number; useNow: (ms: number) => void }) {
  const [time, setTime] = useState(now)
  useEffect(() => {
    const timer = setInterval(() => setTime(now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <section>
      <div className="row">
        <div>
          <p>当前 Unix 秒</p>
          <div className={css.metric}>{time / 1000}</div>
        </div>
        <button className="primary" onClick={() => useNow(now())}>
          使用当前时间
        </button>
      </div>
      {target !== undefined && (
        <p>
          {target > time ? '倒计时 ' : target < time ? '已过去 ' : '当前时刻 '}
          {duration(Math.abs(target - time))}
        </p>
      )}
    </section>
  )
}
export default function Timestamp() {
  const [format, setFormat] = useState<Format>('s')
  const [value, setValue] = useState(() => showTime(now(), 's'))
  const [mode, setMode] = useState<'offset' | 'diff'>('offset')
  const [amount, setAmount] = useState('1'),
    [unit, setUnit] = useState('86400')
  const [end, setEnd] = useState('')
  let time: number | undefined, result: number | undefined, error, mathError
  try {
    if (value.trim()) time = parseTime(value, format)
  } catch (e) {
    error = (e as Error).message
  }
  try {
    if (time !== undefined) {
      if (mode === 'diff') {
        if (end.trim()) result = parseTime(end, format)
      } else if (amount) {
        if (!/^[+-]?\d{1,12}$/.test(amount)) throw Error('请输入整数，用负数表示减去。')
        result = checked(time + Number(amount) * Number(unit) * 1000)
      }
    }
  } catch (e) {
    mathError = (e as Error).message
  }
  function changeFormat(next: Format) {
    if (next === format) return
    setFormat(next)
    setValue(time === undefined ? '' : showTime(time, next))
    if (end) {
      try {
        setEnd(showTime(parseTime(end, format), next))
      } catch {
        setEnd('')
      }
    }
  }
  return (
    <>
      <Header title="时间戳转换" subtitle="在 Unix 秒、毫秒、UTC 与本地时间之间换算。">
        <p>
          时间戳可使用十进制或 0x 十六进制。日期示例为 2026-01-01
          00:00:00.000。本地时区取自浏览器，夏令时回拨时，未注明偏移的重复时间取较早一次。
        </p>
        <p>
          支持从 Unix 纪元至 UTC 9999 年底，精确到毫秒。按固定时长加减，一天为 24
          小时。倒计时以输入时间为目标，按设备时钟每秒刷新。
        </p>
      </Header>
      <Workbench>
        <Clock target={time} useNow={(ms) => setValue(showTime(ms, format))} />
        <section>
          <Modes value={format} options={formats} onChange={changeFormat} label="输入格式" />
          <label>
            输入时间
            <input
              value={value}
              placeholder={
                format === 's' || format === 'ms'
                  ? '十进制或 0x 十六进制'
                  : 'YYYY-MM-DD HH:mm:ss.SSS'
              }
              onChange={(e) => setValue(e.target.value)}
            />
          </label>
          <Notice message={error} />
          <p>本地时区 · {zone}</p>
        </section>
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
                偏移量（可为负数）
                <input value={amount} onChange={(e) => setAmount(e.target.value)} />
              </label>
              <div className={css.field}>
                单位
                <Select
                  name="偏移单位"
                  value={unit}
                  onChange={setUnit}
                  options={[
                    ['1', '秒'],
                    ['60', '分钟'],
                    ['3600', '小时'],
                    ['86400', '天'],
                  ]}
                />
              </div>
            </div>
          ) : (
            <label>
              结束时间（{formats.find(([k]) => k === format)?.[1]}）
              <input value={end} onChange={(e) => setEnd(e.target.value)} />
            </label>
          )}
          <Notice message={mathError} />
          {result !== undefined &&
            time !== undefined &&
            (mode === 'offset' ? (
              <div>
                <Result label="计算结果" value={showTime(result, format)} />
                <button className="quiet" onClick={() => setValue(showTime(result, format))}>
                  用作输入时间
                </button>
              </div>
            ) : (
              <div>
                <Result label="结束 − 输入" value={duration(result - time)} />
                <Result label="总秒数" value={String((result - time) / 1000)} />
              </div>
            ))}
        </section>
      </Workbench>
    </>
  )
}
