import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  timeout: 30000,
  expect: {
    timeout: 10000,
  },
  fullyParallel: false,
  retries: 0,
  workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'on-first-retry',
    headless: true,
    bypassCSP: true,
  },
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 30000,
    env: {
      // See tests/mocks/freighter-api.mock.ts — lets specs drive wallet-gated
      // flows without a real Freighter extension installed.
      E2E_MOCK_WALLET: 'true',
      // Deterministic public bond contract/RPC values used by the stubbed
      // Soroban RPC routes in tests/helpers/wallet.ts.
      VITE_BOND_CONTRACT_ID_PUBLIC: 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC',
      VITE_SOROBAN_RPC_URL_PUBLIC: 'https://soroban-rpc.test',
      // Exercise the settings PATCH boundary; settings specs intercept the request.
      VITE_SETTINGS_SYNC_ENABLED: 'true',
    },
  },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium',
        launchOptions: {
          args: ['--no-sandbox', '--disable-setuid-sandbox'],
        },
      },
    },
  ],
})
