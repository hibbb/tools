import { useLocale, useText } from '../../ui/language'
import { useEffect, useState, type ReactNode } from 'react'
import styles from './Gas.module.css'
import { Mainnet } from '../../chain/Mainnet'
import { css, Modes, Notice } from '../../ui/Workbench'
import { quoteLifetime, readFees, type publicFees } from './fees'

type Props = {
  placeholder: ReactNode
  children: (data: Awaited<ReturnType<typeof readFees>>, block: { number: bigint }) => ReactNode
}
type Quote = ReturnType<typeof publicFees>

function PublicGas({ children, placeholder }: Props) {
  const t = useText()
  const locale = useLocale()

  const [attempt, setAttempt] = useState(0)
  const [auto, setAuto] = useState(false)
  const [quote, setQuote] = useState<Quote | 'expired' | null>()
  function refresh() {
    setQuote(undefined)
    setAttempt((n) => n + 1)
  }
  useEffect(() => {
    let worker: Worker | undefined
    let stopped = false
    function stop() {
      stopped = true
      clearTimeout(timeout)
      worker?.terminate()
    }
    function fail() {
      if (stopped) return
      stop()
      setAuto(false)
      setQuote(null)
    }
    const timeout = setTimeout(fail, 15000)
    const start = setTimeout(() => {
      try {
        worker = new Worker(new URL('./gas.worker.ts', import.meta.url), { type: 'module' })
        worker.onerror = fail
        worker.onmessageerror = fail
        worker.onmessage = ({ data }: MessageEvent<ReturnType<typeof publicFees> | null>) => {
          if (stopped) return
          if (!data) return fail()
          stop()
          setQuote(data)
        }
      } catch {
        fail()
      }
    }, 0)
    return () => {
      clearTimeout(start)
      stop()
    }
  }, [attempt])
  useEffect(() => {
    if (!quote || quote === 'expired') return
    const expires = quote.timestamp + quoteLifetime
    function check() {
      if (Date.now() >= expires) {
        if (auto && !document.hidden) refresh()
        else setQuote('expired')
      }
    }
    const expiry = setTimeout(check, Math.max(0, expires - Date.now()))
    document.addEventListener('visibilitychange', check)
    return () => {
      clearTimeout(expiry)
      document.removeEventListener('visibilitychange', check)
    }
  }, [quote, auto])
  useEffect(() => {
    if (!auto || !quote) return
    const timer = setInterval(() => {
      if (!document.hidden) refresh()
    }, 15000)
    return () => clearInterval(timer)
  }, [auto, quote])
  return (
    <>
      <section>
        <div className="row">
          <h2>{t('Ethereum 主网 · PublicNode')}</h2>
          <button className="primary" disabled={quote === undefined} onClick={refresh}>
            {quote === undefined ? t('查询中…') : t('刷新 Gas')}
          </button>
        </div>
        <p>
          {t(
            '打开时自动查询一次。公共节点可见 IP，查询主网区块、费用和 Chainlink 参考价，无需钱包。',
          )}
        </p>
        <label className={css.check}>
          <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
          {t('每 15 秒刷新，后台暂停')}
        </label>
        {quote === null && (
          <Notice message="公共节点查询失败或区块时间异常，请核对系统时间、刷新 Gas 或切换到钱包节点。" />
        )}
        {quote === 'expired' && <Notice message="报价已超过 5 分钟，请刷新 Gas。" />}
        {quote && quote !== 'expired' && (
          <p>
            {t('区块 #')}
            {String(quote.number)} {t('· 区块时间')}{' '}
            {new Date(quote.timestamp).toLocaleString(locale)}
            {t('（本地时间）')}
          </p>
        )}
      </section>
      {quote && quote !== 'expired' ? children(quote.value, quote) : placeholder}
    </>
  )
}

export function GasSource(props: Props) {
  const t = useText()

  const [source, setSource] = useState<'public' | 'wallet'>('public')
  return (
    <>
      <div className={styles.sources}>
        <Modes
          label={t('查询来源')}
          options={[
            ['public', '公共节点'],
            ['wallet', '钱包节点'],
          ]}
          value={source}
          onChange={setSource}
        />
      </div>
      {source === 'public' ? (
        <PublicGas {...props} />
      ) : (
        <Mainnet identity="gas" query={readFees} action={t('刷新 Gas')} poll {...props} />
      )}
    </>
  )
}
