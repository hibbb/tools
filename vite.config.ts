import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import vercel from './vercel.json' with { type: 'json' }

const globalHeaders = vercel.headers.find((rule) => rule.source === '/(.*)')!

export default defineConfig({
  plugins: [react()],
  // Discover worker-only dependencies before the first click to avoid a dev-server reload.
  optimizeDeps: {
    entries: ['index.html', 'src/tools/ethereum-wallet/wallet.worker.ts'],
    include: [
      '@scure/bip32',
      '@scure/bip39',
      '@scure/bip39/wordlists/english',
      'viem',
      'viem/accounts',
    ],
  },
  build: { assetsInlineLimit: 0 },
  base: './',
  worker: { format: 'es' },
  preview: {
    headers: Object.fromEntries(globalHeaders.headers.map(({ key, value }) => [key, value])),
  },
})
