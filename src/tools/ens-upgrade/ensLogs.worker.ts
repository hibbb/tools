import {
  indexedEvents,
  publicRead,
  type PublicQuery,
  recentEvents,
  LogsError,
  type Query,
  type RecentQuery,
} from './indexedEvents'

self.onmessage = async ({ data }: MessageEvent<Query | RecentQuery | PublicQuery>) => {
  try {
    const result = await ('publicRead' in data
      ? publicRead(data)
      : 'recent' in data
        ? recentEvents(data)
        : indexedEvents(data))
    self.postMessage({ result })
  } catch (e) {
    self.postMessage({
      error: e instanceof LogsError ? e.message : '历史日志格式异常，请重试或核对日志来源。',
    })
  }
}
