import { expect, type Page } from '@playwright/test'

export const MOCK_TX_HASH =
  '3f2a9c8d7e6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d9c8b7a6f5e4d3c2b1a09'

// A valid ScVal map with `available_amount: 100 USDC` (1_000_000_000 stroops).
// Used by the stubbed Soroban `describe_bond` simulation in the withdraw flow.
const BOND_STATE_SCVAL_XDR =
  'AAAAEQAAAAEAAAABAAAADwAAABBhdmFpbGFibGVfYW1vdW50AAAACgAAAAAAAAAAAAAAADuaygA='

// Empty SorobanTransactionData envelope accepted by the SDK data builder.
const EMPTY_SOROBAN_DATA_XDR = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='

export async function connectMockWallet(page: Page) {
  await page.getByRole('button', { name: 'Connect wallet' }).first().click()
  await page.getByRole('dialog', { name: 'Connect Freighter Wallet' })
    .getByRole('button', { name: 'Connect', exact: true })
    .click()
  await expect(page.getByRole('button', { name: /wallet menu for/i })).toBeVisible()
}

export async function mockHorizonBalance(page: Page, balance = '5000.0000000') {
  await page.route('https://horizon.stellar.org/accounts/**', async (route) => {
    await route.fulfill({
      json: {
        sequence: '1234567890',
        balances: [
          {
            asset_type: 'credit_alphanum4',
            asset_code: 'USDC',
            asset_issuer: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
            balance,
          },
        ],
      },
    })
  })
}

/**
 * Stubs the Soroban JSON-RPC endpoints used by `src/lib/stellar.ts`:
 * ledger lookup, simulation, and a successful simulation payload.
 */
export async function mockSorobanRpc(page: Page) {
  await page.route('https://soroban-rpc.test/**', async (route) => {
    const body = route.request().postDataJSON() as {
      id?: number
      method?: string
    }
    const id = body.id ?? 1
    if (body.method === 'getLatestLedger') {
      await route.fulfill({
        json: { jsonrpc: '2.0', id, result: { sequence: 12345 } },
      })
      return
    }
    if (body.method === 'simulateTransaction') {
      await route.fulfill({
        json: {
          jsonrpc: '2.0',
          id,
          result: {
            transactionData: EMPTY_SOROBAN_DATA_XDR,
            minResourceFee: '0',
            results: [
              { xdr: BOND_STATE_SCVAL_XDR, auth: [] },
              { xdr: 'AAAAAQ==', auth: [] },
            ],
          },
        },
      })
      return
    }
    await route.fulfill({
      json: {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: 'Method not found' },
      },
    })
  })
}

export async function mockHorizonSubmission(page: Page, hash = MOCK_TX_HASH) {
  await page.route('https://horizon.stellar.org/transactions', async (route) => {
    if (route.request().method() === 'POST') {
      await route.fulfill({ json: { hash } })
      return
    }
    await route.fulfill({ json: { successful: true } })
  })
}

/** Control the mocked Freighter signature outcome for the next sign request. */
export async function setMockWalletSignMode(page: Page, mode: 'approve' | 'reject') {
  await page.evaluate((value) => {
    window.localStorage.setItem('__e2eWalletSignMode', value)
  }, mode)
}
