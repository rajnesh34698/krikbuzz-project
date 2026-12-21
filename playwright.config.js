import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';

const chrome = process.env.BROWSER_EXECUTABLE || (process.platform === 'win32' && ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync));
export default defineConfig({
  testDir: './tests/browser', timeout: 30000, fullyParallel: false, workers: 1,
  reporter: 'list', outputDir: 'test-results',
  use: { baseURL: 'http://127.0.0.1:3101', serviceWorkers: 'allow', launchOptions: chrome ? { executablePath: chrome } : {}, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 1050 } } },
    { name: 'mobile', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' } },
  ],
  webServer: { command: 'node scripts/e2e-server.js', url: 'http://127.0.0.1:3101/api/health', reuseExistingServer: false, timeout: 15000 },
});
