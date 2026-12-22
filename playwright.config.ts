import { defineConfig, devices } from '@playwright/test'
import { API_PORT, APP_PORT, APP_URL } from './e2e/support/env'

export default defineConfig({
  testDir: './e2e',
  outputDir: './e2e/.results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // Each test can open several browser contexts, so don't use every core.
  workers: process.env.CI ? 2 : '33%',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: './e2e/.report' }]],
  use: {
    ...devices['Desktop Chrome'],
    // The full browser, which behaves more like a real one than Playwright's default headless shell.
    channel: 'chromium',
    launchOptions: {
      // Tests block what pages request; this also stops Chromium's own background services from going online.
      args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
    },
    baseURL: APP_URL,
    actionTimeout: 10_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  // Servers are never reused: a stale one could be running old code, or be pointing at production.
  webServer: [
    {
      name: 'game server',
      command: 'node e2e/support/start-server.cjs',
      url: `http://127.0.0.1:${API_PORT}/sessions`,
      reuseExistingServer: false,
      timeout: 300_000,
      stderr: 'pipe',
    },
    {
      name: 'client',
      command: 'vite build -c e2e/vite.config.ts && vite preview -c e2e/vite.config.ts',
      url: `http://localhost:${APP_PORT}/board`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
})
