import { bytesToHex } from 'viem'
import { derive, mnemonic, randomEntropy, revealKey } from './derive'
import { checkParams } from './model'
import type { Params, RequestMessage, Reply } from './model'

let session: { entropy: Uint8Array; params: Params } | undefined

function handle(message: RequestMessage): Reply {
  if (message.network !== undefined) throw Error()
  if (message.type !== 'reveal') checkParams(message.params)
  if (message.type === 'generate') {
    session?.entropy.fill(0)
    session = { entropy: randomEntropy(message.words), params: message.params }
  }
  if (!session) throw Error('No wallet')
  const { entropy } = session
  if (message.type === 'reveal') {
    const { field, index } = message
    if (field === 'wif') throw Error()
    const value =
      field === 'entropy'
        ? bytesToHex(entropy)
        : field === 'mnemonic'
          ? mnemonic(entropy)
          : revealKey(entropy, session.params, index)
    return { type: 'secret', field, value }
  }
  const accounts = derive(entropy, message.params)
  session.params = message.params
  return { type: 'accounts', accounts }
}

self.onmessage = ({ data }: MessageEvent<RequestMessage>) => {
  try {
    self.postMessage({ ...handle(data), id: data.id })
  } catch {
    self.postMessage({ type: 'error', id: data.id })
  }
}
