import { useLocale, useText } from '../ui/language'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { WalletPicker, type WalletOption } from '../wallet'
import { css, Notice } from '../ui/Workbench'
import { freshHead, maxHeadAge, QueryError, snapshot, type Query, type Block } from './read'

type Props<T> = {
  query: Query<T>
  identity: string
  action: string
  disabled?: boolean
  poll?: boolean
  placeholder?: ReactNode
  children: (value: T, block: Block) => ReactNode
}
type Status<T> = {
  identity: string
  busy?: boolean
  result?: { value: T; block: Block }
  error?: string
}

export function Mainnet<T>({
  query,
  identity,
  action,
  disabled,
  poll,
  placeholder,
  children,
}: Props<T>) {
  const t = useText()
  const locale = useLocale()

  const [wallet, setWallet] = useState<WalletOption>()
  const [state, setState] = useState<Status<T>>()
  const [auto, setAuto] = useState(false)
  const active = useRef<AbortController | undefined>(undefined)
  const current = state?.identity === identity ? state : undefined
  const result = current?.result
  useEffect(() => {
    if (!result) return
    function expire() {
      if (!freshHead(result!.block.timestamp)) {
        setState((prev) =>
          prev?.result === result ? { identity, error: '节点区块已过期，请重新查询。' } : prev,
        )
      }
    }
    const timer = setTimeout(expire, Math.max(0, result.block.timestamp + maxHeadAge - Date.now()))
    document.addEventListener('visibilitychange', expire)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', expire)
    }
  }, [identity, result])
  function stop() {
    active.current?.abort()
    active.current = undefined
    setState(undefined)
    setAuto(false)
  }
  useEffect(() => {
    stop()
    return () => {
      active.current?.abort()
      active.current = undefined
    }
  }, [identity])
  useEffect(() => {
    if (!wallet) return
    const provider = wallet.provider
    function changed() {
      stop()
      setWallet(undefined)
      setState({ identity, error: '钱包网络已变更或连接已断开，请重新选择。' })
    }
    try {
      provider.on('chainChanged', changed)
      provider.on('disconnect', changed)
    } catch {
      changed()
    }
    return () => {
      for (const event of ['chainChanged', 'disconnect']) {
        try {
          provider.removeListener(event, changed)
        } catch {
          /* Extension unavailable. */
        }
      }
    }
  }, [wallet, identity])
  async function run() {
    if (!wallet || disabled || active.current) return
    const controller = new AbortController()
    active.current = controller
    setState({ identity, busy: true })
    try {
      const data = await snapshot(wallet.provider, controller.signal, query)
      if (!controller.signal.aborted) setState({ identity, result: data })
    } catch (e) {
      if (!controller.signal.aborted) {
        setAuto(false)
        setState({
          identity,
          error: e instanceof QueryError ? e.message : '查询失败，请核对输入、主网连接和节点支持。',
        })
      }
    } finally {
      if (active.current === controller) active.current = undefined
    }
  }
  useEffect(() => {
    if (!auto || !result) return
    const timer = setInterval(() => {
      if (!document.hidden) void run()
    }, 15000)
    return () => clearInterval(timer)
  }, [auto, result])
  return (
    <>
      <section>
        <div className="row">
          <h2>{t('Ethereum 主网')}</h2>
          <span className={css.chip}>{t('只读 · Chain ID 1')}</span>
        </div>
        <p>{t('通过所选钱包的 RPC 节点查询，节点可见查询内容。无需授权账户或签名。')}</p>
        <div className="row">
          {wallet ? (
            <div>
              <bdi>{wallet.name}</bdi>{' '}
              <button
                className="quiet"
                onClick={() => {
                  stop()
                  setWallet(undefined)
                }}
              >
                {t('更换')}
              </button>
            </div>
          ) : (
            <WalletPicker
              label={t('选择钱包节点')}
              onSelect={(choice) => {
                stop()
                setWallet(choice)
              }}
            />
          )}
          {current?.busy ? (
            <button className="quiet" onClick={stop}>
              {t('查询中 · 取消')}
            </button>
          ) : (
            <button className="primary" disabled={!wallet || disabled} onClick={() => void run()}>
              {t(action)}
            </button>
          )}
        </div>
        {poll && (
          <label className={css.check}>
            <input
              type="checkbox"
              disabled={!wallet}
              checked={auto}
              onChange={(e) => setAuto(e.target.checked)}
            />
            {t('首次查询后每 15 秒刷新，后台暂停')}
          </label>
        )}
        <Notice message={current?.error} />
        {result && (
          <p>
            {t('区块 #')}
            {String(result.block.number)} ·{' '}
            {new Date(result.block.timestamp).toLocaleString(locale)}
            {t('（本地时间）')}
          </p>
        )}
      </section>
      {result ? children(result.value, result.block) : placeholder}
    </>
  )
}
