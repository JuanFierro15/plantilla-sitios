import { defineConfig, devices } from '@playwright/test';

const puerto = process.env.FORMULARIO_PUERTO ?? '8088';

export default defineConfig({
  testDir: './tests/formulario',
  testMatch: '**/*.e2e.ts',
  outputDir: './test-results/formulario-e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  timeout: 60_000,
  use: {
    baseURL: `http://localhost:${puerto}`,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
