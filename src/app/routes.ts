// Stable tool IDs also identify bookmarks from the original hash router.
export const paths = {
  gas: '/gas',
  ens: '/ens',
  'ethereum-wallet': '/wallet',
  addresses: '/address',
  'type-converter': '/converter',
  units: '/units',
  timestamp: '/time',
  hash: '/hash',
  abi: '/abi',
  weth: '/weth',
  'ens-upgrade': '/ens-upgrade',
} as const

export function currentPath() {
  const path = location.hash.startsWith('#/') ? location.hash.slice(1) : location.pathname
  const clean = path.replace(/\/$/, '')
  const id = (Object.keys(paths) as (keyof typeof paths)[]).find(
    (key) => clean === paths[key] || clean === '/' + key,
  )
  return id ? paths[id] : '/'
}

// At signing time require the canonical URL, even during history traversal.
export function onTransactionPage(id: 'weth' | 'ens-upgrade') {
  return location.pathname === paths[id] && !location.hash && !location.search
}
