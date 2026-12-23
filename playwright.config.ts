import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4321',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'npm run build && npm run preview -- --port 4321',
    url: 'http://localhost:4321',
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      SITIO_URL: 'https://ejemplo.com',
      SITIO_DEMO: '',
      SITIO_PRUEBAS: '1',
      // Cada cliente cambia src/lib/formulario.json: las pruebas del
      // comportamiento usan un archivo fijo para no depender de sus textos.
      FORMULARIO_ORIGEN_PRUEBAS: 'tests/fixtures/formulario.json',
    },
  },
});
