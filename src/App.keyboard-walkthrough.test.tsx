import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { createAppRoutes } from './App'

let mockWalletState = {
  address: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  isConnected: true,
  isConnecting: false,
  connected: true,
  isRestoring: false,
  error: null,
  connect: vi.fn(),
  disconnect: vi.fn(),
  network: 'public',
  lastReauthTime: null,
  reauth: vi.fn(),
  requestReauth: vi.fn(),
  isReauthRequired: vi.fn(() => false),
}

vi.mock('./context/WalletContext', () => ({
  useWallet: () => mockWalletState,
  useWalletContext: () => mockWalletState,
  WalletProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))

vi.mock('./hooks/useTransactions', () => ({
  useTransactions: () => ({
    data: [
      {
        id: 'tx-1',
        type: 'bond_create',
        amountUsdc: 1000,
        status: 'confirmed',
        timestamp: '2026-06-15T10:30:00Z',
        hash: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0',
      },
    ],
    isLoading: false,
    error: null,
    refetch: vi.fn(),
    pendingTimeouts: [],
  }),
}))

vi.mock('./hooks/useTrustScore', () => ({
  useTrustScore: () => ({
    data: null,
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }),
}))

afterEach(() => {
  document.body.focus()
})

function renderAt(path: string) {
  const isConnected = path !== '/'
  mockWalletState = {
    ...mockWalletState,
    address: isConnected ? 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' : '',
    connected: isConnected,
    isConnected,
  }
  const router = createMemoryRouter(createAppRoutes(), { initialEntries: [path] })
  return render(<RouterProvider router={router} />)
}

async function tabToElement(
  user: ReturnType<typeof userEvent.setup>,
  target: HTMLElement,
  maxSteps = 80
): Promise<void> {
  document.body.focus()
  for (let i = 0; i < maxSteps; i++) {
    await user.tab()
    if (document.activeElement === target) return
  }
  throw new Error(
    `Could not reach "${target.textContent?.trim() || 'target'}" via Tab within ${maxSteps} steps`
  )
}

describe('keyboard-only walkthrough', () => {
  describe('home page /', () => {
    beforeEach(() => renderAt('/'))

    it('tabs to the Create bond CTA', async () => {
      const user = userEvent.setup()
      const cta = await screen.findByRole('link', { name: /create bond/i })
      expect(cta).toBeVisible()
      await tabToElement(user, cta)
      expect(cta).toHaveFocus()
    })

    it('tabs to the View trust score CTA', async () => {
      const user = userEvent.setup()
      const cta = await screen.findByRole('link', { name: /view trust score/i })
      expect(cta).toBeVisible()
      await tabToElement(user, cta)
      expect(cta).toHaveFocus()
    })
  })

  describe('dashboard /dashboard', () => {
    beforeEach(() => renderAt('/dashboard'))

    it('renders the Dashboard heading', async () => {
      expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument()
    })

    it('tabs to the Back to summary button', async () => {
      const user = userEvent.setup()
      const cta = await screen.findByRole('button', { name: /back to summary/i })
      expect(cta).toBeVisible()
      await tabToElement(user, cta)
      expect(cta).toHaveFocus()
    })
  })

  describe('bond /bond', () => {
    beforeEach(() => renderAt('/bond'))

    it('tabs to the Create bond button', async () => {
      const user = userEvent.setup()
      const cta = await screen.findByRole('button', { name: /^Create bond$/i })
      expect(cta).toBeVisible()
      await tabToElement(user, cta)
      expect(cta).toHaveFocus()
    })

    it('renders the Bond USDC heading', async () => {
      expect(await screen.findByRole('heading', { name: /Bond USDC/i })).toBeInTheDocument()
    })
  })

  describe('trust score /trust', () => {
    beforeEach(() => renderAt('/trust'))

    it('tabs to the How trust is earned button', async () => {
      const user = userEvent.setup()
      const cta = await screen.findByRole('button', { name: /how trust is earned/i })
      expect(cta).toBeVisible()
      await tabToElement(user, cta)
      expect(cta).toHaveFocus()
    })
  })

  describe('attestations /attestations', () => {
    beforeEach(() => renderAt('/attestations'))

    it('tabs to the Submit Attestation button', async () => {
      const user = userEvent.setup()
      const cta = await screen.findByRole('button', { name: /submit attestation/i })
      expect(cta).toBeVisible()
      await tabToElement(user, cta)
      expect(cta).toHaveFocus()
    })
  })

  describe('transactions /transactions', () => {
    beforeEach(() => renderAt('/transactions'))

    it('tabs to the status filter', async () => {
      const user = userEvent.setup()
      const filter = await screen.findByRole('combobox', { name: /filter/i })
      expect(filter).toBeVisible()
      await tabToElement(user, filter)
      expect(filter).toHaveFocus()
    })
  })

  describe('settings /settings', () => {
    beforeEach(() => renderAt('/settings'))

    it('renders the Settings heading', async () => {
      expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument()
    })
  })

  describe('not found /*', () => {
    beforeEach(() => renderAt('/nonexistent'))

    it('tabs to the Back to Home button', async () => {
      const user = userEvent.setup()
      const cta = await screen.findByRole('button', { name: /back to home/i })
      expect(cta).toBeVisible()
      await tabToElement(user, cta)
      expect(cta).toHaveFocus()
    })
  })
})
