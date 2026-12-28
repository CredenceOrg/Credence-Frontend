import { buildBond, expect, test } from './fixtures/api'
import { connectMockWallet } from './helpers/wallet'

test.describe('bond detail page', () => {
  test.beforeEach(async ({ api }) => {
    api.mockHorizonBalance()
  })

  test('loads a bond by id and displays its specification and slash-risk panel', async ({
    page,
    api,
  }) => {
    api.use({
      bonds: [
        buildBond({
          id: 'bond-detail-1',
          amount: '1000.00',
          status: 'active',
          createdAt: '2026-01-01T00:00:00.000Z',
          maturesAt: '2099-01-01T00:00:00.000Z',
        }),
      ],
    })

    await page.goto('/bond/bond-detail-1')
    await connectMockWallet(page)

    await expect(page.getByRole('heading', { name: 'Manage Bond #bond-detail-1' })).toBeVisible()
    await expect(page.locator('.bond-detail__amount')).toHaveText('1,000 USDC')
    await expect(page.locator('.bond-detail__penalty-percent')).toHaveText('20%')
    await expect(page.locator('.bond-detail__penalty-amount')).toContainText('200 USDC')
    await expect(page.locator('.bond-detail__resulting')).toHaveText('800 USDC')
    await expect(page.getByRole('link', { name: /Back to Bonds/ })).toBeVisible()
  })

  test('renders a 404 not-found state for an unknown bond id', async ({ page, api }) => {
    api.use({
      bonds: [],
      bondById: { 'missing-bond': null },
    })

    await page.goto('/bond/missing-bond')
    await connectMockWallet(page)

    await expect(page.getByText('Bond Not Found')).toBeVisible()
    await expect(page.getByText(/missing-bond/)).toBeVisible()
    await expect(page.getByRole('link', { name: /Back to Bonds/ })).toBeVisible()
  })

  test('renders an error state on server failure and retries successfully', async ({
    page,
    api,
  }) => {
    api.use({
      bonds: [
        buildBond({
          id: 'bond-retry-1',
          amount: '500.00',
          status: 'active',
          createdAt: '2026-01-01T00:00:00.000Z',
          maturesAt: '2099-01-01T00:00:00.000Z',
        }),
      ],
    })
    api.fail('/bonds/bond-retry-1', 500)

    await page.goto('/bond/bond-retry-1')
    await connectMockWallet(page)

    await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
    api.clearOverrides()
    await page.getByRole('button', { name: 'Retry' }).click()

    await expect(page.getByRole('heading', { name: 'Manage Bond #bond-retry-1' })).toBeVisible()
    await expect(page.locator('.bond-detail__amount')).toHaveText('500 USDC')
  })

  test('opens the withdraw dialog with penalty breakdown and confirms withdrawal', async ({
    page,
    api,
  }) => {
    api.use({
      bonds: [
        buildBond({
          id: 'bond-withdraw-1',
          amount: '100.00',
          status: 'active',
          createdAt: '2026-01-01T00:00:00.000Z',
          maturesAt: '2099-01-01T00:00:00.000Z',
        }),
      ],
    })

    await page.goto('/bond/bond-withdraw-1')
    await connectMockWallet(page)

    await page.getByRole('button', { name: 'Withdraw', exact: true }).click()

    const dialog = page.getByRole('dialog', { name: 'Confirm bond withdrawal' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText('100 USDC', { exact: true })).toBeVisible()
    await expect(dialog.getByText(/Slash penalty \(20%\)/i)).toBeVisible()
    await expect(dialog.getByText('20 USDC')).toBeVisible()
    await expect(dialog.getByText('80 USDC')).toBeVisible()

    // Cancel keeps us on the detail page
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(page).toHaveURL(/\/bond\/bond-withdraw-1$/)

    // Reopen, confirm, and return to /bond with penalty toast
    await page.getByRole('button', { name: 'Withdraw', exact: true }).click()
    await expect(dialog).toBeVisible()
    await dialog.getByRole('textbox').fill('CONFIRM')
    await dialog.getByRole('button', { name: 'Withdraw bond' }).click()

    await expect(page).toHaveURL(/\/bond$/)
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: '20 USDC was slashed per early withdrawal policy.' })
    ).toBeVisible()
  })
})
