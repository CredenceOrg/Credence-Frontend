import {
  buildTrustScore,
  DEFAULT_WALLET_ADDRESS,
  expect,
  test,
  type Page,
} from './fixtures/api'

const ADDRESS = DEFAULT_WALLET_ADDRESS

// The lookup form gates fetches behind a connected Freighter wallet, which
// isn't available in CI. Seeding a recent-lookup entry lets the test trigger
// a real trust-score fetch through the "Recent Lookups" list instead, which
// doesn't require a wallet connection.
async function seedRecentLookup(page: Page) {
  await page.addInitScript((address) => {
    window.localStorage.setItem(
      'credence:recent-lookups',
      JSON.stringify([{ address, timestamp: Date.now() }])
    )
  }, ADDRESS)
}

test.describe('trust score page', () => {
  test('loads with mocked data and renders key numbers', async ({ page, api }) => {
    await seedRecentLookup(page)
    api.use({
      trustScore: buildTrustScore({
        address: ADDRESS,
        score: 840,
        tier: 'gold',
        attestations: 12,
        updatedAt: '2026-06-29T10:00:00Z',
      }),
    })

    await page.goto('/trust')
    await page.waitForLoadState('networkidle')

    await expect(page.getByRole('heading', { name: 'Trust Score', level: 1 })).toBeVisible()

    await page.getByRole('button', { name: /^Look up address/ }).click()

    const gauge = page.getByRole('progressbar', { name: /Trust score: 840 out of 1000, gold tier/i })
    await expect(gauge).toBeVisible()

    await expect(page.locator('.trust-gauge__score-value')).toHaveText('840')
    await expect(page.locator('.trust-gauge__tier-badge')).toHaveText('Gold')
    await expect(page.locator('.tier-badge')).toHaveText('Gold Tier')
  })

  test('shows an error state when the lookup fails', async ({ page, api }) => {
    await seedRecentLookup(page)
    api.fail('/trust-score/**', 500)

    await page.goto('/trust')
    await page.waitForLoadState('networkidle')

    await page.getByRole('button', { name: /^Look up address/ }).click()

    await expect(
      page.getByRole('region', { name: 'Trust score results' }).getByRole('alert')
    ).toContainText('Unable to load trust score')
    await expect(page.locator('.trust-gauge__score-value')).toHaveCount(0)
  })
})
