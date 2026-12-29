import { expect, test, vi, afterEach } from 'vitest'
import { paths, onTransactionPage, currentPath } from './routes'
import config from '../../vercel.json'

afterEach(() => vi.unstubAllGlobals())
test('部署重写仅匹配工具路径，保留 API、Worker 和其他资源', () => {
  const rule = config.rewrites[0]!
  expect(rule.destination).toBe('/index.html')
  const matcher = new RegExp('^' + rule.source.replace(':tool', '') + '$')
  for (const [id, path] of Object.entries(paths)) {
    expect(matcher.test(path)).toBe(true)
    expect(matcher.test('/' + id)).toBe(true)
  }
  for (const path of [
    '/api/ens-approvals',
    '/assets/gas.worker-test.js',
    '/unknown',
    '/ens/other',
    '/index.html',
  ])
    expect(matcher.test(path)).toBe(false)
})
test.each(['weth', 'ens-upgrade'] as const)('仅允许在规范交易路径签名 %s', (id) => {
  const path = paths[id]
  for (const suffix of ['', '/', '?amount=1', '#/wallet', '/extra']) {
    vi.stubGlobal('location', new URL('https://example.org' + path + suffix))
    expect(onTransactionPage(id)).toBe(!suffix)
  }
  vi.stubGlobal('location', new URL('https://example.org/#/' + id))
  expect(currentPath()).toBe(path)
  expect(onTransactionPage(id)).toBe(false)
})
