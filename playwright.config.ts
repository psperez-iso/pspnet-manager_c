import { defineConfig } from '@playwright/test';

// PW_CHROMIUM_PATH solo se usa en entornos sin acceso a la descarga de navegadores de Playwright.
// En CI se instala el Chromium oficial con `npx playwright install --with-deps chromium`.
const executablePath = process.env['PW_CHROMIUM_PATH'];

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173',
    acceptDownloads: true,
    launchOptions: executablePath ? { executablePath, args: ['--no-sandbox', '--disable-gpu'] } : {},
  },
  webServer: { command: 'npm run build && npm run preview', url: 'http://localhost:4173', reuseExistingServer: !process.env['CI'], timeout: 120_000 },
});
