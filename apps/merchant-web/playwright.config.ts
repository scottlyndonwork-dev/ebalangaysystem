import { defineConfig, devices } from '@playwright/test';

/** Run `pnpm build` first. Starts its own API (test database) and web server on spare ports. */
const API_PORT = 4100;
const WEB_PORT = 3100;
const WEB_PROXY_SECRET = 'e2e-only-web-proxy-secret-0123456789abcdef';

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'line',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: `http://localhost:${WEB_PORT}`,
    locale: 'en-US',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'pnpm --filter @ebalangay/api run e2e:server',
      url: `http://127.0.0.1:${API_PORT}/v1/health`,
      env: {
        E2E_API_PORT: String(API_PORT),
        E2E_WEB_PROXY_SECRET: WEB_PROXY_SECRET,
        E2E_WEB_ORIGIN: `http://localhost:${WEB_PORT}`,
      },
      timeout: 60_000,
    },
    {
      command: `pnpm exec next start --port ${WEB_PORT}`,
      url: `http://localhost:${WEB_PORT}/login`,
      env: {
        API_URL: `http://127.0.0.1:${API_PORT}`,
        SOCKET_URL: `http://127.0.0.1:${API_PORT}`,
        WEB_PROXY_SECRET,
      },
      timeout: 60_000,
    },
  ],
});
