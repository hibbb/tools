import {
  indexedEvents,
  graphRead,
  type GraphQuery,
  publicRead,
  type PublicQuery,
  recentEvents,
  LogsError,
  InvalidHistory,
  type Query,
  type RecentQuery,
} from './indexedEvents'

self.onmessage = async ({ data }: MessageEvent<GraphQuery | Query | RecentQuery | PublicQuery>) => {
  try {
    const result = await ('graph' in data
      ? graphRead(data)
      : 'publicRead' in data
        ? publicRead(data)
        : 'recent' in data
          ? recentEvents(data)
          : indexedEvents(data))
    self.postMessage({ result })
  } catch (e) {
    self.postMessage({
      conflict: e instanceof InvalidHistory || !(e instanceof LogsError),
      error: e instanceof LogsError ? e.message : '历史日志格式异常，请重试或核对日志来源。',
    })
  }
}
