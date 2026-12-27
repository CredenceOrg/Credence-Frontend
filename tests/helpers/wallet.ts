import { expect, type Page } from '@playwright/test'

export async function connectMockWallet(page: Page) {
  await page.getByRole('button', { name: 'Connect wallet' }).first().click()
  await page.getByRole('dialog', { name: 'Connect Freighter Wallet' })
    .getByRole('button', { name: 'Connect', exact: true })
    .click()
  await expect(page.getByRole('button', { name: /wallet menu for/i })).toBeVisible()
}
