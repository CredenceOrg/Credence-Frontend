import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import i18n from '../i18n'
import NetworkIndicator from './NetworkIndicator'
import { useSettings, type SettingsState } from '../context/SettingsContext'
import { useWallet, type WalletContextValue } from '../context/WalletContext'

vi.mock('../context/SettingsContext', () => ({
  useSettings: vi.fn(),
}))

vi.mock('../context/WalletContext', () => ({
  useWallet: vi.fn(),
}))

function mockSettings(network: unknown) {
  vi.mocked(useSettings).mockReturnValue({
    network: network as 'public',
  } as Partial<SettingsState> as SettingsState)
}

function mockWallet(overrides: Partial<WalletContextValue> = {}) {
  vi.mocked(useWallet).mockReturnValue({
    isConnected: false,
    network: null,
    ...overrides,
  } as Partial<WalletContextValue> as WalletContextValue)
}

function renderIndicator() {
  return render(
    <MemoryRouter>
      <NetworkIndicator />
    </MemoryRouter>
  )
}

describe('NetworkIndicator', () => {
  beforeEach(async () => {
    await act(async () => {
      await i18n.changeLanguage('en')
    })
    mockSettings('public')
    mockWallet({ isConnected: false, network: null })
  })

  afterEach(async () => {
    await act(async () => {
      await i18n.changeLanguage('en')
    })
  })

  it('shows only the app network when the wallet is disconnected', () => {
    mockSettings('public')
    mockWallet({ isConnected: false, network: null })

    renderIndicator()

    const status = screen.getByRole('status')
    expect(status).toHaveAttribute('aria-label', 'Active network: Public (Mainnet)')
    expect(status).toHaveTextContent('Public (Mainnet)')
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('shows the matched app network when wallet and app networks agree', () => {
    mockSettings('test')
    mockWallet({ isConnected: true, network: 'test' })

    renderIndicator()

    const status = screen.getByRole('status')
    expect(status).toHaveAttribute('aria-label', 'Active network: Test (Testnet)')
    expect(status).toHaveTextContent('Test (Testnet)')
    expect(status).toHaveClass('networkIndicator--testnet')
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('shows a warning pill linking to settings when wallet and app networks mismatch', () => {
    mockSettings('public')
    mockWallet({ isConnected: true, network: 'test' })

    renderIndicator()

    const status = screen.getByRole('status')
    expect(status).toHaveClass('networkIndicator--mismatch')

    const link = screen.getByRole('link', {
      name: 'Wallet on Test (Testnet), app on Public (Mainnet). Change network in Settings',
    })
    expect(link).toHaveAttribute('href', '/settings#network-heading')
    expect(link).toHaveTextContent('Wallet on Test (Testnet), app on Public (Mainnet)')
  })

  it('renders Spanish labels when the locale is switched to es', async () => {
    await act(async () => {
      await i18n.changeLanguage('es')
    })

    mockSettings('public')
    mockWallet({ isConnected: true, network: 'test' })

    renderIndicator()

    const link = screen.getByRole('link', {
      name: 'Cartera en Test (Testnet), aplicación en Public (Mainnet). Cambiar red en Ajustes',
    })
    expect(link).toHaveAttribute('href', '/settings#network-heading')
    expect(link).toHaveTextContent('Cartera en Test (Testnet), aplicación en Public (Mainnet)')
  })
})
