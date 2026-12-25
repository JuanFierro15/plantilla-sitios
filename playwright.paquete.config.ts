import { defineConfig, devices } from '@playwright/test';
import { PUERTO } from './scripts/probar-paquete.mjs';

export default defineConfig({
  testDir: './tests/paquete',
  testMatch: '**/*.e2e.ts',
  outputDir: './test-results/paquete-e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  timeout: 60_000,
  use: {
    baseURL: `https://localhost:${PUERTO}`,
    ignoreHTTPSErrors: true,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
