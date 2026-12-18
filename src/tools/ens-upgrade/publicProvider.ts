import type { Provider } from '../../wallet'
import { UpgradeError } from './contracts'
import type { PublicQuery, Query, RecentQuery } from './indexedEvents'

declare const __TOOLS_ALCHEMY_ENABLED__: boolean
declare const __TOOLS_ALCHEMY_HISTORY__: boolean
export const alchemyEnabled =
  typeof __TOOLS_ALCHEMY_ENABLED__ !== 'undefined' && __TOOLS_ALCHEMY_ENABLED__
export const alchemyHistory =
  typeof __TOOLS_ALCHEMY_HISTORY__ !== 'undefined' && __TOOLS_ALCHEMY_HISTORY__

// External calls use the same isolated worker, timeout and cancellation path.
export function queryWorker(
  query: PublicQuery | Query | RecentQuery,
  signal?: AbortSignal,
): Promise<unknown> {
  signal?.throwIfAborted()
  const alchemy = 'publicRead' in query && query.source === 'alchemy'
  const title = alchemy
    ? 'Alchemy'
    : query.source === 'routescan'
      ? 'Routescan'
      : 'publicRead' in query || 'recent' in query
        ? 'PublicNode'
        : 'Blockscout'
  const timeout =
    'publicRead' in query ? (alchemy && query.method === 'eth_getLogs' ? 34000 : 14000) : 45000
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./ensLogs.worker.ts', import.meta.url), { type: 'module' })
    const timer = setTimeout(() => finish(undefined, title + ' 查询超时。'), timeout)
    const abort = () => finish(undefined, '查询已取消。')
    function finish(result: unknown, error?: string) {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      worker.terminate()
      if (error || result === undefined)
        reject(new UpgradeError(error || title + ' 返回无效响应。'))
      else resolve(result)
    }
    signal?.addEventListener('abort', abort, { once: true })
    worker.onerror = () => finish(undefined, title + ' 查询失败。')
    worker.onmessage = (e) => finish(e.data?.result, e.data?.error)
    worker.postMessage(query)
  })
}

function readonlyProvider(source?: 'alchemy'): Provider {
  return {
    request: ({ method, params = [] }) => queryWorker({ publicRead: true, method, params, source }),
    on() {},
    removeListener() {},
  }
}
export const publicProvider = readonlyProvider()
export const alchemyProvider = readonlyProvider('alchemy')
