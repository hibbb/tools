import { defineConfig } from '@playwright/test'
import { resolve } from 'node:path'
import { mkdirSync } from 'node:fs'

// Keep Playwright's Firefox bookkeeping isolated from the user's macOS profile.
function firefoxOptions() {
  if (process.platform !== 'darwin') return {}
  const home = resolve('node_modules/.cache/firefox-test-home')
  mkdirSync(resolve(home, 'Library/Application Support'), { recursive: true })
  return { env: { ...process.env, CFFIXED_USER_HOME: home } as Record<string, string> }
}

export default defineConfig({
  testDir: 'e2e',
  workers: 3,
  use: {
    storageState: {
      cookies: [],
      origins: [
        {
          origin: 'http://127.0.0.1:4173',
          localStorage: [{ name: 'tools:language', value: 'zh-CN' }],
        },
      ],
    },
    baseURL: 'http://127.0.0.1:4173',
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
  webServer: {
    command: 'pnpm preview --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'firefox', use: { browserName: 'firefox', launchOptions: firefoxOptions() } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
})
