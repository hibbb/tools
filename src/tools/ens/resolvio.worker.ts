import { readJson } from '../../chain/readJson'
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
    self.postMessage({ profile: await readJson(response, 256 * 1024) })
  } catch {
    self.postMessage({ status: 0 })
  }
}
