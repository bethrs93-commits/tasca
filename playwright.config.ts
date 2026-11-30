import { defineConfig, devices } from '@playwright/test'

/**
 * E2E contra el build de producción con una base de datos nueva en .e2e-data.
 * Ejecuta `npm run test:e2e` (compila y lanza). En local puedes usar Chrome instalado con PW_CHANNEL=chrome.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:3100',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'es-ES',
    timezoneId: 'Atlantic/Canary',
    channel: process.env.PW_CHANNEL || undefined,
  },
  projects: [
    { name: 'setup', testMatch: /setup\.spec\.ts/ },
    {
      name: 'app',
      testIgnore: /setup\.spec\.ts/,
      dependencies: ['setup'],
      use: {
        ...devices['Desktop Chrome'],
        channel: process.env.PW_CHANNEL || undefined,
        storageState: '.e2e-data/admin.json',
      },
    },
  ],
  webServer: {
    command: 'node scripts/e2e-server.mjs',
    url: 'http://localhost:3100/login',
    reuseExistingServer: false,
    timeout: 60_000,
  },
})
