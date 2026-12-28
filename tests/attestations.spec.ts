import { buildAttestation, buildAttestationList, expect, test } from './fixtures/api'
import { connectMockWallet } from './helpers/wallet'
import { MOCK_WALLET_ADDRESS } from './mocks/freighter-api.mock'

const SUBJECT = MOCK_WALLET_ADDRESS
const CREATED_AT = '2026-11-20T12:00:00.000Z'

test.describe('attestations page', () => {
  test('shows validation feedback and does not submit an invalid Stellar address', async ({
    page,
    api,
  }) => {
    api.use({ attestations: [] })

    await page.goto('/attestations')
    await expect(page.getByRole('heading', { name: 'Attestations', level: 1 })).toBeVisible()
    await connectMockWallet(page)

    await page.getByRole('textbox', { name: 'Subject Address' }).fill('not-a-stellar-address')
    await page.getByRole('textbox', { name: 'Evidence' }).fill('Evidence for the invalid address')
    await page.getByRole('button', { name: 'Submit Attestation', exact: true }).click()

    await expect(
      page.getByText(/Invalid address\. Stellar public keys are 56 characters/)
    ).toBeVisible()
    await expect(page.getByRole('dialog', { name: 'Confirm Attestation Submission' })).toHaveCount(
      0
    )
    expect(api.submissions.attestations).toHaveLength(0)
  })

  test('submits a valid attestation once and renders it in the timeline', async ({ page, api }) => {
    api.use({ attestations: [] })

    await page.goto('/attestations')
    await expect(page.getByRole('heading', { name: 'Attestations', level: 1 })).toBeVisible()
    await connectMockWallet(page)

    const evidence = 'Playwright verified the attestation submission flow.'
    await page.getByRole('textbox', { name: 'Subject Address' }).fill(SUBJECT)
    await page.getByRole('textbox', { name: 'Evidence' }).fill(evidence)
    await page.getByRole('button', { name: 'Submit Attestation', exact: true }).click()

    const confirmation = page.getByRole('dialog', { name: 'Confirm Attestation Submission' })
    await expect(confirmation).toBeVisible()
    await confirmation.getByLabel(/type confirm to submit attestation/i).fill('CONFIRM')
    await confirmation.getByRole('button', { name: 'Submit Attestation', exact: true }).click()

    await expect.poll(() => api.submissions.attestations.length).toBe(1)
    expect(api.submissions.attestations[0]).toMatchObject({
      subject: SUBJECT,
      type: 'identity',
      evidence,
    })
    await expect(page.getByText(evidence)).toBeVisible()
    await expect(confirmation).toHaveCount(0)
  })

  test('filters the timeline by status tone', async ({ page, api }) => {
    api.use({
      attestations: [
        buildAttestation({
          id: 'attestation-accepted',
          subject: SUBJECT,
          type: 'identity',
          evidence: 'Accepted attestation evidence',
          actor: 'Validator One',
          status: 'accepted',
          createdAt: CREATED_AT,
        }),
        buildAttestation({
          id: 'attestation-needs-update',
          subject: SUBJECT,
          type: 'peer-vouch',
          evidence: 'Needs update attestation evidence',
          actor: 'Validator Two',
          status: 'needs-update',
          createdAt: '2026-11-19T12:00:00.000Z',
        }),
        buildAttestation({
          id: 'attestation-in-review',
          subject: SUBJECT,
          type: 'credential',
          evidence: 'In review attestation evidence',
          actor: 'Validator Three',
          status: 'in-review',
          createdAt: '2026-11-18T12:00:00.000Z',
        }),
      ],
    })

    await page.goto('/attestations')
    await expect(page.getByRole('heading', { name: 'Attestations', level: 1 })).toBeVisible()
    await expect(page.getByText('Accepted attestation evidence')).toBeVisible()
    await expect(page.getByText('Needs update attestation evidence')).toBeVisible()
    await expect(page.getByText('In review attestation evidence')).toBeVisible()

    await page
      .getByRole('combobox', { name: 'Filter attestations by status' })
      .selectOption('warning')

    await expect(page.getByText('Needs update attestation evidence')).toBeVisible()
    await expect(page.getByText('Accepted attestation evidence')).toHaveCount(0)
    await expect(page.getByText('In review attestation evidence')).toHaveCount(0)
  })

  test('opens detail drawer, supports deep-link reload, returns focus on Escape, and loads older items', async ({
    page,
    api,
  }) => {
    const page1Items = [
      buildAttestation({
        id: 'att-1',
        subject: SUBJECT,
        type: 'identity',
        evidence: 'First page attestation evidence',
        actor: 'Validator One',
        status: 'accepted',
        createdAt: CREATED_AT,
      }),
    ]
    const page2Items = [
      buildAttestation({
        id: 'att-older-1',
        subject: SUBJECT,
        type: 'credential',
        evidence: 'Older page attestation evidence',
        actor: 'Validator Two',
        status: 'in-review',
        createdAt: '2026-11-10T12:00:00.000Z',
      }),
    ]

    api.use({
      attestations: ({ cursor }) =>
        cursor === 'cursor-1'
          ? buildAttestationList(page2Items)
          : buildAttestationList(page1Items, 'cursor-1'),
    })

    await page.goto('/attestations')
    await expect(page.getByText('First page attestation evidence')).toBeVisible()

    // Open drawer by clicking the row button
    const viewDetailsBtn = page.getByRole('button', { name: /view details/i }).first()
    await viewDetailsBtn.click()

    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('First page attestation evidence')
    await expect(page).toHaveURL(/\?attestation=att-1/)

    // Reloading with ?attestation=<id> reopens the drawer
    await page.reload()
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByRole('dialog')).toContainText('First page attestation evidence')

    // Closing with Escape returns focus to the originating row button
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /view details/i }).first()).toBeFocused()

    // Load older attestations via cursor
    await page.getByRole('button', { name: /load older/i }).click()
    await expect(page.getByText('Older page attestation evidence')).toBeVisible()
    await expect(page.getByRole('button', { name: /load older/i })).toHaveCount(0)
  })
})
