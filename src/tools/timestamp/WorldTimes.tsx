import { useLocale, useText } from '../../ui/language'
import { useState } from 'react'
import { ArrowUpRight, ChevronDown, ChevronUp } from 'lucide-react'
import { CopyButton, Select } from '../../ui/Controls'
import { css, Notice } from '../../ui/Workbench'
import { attempt } from '../../chain/inputs'
import {
  beijing,
  dayChange,
  describe,
  offsetText,
  zoneLabel,
  zones,
  type EventTime,
  type Zone,
} from './zones'
import styles from './Timestamp.module.css'

export function ZoneSelect({
  event,
  onChange,
}: {
  event: EventTime
  onChange: (zone: Zone) => void
}) {
  const t = useText()

  const locale = useLocale()
  const selected = event.zone
  const list = selected.id.startsWith('fixed:') ? [selected, ...zones] : zones
  const options = list.map(
    (z) =>
      [
        z.id,
        locale === 'en' && z.id.startsWith('fixed:') && !z.code.startsWith('UTC')
          ? 'UTC' + offsetText(z.standard) + ' · ' + t(z.code) + ' · Fixed offset'
          : t(zoneLabel(z)),
      ] as const,
  )
  if (event.choices) options.unshift(['', t('请选择时区')])
  return (
    <div className={css.field}>
      {t('公告时区')}
      <Select
        name={t('公告时区')}
        value={event.choices ? '' : selected.id}
        options={options}
        onChange={(id) => {
          const z = list.find((item) => item.id === id)
          if (z) onChange(z)
        }}
      />
    </div>
  )
}

export function Clarify({
  event,
  choose,
  pick,
}: {
  event: EventTime
  choose: (zone: Zone) => void
  pick: (ms: number) => void
}) {
  const t = useText()

  const choices = event.choices ?? (event.alternative ? [event.alternative] : [])
  if (!event.error && !event.warning && !event.instants) return null
  return (
    <div className={styles.clarify}>
      <Notice message={event.error} />
      {event.warning && (
        <p role="status" className="status-text" data-tone="warning">
          {t(event.warning)}
        </p>
      )}
      {choices.map((z) => (
        <button key={z.id} onClick={() => choose(z)}>
          {event.alternative
            ? t('改用' + zoneLabel(z))
            : t(z.code) + ' · UTC' + offsetText(z.standard)}
        </button>
      ))}
      {event.instants && event.ms !== undefined && (
        <p>{t('此时刻在当地出现两次，已选中对应的 UTC 偏移。')}</p>
      )}
      {event.instants?.map((ms, index) => {
        const local = describe(ms, event.zone)
        const china = describe(ms, beijing)
        return (
          <button key={ms} aria-pressed={event.ms === ms} onClick={() => pick(ms)}>
            {index ? t('第二次') : t('第一次')} · {t(local.code)} UTC{offsetText(local.offset)}{' '}
            {t('· 北京')} {china.date} {china.time}
          </button>
        )
      })}
    </div>
  )
}

export function BeijingTime({ ms, base }: { ms: number; base: number }) {
  const t = useText()

  const { value } = attempt(() => describe(ms, beijing))
  if (!value) return <Notice message="此浏览器不支持北京时间换算。" />
  return (
    <div className={styles.beijing}>
      <div>
        <div className={styles.caption}>
          {t('北京时间 · UTC')}
          {offsetText(value.offset)}
        </div>
        <div className={styles.date}>
          <span>
            {value.date} {t(value.weekday)}
          </span>{' '}
          <b>{value.time}</b>{' '}
          {dayChange(value.wall, base) && (
            <span className={styles.badge}>{t(dayChange(value.wall, base))}</span>
          )}
        </div>
      </div>
      <CopyButton label={t('复制北京时间')} compact value={value.iso} />
    </div>
  )
}

const common = [
  'Asia/Shanghai',
  'UTC',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Singapore',
  'Asia/Tokyo',
]
export function WorldTimes({
  ms,
  base,
  source,
  select,
}: {
  ms: number
  base: number
  source?: string
  select: (z: Zone) => void
}) {
  const t = useText()

  const locale = useLocale()
  const [expanded, setExpanded] = useState(false)
  const rows = zones.filter((z) => expanded || common.includes(z.id) || z.id === source)
  return (
    <section className={styles.world}>
      <div className="row">
        <h2>{t('常用时区')}</h2>
        <button className="quiet" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? t('收起') : t('全部 ' + zones.length + ' 个时区')}
          {expanded ? <ChevronUp /> : <ChevronDown />}
        </button>
      </div>
      <p>{t('跨日相对输入日期。点击城市可将同一时刻转为该地时间后编辑。')}</p>
      <div>
        {rows.map((z) => {
          const { value: v } = attempt(() => describe(ms, z))
          if (!v)
            return (
              <p key={z.id}>
                {t(z.city)} {t('· 当前浏览器不支持')}
              </p>
            )
          const change = dayChange(v.wall, base)
          const [city, region] = (locale === 'en' && z.id === 'UTC' ? 'UTC' : t(z.city)).split(
            ' · ',
          )
          return (
            <div className={styles.row} key={z.id}>
              <div>
                <button
                  className={styles.city}
                  aria-label={t('用作输入 · ' + z.city)}
                  title={z.id}
                  onClick={() => select(z)}
                >
                  <span>
                    {city}
                    {region && (
                      <span className={styles.region}>
                        <span> · </span>
                        {region}
                      </span>
                    )}
                  </span>
                  <ArrowUpRight />
                </button>
                <small>
                  {z.alias && z.alias !== '北京时间' ? t(z.alias) + ' · ' : ''}
                  {locale === 'en' && z.id === 'UTC' ? t(z.city) : t(v.code)}
                  {z.summer &&
                    (v.summer ? t(' · 夏令时') : v.offset === z.standard ? t(' · 标准时') : '')}
                </small>
              </div>
              <div className={styles.offset}>UTC{offsetText(v.offset)}</div>
              <div className={styles.local}>
                <strong>{v.time}</strong>{' '}
                {change && <span className={styles.badge}>{t(change)}</span>}
                <small>
                  {v.date} {t(v.weekday)}
                </small>
              </div>
              <CopyButton label={t('复制' + z.city + '时间')} compact value={v.iso} />
            </div>
          )
        })}
      </div>
    </section>
  )
}
