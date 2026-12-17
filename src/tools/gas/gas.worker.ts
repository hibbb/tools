import { roundCall, decimalsCall } from './usd'
import { readJson } from '../../chain/readJson'
import { publicFees, HeadChanged } from './fees'

async function loadFees() {
  const response = await fetch('https://ethereum-rpc.publicnode.com/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    cache: 'no-store',
    body: JSON.stringify([
      { jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] },
      { jsonrpc: '2.0', id: 2, method: 'eth_feeHistory', params: ['0xc', 'latest', [10, 50, 90]] },
      { jsonrpc: '2.0', id: 3, method: 'eth_getBlockByNumber', params: ['latest', false] },
      { jsonrpc: '2.0', id: 4, method: 'eth_call', params: [roundCall, 'latest'] },
      { jsonrpc: '2.0', id: 5, method: 'eth_call', params: [decimalsCall, 'latest'] },
    ]),
  })
  return publicFees(await readJson(response, 1024 * 1024))
}

void loadFees()
  .catch((error) => {
    if (error instanceof HeadChanged) return loadFees()
    throw error
  })
  .then(
    (data) => self.postMessage(data),
    () => self.postMessage(null),
  )
