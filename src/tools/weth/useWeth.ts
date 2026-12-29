import { onTransactionPage } from '../../app/routes'
import type { Hex } from 'viem'
import { useText } from '../../ui/language'
import { useCallback, useEffect, useRef, useState } from 'react'
import { transactionHash, type TransactionSession } from '../../chain/transactionSession'
import { wethSessions } from './session'
import { CheckError, SessionError, type Direction } from './contract'
import {
  BalanceError,
  balances,
  checkReceipt,
  preflight,
  preview,
  type Review,
  type Intent,
} from './rpc'
import { useWalletConnection, WalletError, type Provider, type WalletOption } from '../../wallet'

type Tracking = {
  candidate?: Hex
  provider?: Provider
  session: TransactionSession<Intent>
  status: 'pending' | 'paused' | 'success' | 'failed' | 'unknown'
}
type Activity = '连接中' | '刷新余额中' | '模拟交易中' | '重新核验中' | '等待钱包确认'
function rejected(error: unknown) {
  return (error as { code?: unknown })?.code === 4001
}

export function useWeth(onSession: (active: boolean) => void) {
  const t = useText()
  const [funds, setFunds] = useState<Awaited<ReturnType<typeof balances>>>()
  const [review, setReview] = useState<Review>()
  const [activity, setActivity] = useState<Activity>()
  const [tracking, setTracking] = useState<Tracking | undefined>(() => {
    const saved = wethSessions.read()
    return saved ? { session: saved, status: 'paused' } : undefined
  })
  const uncertain = tracking?.status === 'paused' && !tracking.session.hash
  const [error, setError] = useState('')
  const busy = useRef(false)
  const epoch = useRef(0)
  const waiting = tracking?.status === 'pending' || tracking?.status === 'paused'
  const locked = !!activity || waiting || uncertain || tracking?.status === 'unknown'
  const guarded =
    waiting || activity === '等待钱包确认' || uncertain || tracking?.status === 'unknown'
  const onReset = useCallback((reason: string) => {
    epoch.current++
    setFunds(undefined)
    setReview(undefined)
    setError(reason)
  }, [])
  const { wallet: connection, connect: authorize, disconnect: reset } = useWalletConnection(onReset)
  useEffect(
    () => () => {
      epoch.current++
    },
    [],
  )
  useEffect(() => {
    onSession(guarded)
    if (!guarded) return
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [guarded, onSession])

  useEffect(
    () =>
      wethSessions.subscribe(() => {
        const saved = wethSessions.read()
        if (
          tracking?.status === 'paused' &&
          saved?.id === tracking.session.id &&
          saved.hash &&
          saved.hash !== tracking.session.hash
        )
          setTracking({ ...tracking, session: saved })
      }),
    [tracking],
  )
  // Serialise requests. A wallet event invalidates any reads or simulation in flight.
  async function run(label: Activity, action: (valid: () => boolean) => Promise<void>) {
    if (busy.current || locked) return
    busy.current = true
    const id = epoch.current
    const valid = () => epoch.current === id
    setActivity(label)
    setError('')
    if (label !== '连接中') setFunds(undefined)
    if (label !== '重新核验中') setReview(undefined)
    if (label !== '刷新余额中') setTracking(undefined)
    try {
      await action(valid)
    } catch (err) {
      if (valid()) {
        const message =
          err instanceof CheckError || err instanceof WalletError
            ? err.message
            : rejected(err)
              ? '已取消钱包请求。'
              : '钱包请求或交易模拟失败，请检查网络和余额。'
        if (label === '连接中' || err instanceof SessionError || err instanceof WalletError)
          reset(message)
        else {
          if (err instanceof BalanceError) setFunds(err.funds)
          setError(message)
        }
      }
    } finally {
      if (label === '重新核验中') setReview(undefined)
      busy.current = false
      setActivity(undefined)
    }
  }
  async function connect(option: WalletOption) {
    if (tracking && (waiting || tracking.status === 'unknown')) {
      if (busy.current || activity) return
      busy.current = true
      setActivity('连接中')
      setError('')
      try {
        const wallet = await authorize(option)
        if (wallet.account !== tracking.session.payload.account) {
          reset('请连接发起原交易的账户。')
          return
        }
        setTracking({ ...tracking, provider: wallet.provider })
      } catch (e) {
        reset(e instanceof Error ? e.message : '连接钱包失败。')
      } finally {
        busy.current = false
        setActivity(undefined)
      }
      return
    }
    return run('连接中', async (valid) => {
      const wallet = await authorize(option)
      if (!valid()) return
      const result = await balances(wallet)
      if (valid()) setFunds(result)
    })
  }
  function refresh() {
    if (!connection) return
    return run('刷新余额中', async (valid) => {
      const funds = await balances(connection)
      if (valid()) setFunds(funds)
    })
  }
  function prepare(direction: Direction, amount: bigint) {
    if (!connection) return
    return run('模拟交易中', async (valid) => {
      const quote = await preview(connection, { account: connection.account, direction, amount })
      if (valid()) {
        setReview(quote.review)
        setFunds(quote.funds)
      }
    })
  }
  function send() {
    if (!connection || !review) return
    return run('重新核验中', async (valid) => {
      const { tx, after } = await preflight(connection, review)
      if (!valid() || document.hidden || !onTransactionPage('weth'))
        throw new CheckError('页面状态已变化，请重新预览。')
      const { provider } = connection
      let saved: TransactionSession<Intent>
      try {
        saved = await wethSessions.begin({
          account: review.account,
          direction: review.direction,
          amount: review.amount,
          after,
        })
      } catch (e) {
        throw new CheckError(e instanceof Error ? e.message : '无法保存本地交易进度。')
      }
      if (
        !valid() ||
        Date.now() >= review.expires ||
        document.hidden ||
        !onTransactionPage('weth')
      ) {
        wethSessions.cancel(saved)
        throw new CheckError('页面状态已变化，请重新预览。')
      }
      setTracking({ provider, session: saved, status: 'pending' })
      setActivity('等待钱包确认')
      try {
        const hash = transactionHash(
          await provider.request({ method: 'eth_sendTransaction', params: [tx] }),
        )
        if (!hash) throw Error()
        try {
          saved = wethSessions.update(saved, 'pending', hash)
        } catch {
          saved = { ...saved, hash, phase: 'pending' }
          setError('保存交易哈希失败，请复制哈希。')
        }
        setTracking({ provider, session: saved, status: 'pending' })
      } catch (err) {
        if (rejected(err)) {
          try {
            wethSessions.cancel(saved)
          } catch {
            /* unavailable storage */
          }
          setTracking(undefined)
          setError('已取消交易。')
        } else setTracking({ provider, session: saved, status: 'paused' })
      }
    })
  }

  useEffect(() => {
    if (
      !tracking ||
      tracking.status !== 'pending' ||
      !(tracking.candidate ?? tracking.session.hash) ||
      !tracking.provider
    )
      return
    const hash = (tracking.candidate ?? tracking.session.hash)!,
      provider = tracking.provider
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    let attempts = 0
    let saved = tracking.session
    const check = async () => {
      try {
        const status = await checkReceipt(provider, hash, saved.payload, saved.hash, (nonce) => {
          if (stopped) return
          saved = wethSessions.update(
            { ...saved, payload: { ...saved.payload, nonce } },
            'pending',
            hash,
          )
        })
        if (stopped) return
        if (status === 'unbound') {
          setTracking({ ...tracking, candidate: hash, status: 'paused' })
          setError('无法核对原交易的 nonce，请在钱包中核实原交易和替换交易，勿重复发送。')
          return
        }
        if (status === 'pending' && ++attempts < 24) {
          timer = setTimeout(check, 5000)
          return
        }
        if (connection && (status === 'success' || status === 'failed')) {
          const id = epoch.current
          try {
            const funds = await balances(connection)
            if (!stopped && id === epoch.current) setFunds(funds)
          } catch (err) {
            if (!stopped && id === epoch.current) {
              if (err instanceof SessionError || err instanceof WalletError) reset(err.message)
              else {
                setFunds(undefined)
                setError('余额刷新失败，请手动刷新。')
              }
            }
          }
        }
        if (!stopped) {
          if (status === 'success' || status === 'failed')
            try {
              wethSessions.remove(tracking.session.id)
            } catch {
              /* receipt verified */
            }
          setTracking({
            ...tracking,
            session: status === 'success' || status === 'failed' ? { ...saved, hash } : saved,
            candidate: undefined,
            status: status === 'pending' ? 'paused' : status,
          })
        }
      } catch {
        if (!stopped)
          setTracking({ ...tracking, session: saved, candidate: undefined, status: 'paused' })
      }
    }
    void check()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [tracking, connection, reset])

  function edit() {
    setError('')
    setReview(undefined)
    if (!locked) setTracking(undefined)
  }
  function resume(hashInput = '') {
    if (!tracking || !connection || connection.account !== tracking.session.payload.account) return
    const hash = transactionHash(hashInput.trim() || tracking.session.hash)
    if (!hash) return
    setError('')
    setTracking({ ...tracking, candidate: hash, provider: connection.provider, status: 'pending' })
  }
  function discardProgress() {
    if (!tracking || !window.confirm(t('请先在钱包或区块浏览器核对交易结果。确定清除本地进度吗？')))
      return
    try {
      wethSessions.remove(tracking.session.id)
    } catch {
      setError('无法清除本地交易进度。')
      return
    }
    setTracking(undefined)
    setError('')
    setReview(undefined)
  }
  return {
    connection: connection && { ...connection, eth: funds?.eth, weth: funds?.weth },
    review,
    activity,
    tracking,
    uncertain,
    locked,
    error,
    connect,
    refresh,
    prepare,
    send,
    edit,
    disconnect: () => reset(),
    resume,
    discardProgress,
  }
}
