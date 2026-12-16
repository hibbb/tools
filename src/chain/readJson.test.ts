import { test, expect } from 'vitest'
import { readJson } from './readJson'
const headers = { 'Content-Type': 'application/json; charset=utf-8' }
test('按实际流字节限制 JSON，忽略错误的长度声明', async () => {
  function streamed() {
    const data = new TextEncoder().encode('"中"')
    return new Response(
      new ReadableStream({
        start(ctrl) {
          ctrl.enqueue(data.slice(0, 2))
          ctrl.enqueue(data.slice(2))
          ctrl.close()
        },
      }),
      { headers: { ...headers, 'Content-Length': '1' } },
    )
  }
  await expect(readJson(streamed(), 5)).resolves.toBe('中')
  await expect(readJson(streamed(), 4)).rejects.toThrow(/过大/)
  await expect(readJson(new Response('{}'), 8)).rejects.toThrow()
  await expect(
    readJson(new Response(new Uint8Array([34, 255, 34]), { headers }), 8),
  ).rejects.toThrow()
})
