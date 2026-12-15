import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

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
    headers: {
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self'; worker-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    },
  },
})
