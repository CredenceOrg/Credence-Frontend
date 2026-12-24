import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../i18n'
import SignIn from './SignIn'
import type { WalletError, WalletErrorCode } from '../hooks/useWallet'

const mockConnect = vi.fn<() => Promise<void>>()
const mockUseWallet = vi.fn()

vi.mock('../context/WalletContext', () => ({
  useWallet: () => mockUseWallet(),
}))

function renderSignIn(initialEntry = '/signin') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/signin" element={<SignIn />} />
        <Route path="/dashboard" element={<div>Dashboard Page</div>} />
        <Route path="/" element={<div>Home Page</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

function makeWalletState(overrides: {
  isConnected?: boolean
  isConnecting?: boolean
  error?: WalletError | null
} = {}) {
  return {
    address: '',
    isConnected: false,
    connected: false,
    isConnecting: false,
    isRestoring: false,
    error: null,
    network: null,
    lastReauthTime: null,
    connect: mockConnect,
    disconnect: vi.fn(),
    reauth: vi.fn(),
    requestReauth: vi.fn(),
    isReauthRequired: vi.fn(() => false),
    ...overrides,
  }
}

describe('SignIn', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockConnect.mockResolvedValue(undefined)
    mockUseWallet.mockReturnValue(makeWalletState())
  })

  it('redirects to a safe next path when connected', () => {
    mockUseWallet.mockReturnValue(makeWalletState({ isConnected: true }))
    renderSignIn('/signin?next=/dashboard')
    expect(screen.getByText('Dashboard Page')).toBeInTheDocument()
  })

  it.each<[WalletErrorCode, RegExp]>([
    ['not_installed', /freighter wallet extension is not installed/i],
    ['rejected', /connection request was rejected/i],
    ['timeout', /connection request timed out/i],
    ['network_mismatch', /different stellar network/i],
    ['unknown', /could not connect to your wallet/i],
  ])('renders role="alert" message for %s error', (code, pattern) => {
    mockUseWallet.mockReturnValue(
      makeWalletState({ error: { code, message: 'raw error' } }),
    )
    renderSignIn()

    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent(pattern)
  })

  it('renders a Freighter install link when wallet is not installed', () => {
    mockUseWallet.mockReturnValue(
      makeWalletState({
        error: { code: 'not_installed', message: 'not installed' },
      }),
    )
    renderSignIn()

    const link = screen.getByRole('link', { name: /install freighter/i })
    expect(link).toHaveAttribute('href', 'https://www.freighter.app/')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('calls connect again when retrying after an error', () => {
    mockUseWallet.mockReturnValue(
      makeWalletState({
        error: { code: 'rejected', message: 'rejected' },
      }),
    )
    renderSignIn()

    fireEvent.click(screen.getByRole('button', { name: /connect wallet/i }))
    expect(mockConnect).toHaveBeenCalledTimes(1)
  })
})
