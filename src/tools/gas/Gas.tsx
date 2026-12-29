import { useLocale, useText } from '../../ui/language'
import { useEffect, useState } from 'react'
import { formatUnits } from 'viem'
import { Header } from '../../ui/Controls'
import { css, Result, Workbench, Notice } from '../../ui/Workbench'
import { manualPrice, priceLifetime, usdFee, type EthPrice } from './usd'
import { GasSource } from './GasSource'
import styles from './Gas.module.css'

const gwei = (n: bigint) => formatUnits(n, 9)
export default function Gas() {
  const t = useText()

  const [gas, setGas] = useState('21000')
  const [manual, setManual] = useState<string>()
  const units = /^[1-9]\d{0,11}$/.test(gas) ? BigInt(gas) : undefined
  const usage = (
    <div className={styles.usage}>
      <label>
        {t('Gas 用量')}
        <input inputMode="numeric" value={gas} onChange={(e) => setGas(e.target.value)} />
      </label>
      <Notice message={units === undefined ? '请输入最多 12 位的正整数。' : undefined} />
    </div>
  )
  return (
    <>
      <Header
        title="Gas Tracker"
        subtitle={t('追踪 Ethereum 基础费与优先费，按 Gas 用量估算 ETH 和 USD 费用。')}
      >
        <p>
          {t(
            '读取最近最多 12 个区块，分别取每块按 Gas 用量加权的 P10、P50、P90 优先费，再对各档取中位数，向下取整到 Wei。',
          )}
        </p>
        <p>
          {t(
            '参考单价为下一块基础费加优先费。钱包节点不支持历史查询时，使用当前基础费与节点报价。各档仅供比较，不保证成交时间，估算不含 Blob 费用。',
          )}
        </p>
        <p>
          {t(
            '每次刷新 Gas 都通过当前节点读取 Chainlink ETH/USD 链上参考价，报价按市场变化定期更新，超过 75 分钟失效。也可手动输入美元价格，仅在本页计算，刷新 Gas 不会覆盖手动值。',
          )}
        </p>
      </Header>
      <Workbench className={styles.dashboard}>
        <GasSource
          placeholder={
            <>
              <section className={styles.trend}>
                <h2>{t('基础费趋势')}</h2>
                <p>{t('查询成功后显示最近区块的基础费与优先费报价。')}</p>
              </section>
              <section className={styles.cost}>{usage}</section>
            </>
          }
        >
          {({ base, next, tips, history, fallback, spot }, block) => {
            const max = history.reduce((m, x) => (x > m ? x : m), 1n)
            return (
              <>
                <section className={styles.trend}>
                  <div className="row">
                    <div>
                      <p>{t('当前基础费 · Gwei')}</p>
                      <div className={css.metric}>{gwei(base)}</div>
                    </div>
                    {next !== undefined && (
                      <div>
                        <p>{t('下一块基础费 · Gwei')}</p>
                        <div className={css.metric}>{gwei(next)}</div>
                      </div>
                    )}
                  </div>
                  {history.length > 0 ? (
                    <div>
                      <div className={styles.chart} aria-label={t('历史基础费')}>
                        {history.map((v, i) => {
                          const label = `#${block.number - BigInt(history.length - 1 - i)} · ${gwei(v)} Gwei`
                          return (
                            <div
                              key={i}
                              title={label}
                              aria-label={label}
                              style={{ height: Math.max(2, Number((v * 100n) / max)) + '%' }}
                            />
                          )
                        })}
                      </div>
                      <p>
                        {t('最近')} {history.length} {t('块基础费 · 从左至右，最新在右')}
                      </p>
                    </div>
                  ) : (
                    <p>
                      {t('历史数据不可用，使用节点当前报价（')}
                      {fallback}
                      {t('）。')}
                    </p>
                  )}
                </section>
                <section className={styles.cost}>
                  {usage}
                  <Estimates
                    spot={spot}
                    manual={manual}
                    setManual={setManual}
                    units={units}
                    base={next ?? base}
                    tips={tips}
                    fallback={!!fallback}
                  />
                </section>
              </>
            )
          }}
        </GasSource>
      </Workbench>
    </>
  )
}

function Estimates({
  spot,
  manual,
  setManual,
  units,
  base,
  tips,
  fallback,
}: {
  spot?: EthPrice
  manual?: string
  setManual: (input?: string) => void
  units?: bigint
  base: bigint
  tips: bigint[]
  fallback: boolean
}) {
  const t = useText()
  const locale = useLocale()

  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!spot) return
    const update = () => setNow(Date.now())
    const timer = setTimeout(update, Math.max(0, spot.timestamp + priceLifetime - Date.now()))
    document.addEventListener('visibilitychange', update)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [spot])
  const expired = spot && now - spot.timestamp >= priceLifetime
  const custom = manual !== undefined
  const answer = custom ? manualPrice(manual) : expired ? undefined : spot?.answer
  return (
    <>
      <div className={styles.spot}>
        {custom ? (
          <strong>{t('手动价格')}</strong>
        ) : spot && !expired ? (
          <>
            <strong>ETH/USD · ${formatUnits(spot.answer, 8)}</strong>
            <span>
              Chainlink · {locale === 'en' && 'Updated '}
              {new Date(spot.timestamp).toLocaleString(locale)}
              {locale === 'zh-CN' && ' 更新'}
            </span>
          </>
        ) : (
          <span>{expired ? t('Chainlink 报价已过期') : t('Chainlink 报价不可用或已过期')}</span>
        )}
        <button className="quiet" onClick={() => setManual(custom ? undefined : '')}>
          {custom ? t('恢复 Chainlink') : t('手动输入价格')}
        </button>
      </div>
      <h2>{t('预估费用')}</h2>
      {custom && (
        <div>
          <label>
            {t('ETH/USD 手动价格')}
            <input
              inputMode="decimal"
              autoComplete="off"
              placeholder={t('1 ETH 对应的美元价格')}
              value={manual}
              onChange={(e) => setManual(e.target.value)}
            />
          </label>
          <Notice
            message={
              manual && !answer ? '请输入大于 0 的美元价格，最多 9 位整数和 8 位小数。' : undefined
            }
          />
        </div>
      )}
      <div>
        {tips.map((tip, i) => {
          const price = base + tip
          const fee = units === undefined ? undefined : price * units
          return (
            <div key={i} className={styles.fee}>
              <strong>
                {fallback ? t('当前报价') : t(['低 · P10', '中 · P50', '高 · P90'][i]!)}
              </strong>
              <div className={styles.rate}>
                <code>{gwei(price)} Gwei</code>
                <p>
                  {t('含优先费')} {gwei(tip)} Gwei
                </p>
              </div>
              <div className={styles.estimate}>
                <Result
                  label={t('预估费用 · ETH')}
                  value={fee === undefined ? undefined : formatUnits(fee, 18)}
                />
              </div>
              <strong className={styles.usd} aria-label={t('预估费用 · USD')}>
                {answer !== undefined && fee !== undefined ? usdFee(fee, answer) : '—'} USD
              </strong>
            </div>
          )
        })}
      </div>
    </>
  )
}
