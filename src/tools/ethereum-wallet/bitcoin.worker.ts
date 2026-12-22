import { bitcoinAccounts, bitcoinSecret } from './bitcoin'
import { randomEntropy } from './hd'
import type { Network, Params, RequestMessage, Reply } from './model'

let session: { entropy: Uint8Array; network: Network; params: Params } | undefined
function handle(m: RequestMessage): Reply {
  if (!m.network) throw Error()
  if (m.type === 'generate') {
    session?.entropy.fill(0)
    session = { entropy: randomEntropy(m.words), network: m.network, params: m.params }
  }
  if (!session || session.network !== m.network) throw Error()
  const { entropy, network } = session
  if (m.type === 'reveal') {
    if (m.index !== m.target.index) throw Error()
    return {
      type: 'secret',
      field: m.field,
      value: bitcoinSecret(entropy, session.params, network, m.target, m.field),
    }
  }
  if (m.type !== 'generate' && m.type !== 'derive') throw Error()
  const accounts = bitcoinAccounts(entropy, m.params, network)
  session.params = m.params
  return { type: 'accounts', accounts }
}
self.onmessage = ({ data }: MessageEvent<RequestMessage>) => {
  try {
    self.postMessage({ ...handle(data), id: data.id })
  } catch {
    session?.entropy.fill(0)
    session = undefined
    self.postMessage({ type: 'error', id: data.id })
  }
}
