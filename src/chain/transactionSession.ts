import type { Hex } from 'viem'

export type TransactionPhase = 'awaiting' | 'pending' | 'prepared'
export type TransactionSession<T> = {
  id: string
  phase: TransactionPhase
  hash?: Hex
  payload: T
  updatedAt: number
}

export function validTransactionHash(value: unknown): value is Hex {
  return typeof value === 'string' && /^0x[0-9a-f]{64}$/i.test(value) && BigInt(value) !== 0n
}
export function transactionHash(value: unknown): Hex | undefined {
  return validTransactionHash(value) ? (value.toLowerCase() as Hex) : undefined
}
const maxSize = 150000

// Only public confirmation metadata is written. A stored record never provides
// a signing authorization or a valid transaction preview.
export function transactionStore<T>(
  tool: string,
  encode: (value: T) => unknown,
  decode: (value: unknown) => T,
  storage = () => localStorage,
) {
  const key = 'tools:transaction:v1:' + tool
  const eventName = key + ':changed'
  function notify() {
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(eventName))
  }
  function subscribe(listener: () => void) {
    const onStorage = (event: StorageEvent) => {
      if (event.key === key) listener()
    }
    window.addEventListener(eventName, listener)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(eventName, listener)
      window.removeEventListener('storage', onStorage)
    }
  }
  function parse(raw: string): TransactionSession<T> {
    if (raw.length > maxSize) throw Error()
    const value = JSON.parse(raw)
    if (
      value?.version !== 1 ||
      typeof value.id !== 'string' ||
      !/^[-\da-f]{36}$/i.test(value.id) ||
      !['awaiting', 'pending', 'prepared'].includes(value.phase) ||
      !Number.isSafeInteger(value.updatedAt) ||
      value.updatedAt <= 0 ||
      (value.hash !== undefined && !validTransactionHash(value.hash)) ||
      (value.phase !== 'awaiting' && !validTransactionHash(value.hash))
    )
      throw Error()
    return {
      id: value.id,
      phase: value.phase,
      hash: transactionHash(value.hash),
      payload: decode(value.payload),
      updatedAt: value.updatedAt,
    }
  }
  function inspect() {
    let raw
    try {
      raw = storage().getItem(key)
    } catch {
      return { issue: 'unavailable' as const }
    }
    if (raw === null) return {}
    try {
      return { session: parse(raw) }
    } catch {
      return { issue: 'damaged' as const }
    }
  }
  function read() {
    return inspect().session
  }
  function removeDamaged() {
    if (inspect().issue !== 'damaged') throw Error()
    storage().removeItem(key)
    notify()
  }
  function write(value: TransactionSession<T>) {
    const raw = JSON.stringify({ ...value, version: 1, payload: encode(value.payload) })
    if (raw.length > maxSize) throw Error('本地交易恢复信息过大。')
    // Reject sessions that could lock the tool after a reload, before signing.
    parse(raw)
    storage().setItem(key, raw)
    notify()
  }
  async function begin(payload: T, preparedId?: string): Promise<TransactionSession<T>> {
    const start = () => {
      const existingRaw = storage().getItem(key)
      if (existingRaw !== null) {
        let existing: TransactionSession<T>
        try {
          existing = parse(existingRaw)
        } catch {
          throw Error('本地交易恢复信息异常，请先核对钱包中的交易。')
        }
        if (existing.phase !== 'prepared' || existing.id !== preparedId)
          throw Error('已有未完成的交易进度，请先恢复或核实该交易。')
      }
      const value: TransactionSession<T> = {
        id: crypto.randomUUID(),
        phase: 'awaiting',
        payload,
        updatedAt: Date.now(),
      }
      try {
        write(value)
      } catch {
        throw Error('无法保存本地交易进度，请检查浏览器存储权限。')
      }
      return value
    }
    // Serialise starts in supporting browsers, including separate tabs.
    return typeof navigator !== 'undefined' && navigator.locks
      ? navigator.locks.request(key, start)
      : start()
  }
  function update(session: TransactionSession<T>, phase: TransactionPhase, hash?: Hex) {
    const normalized = transactionHash(hash)
    if (!normalized && (phase !== 'awaiting' || hash !== undefined)) throw Error('交易哈希无效。')
    const next: TransactionSession<T> = {
      ...session,
      phase,
      hash: normalized,
      updatedAt: Date.now(),
    }
    const existing = read()
    if (existing?.id !== session.id) throw Error('本地交易进度已变化，请核对钱包。')
    write(next)
    return next
  }
  function remove(id: string) {
    if (read()?.id === id) {
      storage().removeItem(key)
      notify()
    }
  }
  function cancel(session: TransactionSession<T>, previous?: TransactionSession<T>) {
    if (read()?.id !== session.id) return
    if (previous?.phase === 'prepared') write(previous)
    else remove(session.id)
  }
  return { read, inspect, removeDamaged, begin, update, remove, cancel, subscribe }
}
