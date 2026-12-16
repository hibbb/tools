// Dedicated worker with its own connect-src policy. Only the two profile endpoints are reachable.
self.onmessage = async ({ data }: { data: { name?: string; address?: string } }) => {
  try {
    const path = data.address
      ? 'reverse/' + encodeURIComponent(data.address) + '/profile'
      : 'profile/' + encodeURIComponent(data.name!)
    const response = await fetch('https://api.resolvio.xyz/ens/v2/' + path, {
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    })
    if (!response.ok) {
      self.postMessage({ status: response.status })
      return
    }
    if (!response.body || !response.headers.get('content-type')?.includes('application/json'))
      throw Error()
    const reader = response.body.getReader()
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let text = '',
      size = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 256 * 1024) {
        void reader.cancel()
        throw Error()
      }
      text += decoder.decode(value, { stream: true })
    }
    self.postMessage({ profile: JSON.parse(text + decoder.decode()) })
  } catch {
    self.postMessage({ status: 0 })
  }
}
