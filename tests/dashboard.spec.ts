import {
  buildActivityItem,
  buildBond,
  buildTrustScore,
  expect,
  test,
  type Page,
} from './fixtures/api'
import { connectMockWallet } from './helpers/wallet'

async function seedDashboardState(page: Page) {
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
}

test.describe('dashboard page', () => {
  test.beforeEach(async ({ page, api }) => {
    await seedDashboardState(page)
    api.mockHorizonBalance(null)
  })

  test('renders trust gauge, active bonds summary, and recent activity', async ({ page, api }) => {
    api.use({
      trustScore: buildTrustScore({ score: 840, tier: 'gold' }),
      bonds: [
        buildBond({
          id: 'dash-bond-1',
          amount: '1250.00',
          status: 'active',
          maturesAt: '2099-07-23T12:00:00Z',
        }),
        buildBond({
          id: 'dash-bond-2',
          amount: '750.00',
          status: 'active',
          maturesAt: '2099-08-23T12:00:00Z',
        }),
      ],
      activity: [
        buildActivityItem({
          id: 'dash-act-1',
          title: 'Bond created',
          description: 'Locked 1,250 USDC into a reputation bond.',
          statusLabel: 'Accepted',
          tone: 'success',
        }),
      ],
    })

    await page.goto('/dashboard')
    await connectMockWallet(page)

    await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible()

    // Active bonds summary loads automatically on wallet connect
    const bondsSummary = page.getByRole('list', { name: 'Active bond summary' })
    await expect(bondsSummary).toBeVisible()
    await expect(page.getByText('2,000 USDC')).toBeVisible()
    await expect(page.getByText('2 active bonds')).toBeVisible()

    // Trust score lookup is triggered via the widget retry/refresh action
    const trustWidget = page.locator('.dashboard__widget').filter({ hasText: 'Trust Score' })
    await trustWidget
      .getByRole('button', { name: /Refresh trust score|Try again/i })
      .first()
      .click()
    await expect(page.locator('#dashboard-trust-gauge .trust-gauge__score-value')).toHaveText('840')
    await expect(page.locator('#dashboard-trust-gauge')).toHaveAttribute('data-score', '840')

    // Recent activity lookup
    const activityWidget = page.locator('.dashboard__widget').filter({ hasText: 'Recent Activity' })
    await activityWidget
      .getByRole('button', { name: /Refresh recent activity|Try again/i })
      .first()
      .click()
    await expect(page.getByText('Bond created')).toBeVisible()
    await expect(page.getByText('Locked 1,250 USDC into a reputation bond.')).toBeVisible()
  })

  test('renders empty states when there are no bonds or activity', async ({ page, api }) => {
    api.use({
      bonds: [],
      activity: [],
      trustScore: buildTrustScore({ score: 500, tier: 'silver' }),
    })

    await page.goto('/dashboard')
    await connectMockWallet(page)

    await expect(page.getByRole('heading', { name: 'No active bonds' })).toBeVisible()

    const activityWidget = page.locator('.dashboard__widget').filter({ hasText: 'Recent Activity' })
    await activityWidget
      .getByRole('button', { name: /Refresh recent activity|Try again/i })
      .first()
      .click()
    await expect(page.getByRole('heading', { name: 'No activity yet' })).toBeVisible()
  })

  test('pins and unpins widgets to reorder the dashboard grid', async ({ page, api }) => {
    api.use({
      bonds: [buildBond({ id: 'pin-bond-1', amount: '500.00', status: 'active' })],
      activity: [buildActivityItem({ id: 'pin-act-1', title: 'Pinned activity event' })],
    })

    await page.goto('/dashboard')
    await connectMockWallet(page)

    const widgets = page.locator('.dashboard__widget')
    await expect(widgets).toHaveCount(4)
    await expect(widgets.first()).toContainText('Trust Score')

    await page.getByRole('button', { name: 'Pin Recent Activity' }).click()
    await expect(page.getByRole('button', { name: 'Unpin Recent Activity' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await expect(widgets.first()).toContainText('Recent Activity')

    await page.getByRole('button', { name: 'Unpin Recent Activity' }).click()
    await expect(page.getByRole('button', { name: 'Pin Recent Activity' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
    await expect(widgets.first()).toContainText('Trust Score')
  })

  test('shows widget error states and recovers on retry', async ({ page, api }) => {
    api.use({
      bonds: [buildBond({ id: 'retry-bond-1', amount: '400.00', status: 'active' })],
      trustScore: buildTrustScore({ score: 780, tier: 'gold' }),
      activity: [buildActivityItem({ id: 'retry-act-1', title: 'Recovered activity' })],
    })
    api.fail('/bonds', 500)
    api.fail('/trust-score/**', 500)
    api.fail('/activity/**', 500)

    await page.goto('/dashboard')
    await connectMockWallet(page)

    // Bonds widget fails on initial load and recovers on Try again
    const bondsWidget = page.locator('.dashboard__widget').filter({ hasText: 'Active Bonds' })
    await expect(bondsWidget.getByText('Unable to load bonds')).toBeVisible()

    // Trust Score fails on refresh
    const trustWidget = page.locator('.dashboard__widget').filter({ hasText: 'Trust Score' })
    await trustWidget
      .getByRole('button', { name: /Refresh trust score|Try again/i })
      .first()
      .click()
    await expect(trustWidget.getByText('Unable to load trust score')).toBeVisible()

    // Activity fails on refresh
    const activityWidget = page.locator('.dashboard__widget').filter({ hasText: 'Recent Activity' })
    await activityWidget
      .getByRole('button', { name: /Refresh recent activity|Try again/i })
      .first()
      .click()
    await expect(activityWidget.getByText('Unable to load activity')).toBeVisible()

    // Clear overrides and retry all three widgets
    api.clearOverrides()

    await bondsWidget.getByRole('button', { name: 'Try again' }).click()
    await expect(bondsWidget.locator('.dashboard__metric')).toHaveText('400 USDC')

    await trustWidget.getByRole('button', { name: 'Try again' }).click()
    await expect(page.locator('#dashboard-trust-gauge .trust-gauge__score-value')).toHaveText('780')

    await activityWidget.getByRole('button', { name: 'Try again' }).click()
    await expect(activityWidget.getByText('Recovered activity')).toBeVisible()
  })
})
