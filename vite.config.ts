import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import vercel from './vercel.json' with { type: 'json' }

// These Vercel sources use only regular expressions. Mirror the worker isolation in preview.
const rules = vercel.headers.map(({ source, headers }) => ({
  match: new RegExp('^' + source + '$'),
  headers,
}))

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'preview-security-headers',
      configurePreviewServer(server) {
        server.middlewares.use((request, response, next) => {
          const path = request.url?.split('?')[0] ?? '/'
          for (const rule of rules) {
            if (rule.match.test(path))
              for (const { key, value } of rule.headers) response.setHeader(key, value)
          }
          next()
        })
      },
    },
  ],
  // Discover worker-only dependencies before the first click to avoid a dev-server reload.
  optimizeDeps: {
    entries: ['index.html', 'src/tools/ethereum-wallet/wallet.worker.ts'],
    include: [
      '@scure/bip32',
      '@scure/bip39',
      '@scure/bip39/wordlists/english',
      'viem',
      'viem/accounts',
      'viem/ens',
    ],
  },
  build: { assetsInlineLimit: 0 },
  base: './',
  worker: { format: 'es' },
})
