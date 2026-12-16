import { useCallback, useEffect, useRef, useState } from 'react'
import type { Hex } from 'viem'
import { CheckError, SessionError, type Direction } from './contract'
import { BalanceError, balances, checkReceipt, preflight, preview, type Review } from './rpc'
import { useWalletConnection, WalletError, type Provider, type WalletOption } from '../../wallet'

type Tracking = {
  provider: Provider
  review: Review
  hash: Hex
  status: 'pending' | 'paused' | 'success' | 'failed' | 'unknown'
}
type Activity = '连接中' | '刷新余额中' | '模拟交易中' | '重新核验中' | '等待钱包确认'
function rejected(error: unknown) {
  return (error as { code?: unknown })?.code === 4001
}

export function useWeth(onSession: (active: boolean) => void) {
  const [funds, setFunds] = useState<Awaited<ReturnType<typeof balances>>>()
  const [review, setReview] = useState<Review>()
  const [activity, setActivity] = useState<Activity>()
  const [tracking, setTracking] = useState<Tracking>()
  const [uncertain, setUncertain] = useState(false)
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
  function connect(option: WalletOption) {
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
      const tx = await preflight(connection, review)
      if (!valid() || document.hidden || location.hash !== '#/weth')
        throw new CheckError('页面状态已变化，请重新预览。')
      const { provider } = connection
      setActivity('等待钱包确认')
      // Once sent, retain the hash even when accountsChanged arrives during the wallet prompt.
      try {
        const hash = await provider.request({ method: 'eth_sendTransaction', params: [tx] })
        if (typeof hash !== 'string' || !/^0x[\da-fA-F]{64}$/.test(hash) || BigInt(hash) === 0n)
          throw new Error()
        setTracking({ provider, review, hash: hash as Hex, status: 'pending' })
      } catch (err) {
        if (rejected(err)) setError('已取消交易。')
        else setUncertain(true)
      }
    })
  }

  useEffect(() => {
    if (!tracking || tracking.status !== 'pending') return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    let attempts = 0
    const check = async () => {
      try {
        const status = await checkReceipt(tracking.provider, tracking.hash, tracking.review)
        if (stopped) return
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
        if (!stopped) setTracking({ ...tracking, status: status === 'pending' ? 'paused' : status })
      } catch {
        if (!stopped) setTracking({ ...tracking, status: 'paused' })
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
    resume: () => {
      if (tracking?.status === 'paused' || tracking?.status === 'unknown')
        setTracking({ ...tracking, status: 'pending' })
    },
  }
}
