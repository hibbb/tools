import { mainnetBitcoin } from '../../chain/bitcoin'
import { useText } from '../../ui/language'
import type { Plan } from './inspect'
import { Fragment, useId, useLayoutEffect, useRef, useState } from 'react'
import { getAddress, zeroAddress, type Hex } from 'viem'
import { CopyButton, Select } from '../../ui/Controls'
import { css, Notice, Result } from '../../ui/Workbench'
import { chains } from '../ens/records'
import {
  canonicalRecords,
  exportRecords,
  evmCoin,
  importRecords,
  recordKey,
  type RecordEntry,
  type RecordSelector,
} from './contracts'
import { defaultCoin, effectiveAddress, supportedResolver } from './records'
import styles from './Upgrade.module.css'

function recordLabel(r: RecordSelector, t: (text: string) => string) {
  if (r.kind === 'text')
    return (
      t('文本 · ') +
      JSON.stringify(r.key).replace(
        /[\u202a-\u202e\u2066-\u2069]/g,
        (c) => '\\u' + c.charCodeAt(0).toString(16),
      )
    )
  if (r.kind === 'contenthash') return 'Contenthash'
  if (r.coin === defaultCoin) return t('默认 EVM 地址')
  return (chains.get(Number(r.coin))?.label ?? 'Coin type') + ' · ' + r.coin
}
function display(r: RecordEntry) {
  if (r.kind === 'address' && evmCoin(r.coin) && r.value.length === 42)
    try {
      return getAddress(r.value)
    } catch {
      /* raw value */
    }
  return r.value
}
export function addressSummary(records: RecordEntry[], coin: bigint, fallback = true) {
  const { value, inherited } = effectiveAddress(records, coin, fallback)
  if (!value) return '未设置'
  const address = value === zeroAddress ? '零地址（不可收款）' : getAddress(value)
  return inherited ? '默认回退 · ' + address : address
}
export function AddressChanges({ plan }: { plan: Plan }) {
  const t = useText()
  const changes = plan.coins
    .filter((coin) => evmCoin(coin) && coin !== 60n)
    .map((coin) => {
      const before = addressSummary(
        plan.sourceRecords,
        coin,
        supportedResolver(plan.resolver) === 'public3',
      )
      const after = addressSummary(plan.records, coin)
      if (before === after) return null
      return (
        <Result
          key={String(coin)}
          tone="warning"
          label={recordLabel({ kind: 'address', coin }, t)}
          display={
            <>
              {t(before)}
              <br />→ {t(after)}
            </>
          }
        />
      )
    })
  return <>{changes}</>
}
export function RecordList({ records }: { records: RecordEntry[] }) {
  const t = useText()

  return (
    <div className={styles.compact}>
      {records.length ? (
        records.map((r) => (
          <Fragment key={recordKey(r)}>
            <Result label={recordLabel(r, t)} value={display(r)} />
            {r.kind === 'address' && r.coin === 0n && (
              <Result label="BTC · Mainnet" value={mainnetBitcoin(r.value)} />
            )}
          </Fragment>
        ))
      ) : (
        <p>{t('本清单没有记录。')}</p>
      )}
    </div>
  )
}
export function RecordEditor({
  records,
  original,
  onChange,
  disabled,
  onLookup,
}: {
  records: RecordEntry[]
  original: RecordEntry[]
  onChange: (entries: RecordEntry[]) => void
  disabled: boolean
  onLookup: (selector: RecordSelector) => void
}) {
  const t = useText()

  const id = useId()
  const [kind, setKind] = useState<RecordEntry['kind']>('address')
  const [key, setKey] = useState('60'),
    [value, setValue] = useState(''),
    [error, setError] = useState('')
  const revision = useRef(0)
  useLayoutEffect(() => {
    return () => {
      revision.current++
    }
  }, [records, disabled])
  async function importClipboard() {
    const current = ++revision.current
    try {
      const next = importRecords(await navigator.clipboard.readText())
      if (current === revision.current) {
        onChange(next)
        setError('')
      }
    } catch {
      if (current === revision.current)
        setError('无法导入，请将有效的记录 JSON 复制到剪贴板后重试。')
    }
  }
  function replace(index: number, value: string) {
    onChange(records.map((r, i) => (i === index ? ({ ...r, value } as RecordEntry) : r)))
  }
  function submit(lookup: boolean) {
    try {
      if (kind === 'address' && (!/^(0|[1-9]\d*)$/.test(key) || BigInt(key) >= 2n ** 256n))
        throw Error('请输入有效的十进制 coin type。')
      const selector: RecordSelector =
        kind === 'address'
          ? { kind, coin: BigInt(key) }
          : kind === 'text'
            ? { kind, key }
            : { kind }
      if (lookup) onLookup(selector)
      else {
        const entry: RecordEntry =
          selector.kind === 'text' ? { ...selector, value } : { ...selector, value: value as Hex }
        onChange(canonicalRecords([...records, entry]))
        setValue('')
      }
      setError('')
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : '记录格式无效。')
    }
  }
  let packed = ''
  try {
    packed = exportRecords(records)
  } catch {
    // An unfinished edit cannot be exported as a verified-format record list.
  }
  return (
    <>
      {records.some((r) => r.kind === 'address' && r.coin === 0n) && (
        <p data-tone="warning">{t('脚本不包含网络信息，请核对原始 Bitcoin 主网收款地址。')}</p>
      )}
      <div className={styles.recordRows}>
        {records.map((r, i) => {
          const before = original.find((row) => recordKey(row) === recordKey(r))
          return (
            <div key={recordKey(r)} className={styles.recordRow}>
              <label htmlFor={id + i}>
                {recordLabel(r, t)}
                {before?.value !== r.value ? t(' · 已修改/新增') : ''}
              </label>
              {r.kind === 'text' ? (
                <textarea
                  id={id + i}
                  rows={1}
                  value={r.value}
                  disabled={disabled}
                  onChange={(e) => replace(i, e.target.value)}
                />
              ) : (
                <input
                  id={id + i}
                  value={r.value}
                  disabled={disabled}
                  spellCheck={false}
                  onChange={(e) => replace(i, e.target.value)}
                />
              )}
              <button
                className="quiet"
                data-tone="danger"
                disabled={disabled}
                onClick={() => onChange(records.filter((_, index) => i !== index))}
              >
                {t('移除')}
              </button>
              {r.kind === 'address' && r.coin === 0n && (
                <div className={styles.recordOriginal}>
                  <Result
                    label="BTC · Mainnet"
                    display={mainnetBitcoin(r.value) ?? t('未验证，勿用于收款')}
                  />
                </div>
              )}
              {before && before.value !== r.value && (
                <div className={styles.recordOriginal}>
                  <Result label={t('原始值')} tone="warning" value={display(before)} />
                </div>
              )}
            </div>
          )
        })}
      </div>
      {original
        .filter((r) => !records.some((row) => recordKey(row) === recordKey(r)))
        .map((r) => (
          <Result
            key={recordKey(r)}
            label={t('将移除 · ') + recordLabel(r, t)}
            tone="danger"
            value={display(r)}
          />
        ))}
      {!disabled && (
        <>
          <div className={styles.recordActions}>
            <label>
              {t('记录类型')}
              <Select
                className={css.fieldSelect}
                name={t('记录类型')}
                value={kind}
                options={[
                  ['address', t('地址（Hex）')],
                  ['text', t('文本')],
                  ['contenthash', t('内容哈希（Hex）')],
                ]}
                onChange={(value) => {
                  setKind(value as RecordEntry['kind'])
                  setKey(value === 'address' ? '60' : '')
                  setValue('')
                  setError('')
                }}
              />
            </label>
            {kind !== 'contenthash' && (
              <label>
                {kind === 'address' ? t('Coin type（十进制）') : t('文本键')}
                <input value={key} onChange={(e) => setKey(e.target.value)} />
              </label>
            )}
            <label>
              {t('新记录值')}
              <input value={value} onChange={(e) => setValue(e.target.value)} />
            </label>
            <button className="quiet" disabled={!value} onClick={() => submit(false)}>
              {t('添加')}
            </button>
            {kind !== 'contenthash' && (
              <button className="quiet" disabled={!key} onClick={() => submit(true)}>
                {t('查询原值并重载')}
              </button>
            )}
          </div>
          <div className={styles.inline}>
            {packed && <CopyButton value={packed} label={t('复制记录清单')} />}
            <button className="quiet" onClick={() => void importClipboard()}>
              {t('从剪贴板导入清单')}
            </button>
          </div>
          <Notice message={error} />
        </>
      )}
    </>
  )
}
