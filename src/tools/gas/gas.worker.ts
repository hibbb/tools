import { publicFees } from './fees'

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
    ]),
  })
  if (!response.ok) throw new Error()
  return publicFees(await response.json())
}

void loadFees().then(
  (data) => self.postMessage(data),
  () => self.postMessage(null),
)
