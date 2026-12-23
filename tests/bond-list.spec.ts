import { test, expect, type Page } from '@playwright/test'
import { connectMockWallet, mockHorizonBalance } from './helpers/wallet'

const bond = (id: string, amount: string, overrides: Record<string, string> = {}) => ({
  id,
  borrower: 'GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H',
  amount,
  asset: 'USDC',
  status: 'active',
  createdAt: '2026-01-02T00:00:00.000Z',
  ...overrides,
})

const amounts = (page: Page) => page.locator('.bond__amount')

test.describe('bond list', () => {
  test.beforeEach(async ({ page }) => {
    await mockHorizonBalance(page)
    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url())
      if (!url.pathname.endsWith('/bonds')) {
        await route.fulfill({ json: { items: [] } })
        return
      }
      await route.fulfill({
        json:
          url.searchParams.get('cursor') === 'page-2'
            ? { items: [bond('b4', '900', { status: 'pending' })] }
            : {
                items: [bond('b1', '100'), bond('b2', 'not-a-number'), bond('b3', '300')],
                nextCursor: 'page-2',
              },
      })
    })
  })

  test('loads the second page, isolates a bad row and keeps sort and filter on reload', async ({
    page,
  }) => {
    await page.goto('/bond')
    await connectMockWallet(page)

    await expect(amounts(page)).toHaveText(['100 USDC', '300 USDC'])
    await expect(page.getByText('1 bond could not be read and is not shown.')).toBeVisible()
    await expect(
      page.getByText('Showing 2 of 2 loaded bonds. More are available.')
    ).toBeVisible()

    await page.getByRole('button', { name: 'Load more' }).click()
    await expect(amounts(page)).toHaveCount(3)
    await expect(page.getByText('Showing 3 of 3 bonds')).toBeFocused()
    await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0)

    await page.getByRole('radio', { name: 'Amount' }).click()
    await expect(amounts(page)).toHaveText(['900 USDC', '300 USDC', '100 USDC'])

    await page.getByLabel('Filter bonds by status').selectOption('active')
    await expect(amounts(page)).toHaveText(['300 USDC', '100 USDC'])
    await expect(page).toHaveURL(/\/bond\?status=active&sort=amount$/)

    await page.reload()
    // The mocked session may or may not be restored after a reload.
    const walletMenu = page.getByRole('button', { name: /wallet menu for/i })
    await expect(
      walletMenu.or(page.getByRole('button', { name: 'Connect wallet' })).first()
    ).toBeVisible()
    if (!(await walletMenu.isVisible())) await connectMockWallet(page)

    await expect(page.getByRole('radio', { name: 'Amount' })).toBeChecked()
    await expect(page.getByLabel('Filter bonds by status')).toHaveValue('active')
    await expect(amounts(page)).toHaveText(['300 USDC', '100 USDC'])

    await page.getByLabel('Filter bonds by status').selectOption('slashed')
    await expect(page.getByRole('heading', { name: 'No slashed bonds' })).toBeVisible()
  })
})
