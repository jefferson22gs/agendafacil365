import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e/segments', workers: 3, retries: 0,
  use: { baseURL: 'http://127.0.0.1:4371', browserName: 'chromium', serviceWorkers: 'block' },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1366, height: 900 } } },
    { name: 'celular', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: { command: 'npm run build:demo && npm run preview -- --host 127.0.0.1 --port 4371 --strictPort --outDir dist-demo', url: 'http://127.0.0.1:4371', reuseExistingServer: false, timeout: 120000 },
});
