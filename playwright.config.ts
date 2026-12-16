import { defineConfig } from '@playwright/test'

const port = Number(process.env.E2E_PORT || 5179)
const baseURL = 'http://127.0.0.1:' + port
const channel = process.env.BROWSER_CHANNEL || 'chrome'
export default defineConfig({
  testDir: './tests/browser',
  globalSetup: './tests/support/browser-env.ts',
  fullyParallel: true,
  workers: 3,
  timeout: 15000,
  expect: { timeout: 4000 },
  retries: 0,
  reporter: 'list',
  use: {
    baseURL, channel: channel === 'chromium' ? undefined : channel, locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai', trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1470, height: 835 } } },
    { name: 'mobile', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: {
    command: process.env.E2E_DEV === '1' ? 'node tests/support/serve.ts --dev' : 'node tests/support/serve.ts',
    env: { HOST: '127.0.0.1', PORT: String(port) },
    gracefulShutdown: {signal:'SIGTERM',timeout:5000},
    url: baseURL + '/api/health', reuseExistingServer: false, timeout: 15000,
  },
})
