import { test, expect } from '@playwright/test'
import {
  connectMockWallet,
  mockHorizonBalance,
  mockHorizonSubmission,
  mockSorobanRpc,
  setMockWalletSignMode,
  MOCK_TX_HASH,
} from './helpers/wallet'

const MOCK_LOCKED_BOND = {
  id: 'early-withdrawal',
  borrower: 'GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H',
  amount: '100',
  asset: 'USDC',
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  maturesAt: '2099-01-01T00:00:00.000Z',
}

async function mockBondApi(page: import('@playwright/test').Page) {
  await page.route('**/api/**', async (route) => {
    if (route.request().url().includes('/transactions')) {
      await route.fulfill({ json: { items: [] } })
      return
    }
    await route.fulfill({ json: { items: [MOCK_LOCKED_BOND] } })
  })
}

test.describe('withdraw bond flow', () => {
  test.beforeEach(async ({ page }) => {
    await mockHorizonBalance(page)
    await mockSorobanRpc(page)
    await mockHorizonSubmission(page)
    await mockBondApi(page)
    await page.goto('/bond')
    await connectMockWallet(page)
    await expect(page.getByRole('button', { name: 'Withdraw', exact: true })).toBeVisible()
  })

  test('shows early-withdrawal penalty and confirms withdrawal with the real hash', async ({
    page,
  }) => {
    await page.getByRole('button', { name: 'Withdraw', exact: true }).click()

    const dialog = page.getByRole('dialog', { name: 'Confirm bond withdrawal' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText(/Slash penalty \(20%\)/i)).toBeVisible()
    await expect(dialog.getByText('20 USDC')).toBeVisible()
    await expect(dialog.getByText('80 USDC')).toBeVisible()

    await dialog.getByRole('textbox').fill('CONFIRM')
    await dialog.getByRole('button', { name: 'Withdraw bond' }).click()

    const successToast = page
      .getByRole('status')
      .filter({ hasText: '20 USDC was slashed per early withdrawal policy.' })
    await expect(successToast).toBeVisible()
    await expect(successToast.getByRole('link', { name: /Stellar Explorer/i })).toHaveAttribute(
      'href',
      new RegExp(`/tx/${MOCK_TX_HASH}$`)
    )
  })

  test('wallet rejection keeps the dialog open and shows an error', async ({ page }) => {
    await setMockWalletSignMode(page, 'reject')
    await page.getByRole('button', { name: 'Withdraw', exact: true }).click()

    const dialog = page.getByRole('dialog', { name: 'Confirm bond withdrawal' })
    await dialog.getByRole('textbox').fill('CONFIRM')
    await dialog.getByRole('button', { name: 'Withdraw bond' }).click()

    await expect(dialog.getByRole('alert')).toContainText(/User rejected the request/i)
    await expect(dialog).toBeVisible()
    await expect(
      page.getByRole('status').filter({ hasText: 'early withdrawal policy.' })
    ).toHaveCount(0)
  })

  test('network failure can be retried and succeeds with the returned hash', async ({ page }) => {
    let attempts = 0
    await page.unroute('https://horizon.stellar.org/transactions')
    await page.route('https://horizon.stellar.org/transactions', async (route) => {
      if (route.request().method() !== 'POST') {
        await route.fulfill({ json: { successful: true } })
        return
      }
      attempts += 1
      if (attempts === 1) {
        await route.fulfill({ status: 500, json: { detail: 'Horizon unavailable' } })
        return
      }
      await route.fulfill({ json: { hash: MOCK_TX_HASH } })
    })

    await page.getByRole('button', { name: 'Withdraw', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Confirm bond withdrawal' })
    await dialog.getByRole('textbox').fill('CONFIRM')
    await dialog.getByRole('button', { name: 'Withdraw bond' }).click()

    await expect(dialog.getByRole('alert')).toContainText(/Horizon unavailable|failed/i)
    await dialog.getByRole('button', { name: /Retry/i }).click()

    await expect(
      page
        .getByRole('status')
        .filter({ hasText: '20 USDC was slashed per early withdrawal policy.' })
    ).toBeVisible()
    await expect(dialog).not.toBeVisible()
  })

  test('cancels withdrawal without showing a success toast', async ({ page }) => {
    await page.getByRole('button', { name: 'Withdraw', exact: true }).click()

    const dialog = page.getByRole('dialog', { name: 'Confirm bond withdrawal' })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()

    await expect(dialog).not.toBeVisible()
    await expect(
      page.getByRole('status').filter({ hasText: 'Bond withdrawn successfully.' })
    ).toHaveCount(0)
  })
})
