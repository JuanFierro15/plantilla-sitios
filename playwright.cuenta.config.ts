import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/cuenta',
  testMatch: '**/*.e2e.ts',
  outputDir: './test-results/cuenta-e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  timeout: 180_000,
  use: { ignoreHTTPSErrors: true },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // Los dominios del ensayo no existen: el navegador los busca aquí.
        launchOptions: { args: ['--host-resolver-rules=MAP *.test 127.0.0.1'] },
      },
    },
  ],
});
