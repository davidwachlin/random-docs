import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: 'e2e',
  reporter: [['html', { open: 'never' }], ['line']],
  use: { baseURL: 'http://localhost:4200', trace: 'retain-on-failure' },
  webServer: { command: 'npx ng serve --port 4200', url: 'http://localhost:4200', reuseExistingServer: !process.env.CI, timeout: 180_000 },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
