import { createRef } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import WalletConnect, { WALLET_CONNECT_DEMO_ADDRESS } from './WalletConnect'
import { formatAddressForDisplay } from '../lib/stellar'

describe('WalletConnect (controlled mode)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders Connect wallet with an accessible name when disconnected (controlled)', () => {
    render(<WalletConnect status="disconnected" />)
    const btn = screen.getByRole('button', { name: /connect wallet/i })
    expect(btn).toBeInTheDocument()
    expect(btn).toHaveAccessibleName(/connect wallet/i)
  })

  it('forwards triggerRef to the Connect button when disconnected', () => {
    const ref = createRef<HTMLButtonElement>()
    render(<WalletConnect status="disconnected" triggerRef={ref} />)
    expect(ref.current).toBe(screen.getByRole('button', { name: /connect wallet/i }))
  })

  it('forwards a callback triggerRef to the connected menu trigger', () => {
    const triggerRef = vi.fn()
    render(
      <WalletConnect
        status="connected"
        address={WALLET_CONNECT_DEMO_ADDRESS}
        triggerRef={triggerRef}
      />
    )
    expect(triggerRef).toHaveBeenCalledWith(screen.getByTestId('wallet-connected-trigger'))
  })

  it('shows connecting state (Button isLoading) when status=connecting (controlled)', () => {
    render(<WalletConnect status="connecting" />)
    expect(screen.getByRole('button', { name: /connecting wallet/i })).toBeDisabled()
  })

  it('shows connected state with truncated address when status=connected (controlled)', () => {
    render(<WalletConnect status="connected" address={WALLET_CONNECT_DEMO_ADDRESS} />)
    const friendly = formatAddressForDisplay(WALLET_CONNECT_DEMO_ADDRESS, 'friendly')
    expect(
      screen.getByRole('button', { name: new RegExp(`wallet menu for ${friendly}`, 'i') })
    ).toBeInTheDocument()
    expect(screen.getByText(friendly)).toBeInTheDocument()
  })

  it('opens the dropdown and closes on Escape with focus restore', async () => {
    render(
      <WalletConnect status="connected" address={WALLET_CONNECT_DEMO_ADDRESS} />
    )
    const trigger = screen.getByTestId('wallet-connected-trigger')
    fireEvent.click(trigger)
    expect(screen.getByRole('menu', { name: /wallet actions/i })).toBeInTheDocument()
    expect(trigger).toHaveAttribute('aria-expanded', 'true')

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(document.activeElement).toBe(trigger)
  })

  it('exposes copy, explorer, and disconnect menu items', () => {
    render(
      <WalletConnect
        status="connected"
        address={WALLET_CONNECT_DEMO_ADDRESS}
        network="public"
      />
    )
    fireEvent.click(screen.getByTestId('wallet-connected-trigger'))

    expect(screen.getByRole('menuitem', { name: /copy address/i })).toBeInTheDocument()
    const explorer = screen.getByRole('menuitem', { name: /view on explorer/i })
    expect(explorer).toHaveAttribute(
      'href',
      `https://stellar.expert/explorer/public/account/${WALLET_CONNECT_DEMO_ADDRESS}`
    )
    expect(screen.getByRole('menuitem', { name: /disconnect/i })).toBeInTheDocument()
  })

  it('builds the explorer link for the test network using testnet', () => {
    render(
      <WalletConnect
        status="connected"
        address={WALLET_CONNECT_DEMO_ADDRESS}
        network="test"
      />
    )
    fireEvent.click(screen.getByTestId('wallet-connected-trigger'))

    const explorer = screen.getByRole('menuitem', { name: /view on explorer/i })
    expect(explorer).toHaveAttribute(
      'href',
      `https://stellar.expert/explorer/testnet/account/${WALLET_CONNECT_DEMO_ADDRESS}`
    )
  })

  it('builds the explorer link for the public network using public', () => {
    render(
      <WalletConnect
        status="connected"
        address={WALLET_CONNECT_DEMO_ADDRESS}
        network="public"
      />
    )
    fireEvent.click(screen.getByTestId('wallet-connected-trigger'))

    const explorer = screen.getByRole('menuitem', { name: /view on explorer/i })
    expect(explorer).toHaveAttribute(
      'href',
      `https://stellar.expert/explorer/public/account/${WALLET_CONNECT_DEMO_ADDRESS}`
    )
  })

  it('calls onDisconnect and closes the menu', () => {
    const onDisconnect = vi.fn()
    render(
      <WalletConnect
        status="connected"
        address={WALLET_CONNECT_DEMO_ADDRESS}
        onDisconnect={onDisconnect}
      />
    )
    fireEvent.click(screen.getByTestId('wallet-connected-trigger'))
    fireEvent.click(screen.getByRole('menuitem', { name: /disconnect/i }))
    expect(onDisconnect).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('uses the friendly truncation rule (GABC…WXYZ)', () => {
    const friendly = formatAddressForDisplay(WALLET_CONNECT_DEMO_ADDRESS, 'friendly')
    expect(friendly).toMatch(/^G.{5}….+$/)
    expect(friendly.length).toBeLessThan(WALLET_CONNECT_DEMO_ADDRESS.length)
  })
})

// Demo / Storybook mode — uncontrolled internal state machine.
// This path is intentionally kept for Storybook stories and isolated demos
// only. Production code must never render WalletConnect without `status`.
describe('WalletConnect (uncontrolled / Storybook demo mode)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    // Silence the dev-only guard warning for uncontrolled renders in this suite.
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('renders Connect wallet when rendered uncontrolled (demo mode)', () => {
    render(<WalletConnect />)
    const btn = screen.getByRole('button', { name: /connect wallet/i })
    expect(btn).toBeInTheDocument()
  })

  it('runs demo state machine: clicking Connect transitions to connecting then connected', async () => {
    render(<WalletConnect />)
    fireEvent.click(screen.getByRole('button', { name: /connect wallet/i }))

    expect(screen.getByRole('button', { name: /connecting wallet/i })).toBeDisabled()

    await act(async () => {
      vi.advanceTimersByTime(900)
    })

    const friendly = formatAddressForDisplay(WALLET_CONNECT_DEMO_ADDRESS, 'friendly')
    expect(
      screen.getByRole('button', { name: new RegExp(`wallet menu for ${friendly}`, 'i') })
    ).toBeInTheDocument()
    expect(screen.getByText(friendly)).toBeInTheDocument()
  })
})
