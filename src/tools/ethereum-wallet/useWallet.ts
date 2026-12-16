import { useLayoutEffect, useEffect, useRef, useState, useCallback } from 'react'
import type { Account, Command, Params, Words, Secret, ResponseMessage } from './model'

type Batch = { accounts: Account[]; words: Words; params: Params }
export function useWallet(onSession: (active: boolean) => void) {
  const worker = useRef<Worker | null>(null)
  const ticket = useRef(0)
  const revealTicket = useRef(0)
  const [batch, setBatch] = useState<Batch>()
  const [secret, setSecret] = useState<{ field: Secret; value: string }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const hide = useCallback(() => {
    revealTicket.current = 0
    setSecret(undefined)
  }, [])
  const clear = useCallback(() => {
    ticket.current++
    worker.current?.terminate()
    worker.current = null
    setBusy(false)
    setBatch(undefined)
    setError('')
    hide()
    onSession(false)
  }, [onSession, hide])
  useLayoutEffect(() => {
    function visibility() {
      if (document.hidden) hide()
    }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', clear)
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', clear)
      worker.current?.terminate()
      worker.current = null
    }
  }, [clear, hide])
  useEffect(() => {
    if (!secret) return
    const timer = setTimeout(hide, 30000)
    return () => clearTimeout(timer)
  }, [secret, hide])
  useEffect(() => {
    if (!batch) return
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [batch])

  function submit(command: Command) {
    if (busy) return
    hide()
    setError('')
    function fail() {
      clear()
      setError('钱包计算失败，已清空会话。请在 HTTPS 或 localhost 下重试。')
    }
    try {
      const channel =
        worker.current ??
        new Worker(new URL('./wallet.worker.ts', import.meta.url), { type: 'module' })
      worker.current = channel
      const id = ++ticket.current
      if (command.type === 'reveal') revealTicket.current = id
      setBusy(command.type !== 'reveal')
      channel.onerror = (e) => {
        e.preventDefault()
        if (worker.current === channel) fail()
      }
      channel.onmessageerror = () => {
        if (worker.current === channel) fail()
      }
      channel.onmessage = ({ data }: MessageEvent<ResponseMessage>) => {
        if (worker.current !== channel || data.id !== id) return
        setBusy(false)
        if (data.type === 'error') {
          fail()
          return
        }
        if (data.type === 'secret') {
          if (revealTicket.current === id && !document.hidden)
            setSecret({ field: data.field, value: data.value })
        } else if (command.type !== 'reveal') {
          setBatch({
            accounts: data.accounts,
            params: command.params,
            words: command.type === 'generate' ? command.words : batch!.words,
          })
          onSession(true)
        }
      }
      channel.postMessage({ ...command, id })
    } catch {
      fail()
    }
  }
  return { batch, secret, busy, error, hide, clear, submit }
}
