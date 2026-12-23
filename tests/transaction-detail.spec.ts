import { expect, test, type Page } from '@playwright/test'

const TX_HASH = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'

async function seedAndConnect(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      'credence:settings',
      JSON.stringify({
        themeMode: 'light',
        network: 'public',
        addressDisplay: 'short',
        toastsEnabled: true,
        autoDismiss: '5s',
        quietHoursEnabled: false,
      })
    )
    localStorage.setItem('credence:onboarding:onboardedAt', '2026-11-23T00:00:00Z')
  })

  await page.route('https://horizon.stellar.org/accounts/**', (route) =>
    route.fulfill({ json: { balances: [] } })
  )
}

async function connectMockWallet(page: Page) {
  await page.getByTestId('wallet-connect-btn').click()
  const dialog = page.getByRole('dialog', { name: 'Connect Freighter Wallet' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(page.getByTestId('wallet-connected-trigger')).toBeVisible()
}

test.describe('transaction detail route', () => {
  test('renders Horizon ledger, fee, memo, operations, and navigates from transactions table', async ({
    page,
  }) => {
    await seedAndConnect(page)

    await page.route('**/api/transactions*', (route) =>
      route.fulfill({
        json: {
          items: [
            {
              id: 'tx-1',
              type: 'bond',
              amountUsdc: 250,
              status: 'confirmed',
              timestamp: '2026-12-20T12:00:00Z',
              hash: TX_HASH,
            },
          ],
        },
      })
    )

    await page.route(`https://horizon.stellar.org/transactions/${TX_HASH}`, (route) =>
      route.fulfill({
        json: {
          hash: TX_HASH,
          successful: true,
          ledger: 5123456,
          created_at: '2026-12-20T12:00:00Z',
          fee_charged: '100',
          max_fee: '1000',
          source_account: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
          memo_type: 'text',
          memo: 'bond-deposit',
          operation_count: 1,
        },
      })
    )

    await page.route(`https://horizon.stellar.org/transactions/${TX_HASH}/operations*`, (route) =>
      route.fulfill({
        json: {
          _embedded: {
            records: [
              {
                id: '1001',
                type: 'payment',
                from: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
                to: 'GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB6T',
                amount: '250.0000000',
                asset_code: 'USDC',
              },
            ],
          },
        },
      })
    )

    await page.goto('/transactions')
    await connectMockWallet(page)

    const detailLink = page.getByRole('link', { name: /View transaction details for/i }).first()
    await expect(detailLink).toBeVisible()
    await detailLink.click()

    await expect(page).toHaveURL(new RegExp(`/transactions/${TX_HASH}`))
    await expect(page.getByRole('heading', { name: 'Transaction Detail' })).toBeVisible()
    await expect(page.getByText('5123456')).toBeVisible()
    await expect(page.getByText('100 stroops')).toBeVisible()
    await expect(page.getByText(/bond-deposit/)).toBeVisible()
    await expect(page.getByText('payment')).toBeVisible()
  })

  test('shows pending state on Horizon 404', async ({ page }) => {
    await seedAndConnect(page)

    await page.route('**/api/transactions*', (route) =>
      route.fulfill({ json: { items: [] } })
    )
    await page.route(`https://horizon.stellar.org/transactions/${TX_HASH}`, (route) =>
      route.fulfill({ status: 404, body: 'not found' })
    )

    await page.goto(`/transactions/${TX_HASH}`)
    await connectMockWallet(page)

    await expect(page.getByText('Transaction pending on Horizon')).toBeVisible()
  })

  test('shows mismatch warning banner when API status disagrees with Horizon', async ({
    page,
  }) => {
    await seedAndConnect(page)

    await page.route('**/api/transactions*', (route) =>
      route.fulfill({
        json: {
          items: [
            {
              id: 'tx-mismatch',
              type: 'bond',
              amountUsdc: 100,
              status: 'confirmed',
              timestamp: '2026-12-20T12:00:00Z',
              hash: TX_HASH,
            },
          ],
        },
      })
    )
    await page.route(`https://horizon.stellar.org/transactions/${TX_HASH}`, (route) =>
      route.fulfill({
        json: {
          hash: TX_HASH,
          successful: false,
          ledger: 5123456,
          created_at: '2026-12-20T12:00:00Z',
          fee_charged: '100',
          max_fee: '1000',
          source_account: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
          memo_type: 'none',
          operation_count: 0,
        },
      })
    )
    await page.route(`https://horizon.stellar.org/transactions/${TX_HASH}/operations*`, (route) =>
      route.fulfill({ json: { _embedded: { records: [] } } })
    )

    await page.goto(`/transactions/${TX_HASH}`)
    await connectMockWallet(page)

    await expect(page.getByRole('alert')).toContainText('Status mismatch detected')
  })
})
