import { test, expect, type Page } from '@playwright/test'

const RTL_PSEUDO_LOCALE = 'ar-XB'

async function activatePseudoLocale(page: Page): Promise<void> {
  await page.addInitScript((locale) => {
    try {
      // `credence:locale` is read by useLocale; `i18nextLng` is i18next's own
      // detector cache so the language is already set when the app boots.
      window.localStorage.setItem('credence:locale', locale)
      window.localStorage.setItem('i18nextLng', locale)
    } catch {
      // localStorage may be unavailable in some contexts; the test will fail
      // on the dir assertion if the locale was not applied.
    }
  }, RTL_PSEUDO_LOCALE)
}

const ROUTES = ['/', '/trust', '/settings'] as const

test.describe('ar-XB RTL pseudo-locale smoke', () => {
  for (const route of ROUTES) {
    test(`${route} renders right-to-left without horizontal overflow`, async ({ page }) => {
      await activatePseudoLocale(page)
      await page.goto(route)

      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')

      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), {
          message: `${route} should not overflow horizontally under ar-XB`,
        })
        .toBeLessThanOrEqual(0)
    })
  }
})
