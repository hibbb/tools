import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { requestWallet, WalletError, type Wallet, type WalletOption } from './provider'

const events = ['accountsChanged', 'chainChanged', 'disconnect'] as const

// A session belongs to the tool that opened it, never to the global discovery registry.
export function useWalletConnection(onReset?: (reason: string) => void) {
  const [wallet, setWallet] = useState<Wallet>()
  const [connecting, setConnecting] = useState(false)
  const callback = useRef(onReset)
  useLayoutEffect(() => {
    callback.current = onReset
  }, [onReset])
  const generation = useRef(0)
  const active = useRef(false)
  const cleanup = useRef<(() => void) | undefined>(undefined)
  const release = useCallback(() => {
    generation.current++
    active.current = false
    cleanup.current?.()
    cleanup.current = undefined
  }, [])
  const disconnect = useCallback(
    (reason = '') => {
      release()
      setConnecting(false)
      setWallet(undefined)
      callback.current?.(reason)
    },
    [release],
  )

  useEffect(() => {
    const hide = () => disconnect()
    window.addEventListener('pagehide', hide)
    return () => {
      window.removeEventListener('pagehide', hide)
      release()
    }
  }, [release, disconnect])

  async function connect(option: WalletOption) {
    if (active.current) throw new WalletError('请先完成或断开当前连接。')
    active.current = true
    setConnecting(true)
    const id = ++generation.current
    try {
      const next = await requestWallet(option)
      if (id !== generation.current) throw new WalletError('连接请求已失效。')
      const invalidate = () => {
        if (id === generation.current) disconnect('账户、网络或钱包连接已变化，请重新连接。')
      }
      cleanup.current = () => {
        for (const event of events) {
          try {
            next.provider.removeListener(event, invalidate)
          } catch {
            /* Ignore a detached extension. */
          }
        }
      }
      for (const event of events) next.provider.on(event, invalidate)
      if (id !== generation.current) throw new WalletError('连接请求已失效。')
      setWallet(next)
      return next
    } catch (error) {
      if (id === generation.current) {
        release()
        setConnecting(false)
      }
      throw error instanceof WalletError ? error : new WalletError('无法监听钱包状态，已停止连接。')
    } finally {
      if (id === generation.current) setConnecting(false)
    }
  }
  return { wallet, connect, connecting, disconnect }
}
