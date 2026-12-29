import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { serveApprovals } from './api/ens-approvals.ts'
import { alchemyProxy, localRequest } from './alchemyProxy.ts'
import vercel from './vercel.json' with { type: 'json' }
import pkg from './package.json' with { type: 'json' }

// These Vercel sources use only regular expressions. Mirror the worker isolation in preview.
const rules = vercel.headers.map(({ source, headers }) => ({
  match: new RegExp('^' + source + '$'),
  headers,
}))

export default defineConfig(({ command, mode, isPreview }) => {
  // A non-VITE_ key remains on the local development server. Production bundles
  // receive only false feature flags and never contain the credential.
  const env = loadEnv(mode, process.cwd(), ['ALCHEMY_', 'THE_GRAPH_', 'ETHERSCAN_'])
  const key =
    command === 'serve' && !isPreview && mode !== 'test' ? env.ALCHEMY_API_KEY?.trim() : undefined
  if (key && !/^[a-zA-Z0-9_-]{8,128}$/.test(key)) throw Error('ALCHEMY_API_KEY 配置格式无效。')
  const hosted = command === 'build' && !!process.env.ENS_APPROVALS_ALCHEMY_KEY
  const history = !!key && env.ALCHEMY_HISTORY === 'true'
  return {
    define: {
      __TOOLS_VERSION__: JSON.stringify(pkg.version),
      __TOOLS_BUILT_AT__: JSON.stringify(command === 'build' ? Date.now() : null),
      __TOOLS_HOSTED_APPROVALS__: JSON.stringify(hosted),
      __TOOLS_ALCHEMY_ENABLED__: JSON.stringify(!!key),
      __TOOLS_ALCHEMY_HISTORY__: JSON.stringify(history),
    },
    plugins: [
      react(),
      ...(key ? [alchemyProxy(key, history)] : []),
      {
        name: 'preview-security-headers',
        configureServer(server) {
          server.middlewares.use('/api/ens-approvals', async (req, res) => {
            if (!localRequest(req)) {
              res.writeHead(403).end()
              return
            }
            try {
              let raw = ''
              for await (const part of req) {
                raw += part
                if (raw.length > 1024) throw Error()
              }
              await serveApprovals(
                Object.assign(req, { body: JSON.parse(raw) }),
                res,
                env.THE_GRAPH_API_KEY,
                undefined,
                true,
                env.ETHERSCAN_API_KEY,
              )
            } catch {
              res.writeHead(400).end()
            }
          })
        },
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
    worker: { format: 'es' },
  }
})
