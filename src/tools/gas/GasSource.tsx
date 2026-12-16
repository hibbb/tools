import { useEffect, useState, type ReactNode } from 'react'
import { Mainnet } from '../../chain/Mainnet'
import { css, Modes, Notice } from '../../ui/Workbench'
import { readFees, type publicFees } from './fees'

type Props = {
  placeholder: ReactNode
  children: (data: Awaited<ReturnType<typeof readFees>>, block: { number: bigint }) => ReactNode
}
type Quote = ReturnType<typeof publicFees> & { received: Date }

function PublicGas({ children, placeholder }: Props) {
  const [attempt, setAttempt] = useState(0)
  const [auto, setAuto] = useState(false)
  const [quote, setQuote] = useState<Quote | null>()
  function refresh() {
    setQuote(undefined)
    setAttempt((n) => n + 1)
  }
  useEffect(() => {
    let worker: Worker | undefined
    function stop() {
      clearTimeout(timeout)
      worker?.terminate()
    }
    function fail() {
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
          if (!data) return fail()
          stop()
          setQuote({ ...data, received: new Date() })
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
          <h2>Ethereum 主网 · PublicNode</h2>
          <button className="primary" disabled={quote === undefined} onClick={refresh}>
            {quote === undefined ? '查询中…' : '刷新 Gas'}
          </button>
        </div>
        <p>打开时自动查询一次。公共节点可见 IP，仅查询链 ID 和费用历史，无需钱包。</p>
        <label className={css.check}>
          <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />每 15
          秒刷新，后台暂停
        </label>
        {quote === null && <Notice message="公共节点查询失败，请刷新 Gas 或切换到钱包节点。" />}
        {quote && (
          <p>
            区块 #{String(quote.number)} · 查询于 {quote.received.toLocaleString()}（本地时间）
          </p>
        )}
      </section>
      {quote ? children(quote.value, quote) : placeholder}
    </>
  )
}

export function GasSource(props: Props) {
  const [source, setSource] = useState<'public' | 'wallet'>('public')
  return (
    <>
      <Modes
        label="查询来源"
        options={[
          ['public', '公共节点'],
          ['wallet', '钱包节点'],
        ]}
        value={source}
        onChange={setSource}
      />
      {source === 'public' ? (
        <PublicGas {...props} />
      ) : (
        <Mainnet identity="gas" query={readFees} action="刷新 Gas" poll {...props} />
      )}
    </>
  )
}
