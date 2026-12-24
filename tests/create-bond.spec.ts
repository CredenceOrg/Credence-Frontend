import { test, expect } from '@playwright/test'
import {
  connectMockWallet,
  mockHorizonBalance,
  mockHorizonSubmission,
  mockSorobanRpc,
  setMockWalletSignMode,
  MOCK_TX_HASH,
} from './helpers/wallet'

test.describe('create bond flow', () => {
  test.beforeEach(async ({ page }) => {
    await mockHorizonBalance(page)
    await mockSorobanRpc(page)
    await mockHorizonSubmission(page)
    await page.route('**/api/**', async (route) => {
      await route.fulfill({ json: { items: [] } })
    })
    await page.goto('/bond/new')
    await expect(page.getByRole('heading', { name: 'Step 1: Enter Bond Amount' })).toBeVisible()
    await connectMockWallet(page)
    await expect(page.getByText('Available: 5,000 USDC')).toBeVisible()
  })

  async function completeWizardToConfirm(page: import('@playwright/test').Page) {
    await page.getByRole('button', { name: 'Set amount to 90 USDC' }).click()
    await page.getByRole('button', { name: 'Next', exact: true }).click()
    await page.getByRole('button', { name: '90 Days', exact: true }).click()
    await page.getByRole('button', { name: 'Next', exact: true }).click()
    await page.getByRole('button', { name: 'Next', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Step 4: Confirm Bond' })).toBeVisible()
    await page.getByRole('checkbox').check()
  }

  test('rejects an empty amount', async ({ page }) => {
    await page.getByRole('button', { name: 'Next', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText(
      'Please enter a valid amount greater than 0.'
    )
    await expect(page.getByRole('heading', { name: 'Step 1: Enter Bond Amount' })).toBeVisible()
  })

  test('completes the four-step flow, shows the submitted hash, and preserves the amount when navigating back', async ({
    page,
  }) => {
    await page.getByRole('button', { name: 'Set amount to 90 USDC' }).click()
    await page.getByRole('button', { name: 'Next', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Step 2: Choose Lock Duration' })).toBeVisible()

    await page.getByRole('button', { name: 'Next', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('Please select a lock duration.')

    await page.getByRole('button', { name: 'Back', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Step 1: Enter Bond Amount' })).toBeVisible()
    await expect(page.getByLabel('Amount (USDC)')).toHaveValue('90')

    await page.getByRole('button', { name: 'Next', exact: true }).click()
    await page.getByRole('button', { name: '90 Days', exact: true }).click()
    await page.getByRole('button', { name: 'Next', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Step 3: Review Terms' })).toBeVisible()
    await expect(page.getByTestId('review-bond-amount')).toHaveText('90 USDC')
    await expect(page.getByTestId('review-duration')).toHaveText('90 Days')

    await page.getByRole('button', { name: 'Next', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Step 4: Confirm Bond' })).toBeVisible()
    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: 'Confirm & Create Bond' }).click()

    const successToast = page
      .getByRole('status')
      .filter({ hasText: 'Bond created successfully.' })
    await expect(successToast).toBeVisible()
    await expect(
      successToast.getByRole('link', { name: /Stellar Explorer/i })
    ).toHaveAttribute('href', new RegExp(`/tx/${MOCK_TX_HASH}$`))
    await expect(page).toHaveURL(/\/bond$/)
  })

  test('wallet rejection keeps the wizard on the confirm step and shows an error', async ({
    page,
  }) => {
    await setMockWalletSignMode(page, 'reject')
    await completeWizardToConfirm(page)
    await page.getByRole('button', { name: 'Confirm & Create Bond' }).click()

    await expect(page.getByRole('alert')).toContainText(/User rejected the request/i)
    await expect(page.getByRole('heading', { name: 'Step 4: Confirm Bond' })).toBeVisible()
    await expect(page).toHaveURL(/\/bond\/new$/)
    await expect(
      page.getByRole('status').filter({ hasText: 'Bond created successfully.' })
    ).toHaveCount(0)
  })

  test('network failure shows a retryable error and does not navigate', async ({ page }) => {
    await page.unroute('https://horizon.stellar.org/transactions')
    await page.route('https://horizon.stellar.org/transactions', async (route) => {
      await route.fulfill({
        status: 500,
        json: { detail: 'Horizon unavailable' },
      })
    })

    await completeWizardToConfirm(page)
    await page.getByRole('button', { name: 'Confirm & Create Bond' }).click()

    await expect(page.getByRole('alert')).toContainText(/Horizon unavailable|failed/i)
    await expect(page.getByRole('heading', { name: 'Step 4: Confirm Bond' })).toBeVisible()
    await expect(page).toHaveURL(/\/bond\/new$/)
  })

  test('can be completed by keyboard alone and focuses error summary on failed submit', async ({
    page,
  }) => {
    // Trigger failed submit on Step 1 via keyboard
    await page.getByRole('button', { name: 'Next', exact: true }).focus()
    await page.keyboard.press('Enter')

    const summary = page.getByTestId('create-bond-error-summary')
    await expect(summary).toBeVisible()
    await expect(summary).toBeFocused()

    // Follow error summary link to the amount field via keyboard
    await page.keyboard.press('Tab')
    await page.keyboard.press('Enter')
    const amountInput = page.getByLabel('Amount (USDC)')
    await expect(amountInput).toBeFocused()

    // Enter amount and advance to Step 2
    await page.keyboard.type('250')
    await page.getByRole('button', { name: 'Next', exact: true }).focus()
    await page.keyboard.press('Enter')

    await expect(page.getByRole('heading', { name: 'Step 2: Choose Lock Duration' })).toBeFocused()

    // Select 90 Days via keyboard and advance to Step 3
    await page.getByRole('button', { name: '90 Days', exact: true }).focus()
    await page.keyboard.press('Space')
    await page.getByRole('button', { name: 'Next', exact: true }).focus()
    await page.keyboard.press('Enter')

    await expect(page.getByRole('heading', { name: 'Step 3: Review Terms' })).toBeFocused()

    // Advance to Step 4
    await page.getByRole('button', { name: 'Next', exact: true }).focus()
    await page.keyboard.press('Enter')

    await expect(page.getByRole('heading', { name: 'Step 4: Confirm Bond' })).toBeFocused()

    // Acknowledge via Space and confirm via Enter
    await page.getByRole('checkbox').focus()
    await page.keyboard.press('Space')
    await page.getByRole('button', { name: 'Confirm & Create Bond' }).focus()
    await page.keyboard.press('Enter')

    await expect(
      page.getByRole('status').filter({ hasText: 'Bond created successfully.' })
    ).toBeVisible()
    await expect(page).toHaveURL(/\/bond$/)
  })
})
