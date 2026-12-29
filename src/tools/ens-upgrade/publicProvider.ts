import type { Provider } from '../../wallet'
import { HistoryConflict, UpgradeError } from './contracts'
import type { GraphQuery, PublicQuery, Query, RecentQuery } from './indexedEvents'

declare const __TOOLS_HOSTED_APPROVALS__: boolean
export const hostedApprovals =
  typeof __TOOLS_HOSTED_APPROVALS__ !== 'undefined' && __TOOLS_HOSTED_APPROVALS__
declare const __TOOLS_ALCHEMY_ENABLED__: boolean
declare const __TOOLS_ALCHEMY_HISTORY__: boolean
export const alchemyEnabled =
  typeof __TOOLS_ALCHEMY_ENABLED__ !== 'undefined' && __TOOLS_ALCHEMY_ENABLED__
export const alchemyHistory =
  typeof __TOOLS_ALCHEMY_HISTORY__ !== 'undefined' && __TOOLS_ALCHEMY_HISTORY__

// External calls use the same isolated worker, timeout and cancellation path.
export function queryWorker(
  query: GraphQuery | PublicQuery | Query | RecentQuery,
  signal?: AbortSignal,
): Promise<unknown> {
  signal?.throwIfAborted()
  const alchemy = 'publicRead' in query && query.source === 'alchemy'
  const title =
    'graph' in query
      ? 'ENS Subgraph'
      : 'publicRead' in query
        ? alchemy
          ? 'Alchemy'
          : 'PublicNode'
        : 'recent' in query
          ? query.drpc
            ? 'dRPC'
            : 'PublicNode'
          : query.source === 'etherscan'
            ? 'Etherscan'
            : query.source === 'routescan'
              ? 'Routescan'
              : 'Blockscout'
  const timeout =
    'publicRead' in query
      ? alchemy && query.method === 'eth_getLogs'
        ? 34000
        : 14000
      : 'recent' in query
        ? 10000
        : 22000
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./ensLogs.worker.ts', import.meta.url), { type: 'module' })
    const timer = setTimeout(() => finish(undefined, title + ' 查询超时。'), timeout)
    const abort = () => finish(undefined, '查询已取消。')
    function finish(result: unknown, error?: string, conflict = false) {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      worker.terminate()
      if (conflict) return reject(new HistoryConflict(error))
      if (error || result === undefined)
        reject(new UpgradeError(error || title + ' 返回无效响应。'))
      else resolve(result)
    }
    signal?.addEventListener('abort', abort, { once: true })
    worker.onerror = () => finish(undefined, title + ' 查询失败。')
    worker.onmessage = (e) => finish(e.data?.result, e.data?.error, e.data?.conflict)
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
