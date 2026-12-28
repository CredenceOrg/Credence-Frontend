import React, { useState } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, act, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import {
  SettingsProvider,
  useSettings,
  useSettingsActions,
  useSettingsState,
} from './SettingsContext'
import {
  WalletProvider,
  useWalletActions,
  useWalletStateContext,
} from './WalletContext'
import { ToastProvider } from '../components/ToastProvider'
import type { UseWalletState } from '../hooks/useWallet'

// --- Outbox mock so we can deterministically trigger outbox count changes ---
let mockOutboxCount = 0
const outboxListeners = new Set<() => void>()

vi.mock('../lib/offlineOutbox', () => ({
  getOutboxPendingCount: () => mockOutboxCount,
  subscribeOutbox: (listener: () => void) => {
    outboxListeners.add(listener)
    return () => {
      outboxListeners.delete(listener)
    }
  },
  flushOutbox: vi.fn().mockResolvedValue(undefined),
  clearOutbox: vi.fn(() => {
    mockOutboxCount = 0
  }),
}))

function emitOutboxCount(next: number) {
  mockOutboxCount = next
  outboxListeners.forEach((fn) => fn())
}

// --- Idle timeout mock so we can deterministically open the warning dialog ---
const idleCallbacks: Array<() => void> = []

vi.mock('../hooks/useIdleTimeout', () => ({
  useIdleTimeout: ({ timeoutMs, onIdle }: { timeoutMs: number; onIdle: () => void }) => {
    if (timeoutMs > 0) {
      idleCallbacks.push(onIdle)
    }
  },
}))

// --- Wallet hook mock so we can deterministically flip wallet state ---
const stableConnect = vi.fn().mockResolvedValue(undefined)
const stableDisconnect = vi.fn()
const stableSelectAdapter = vi.fn()
const stableSignTransaction = vi.fn()

let mockWalletHookState: UseWalletState = {
  address: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
  isConnected: true,
  isConnecting: false,
  isRestoring: false,
  error: null,
  connect: stableConnect,
  disconnect: stableDisconnect,
  network: 'public',
  adapterId: 'freighter',
  availableAdapters: [],
  selectAdapter: stableSelectAdapter,
  signTransaction: stableSignTransaction,
}

vi.mock('../hooks/useWallet', () => ({
  useWallet: () => mockWalletHookState,
}))

vi.mock('../lib/crossTab', () => ({
  createCrossTabBus: () => ({
    publish: vi.fn(),
    close: vi.fn(),
  }),
}))

describe('Context render count isolation', () => {
  beforeEach(() => {
    localStorage.clear()
    mockOutboxCount = 0
    outboxListeners.clear()
    idleCallbacks.length = 0
    mockWalletHookState = {
      address: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
      isConnected: true,
      isConnecting: false,
      isRestoring: false,
      error: null,
      connect: stableConnect,
      disconnect: stableDisconnect,
      network: 'public',
      adapterId: 'freighter',
      availableAdapters: [],
      selectAdapter: stableSelectAdapter,
      signTransaction: stableSignTransaction,
    }
  })

  it('does not re-render Settings action-only consumers on outbox count or theme changes', () => {
    let actionsRenderCount = 0
    let stateRenderCount = 0

    const ActionsProbe = React.memo(function ActionsProbe() {
      actionsRenderCount += 1
      const { applyThemeMode } = useSettingsActions()
      return (
        <button type="button" onClick={() => applyThemeMode('dark')}>
          Dark
        </button>
      )
    })

    const StateProbe = React.memo(function StateProbe() {
      stateRenderCount += 1
      const { themeMode, pendingOfflineSaveCount } = useSettingsState()
      return (
        <div>
          <span data-testid="theme">{themeMode}</span>
          <span data-testid="outbox">{pendingOfflineSaveCount}</span>
        </div>
      )
    })

    render(
      <SettingsProvider>
        <ActionsProbe />
        <StateProbe />
      </SettingsProvider>
    )

    expect(actionsRenderCount).toBe(1)
    expect(stateRenderCount).toBe(1)
    expect(screen.getByTestId('outbox').textContent).toBe('0')

    // Trigger unrelated outbox count change
    act(() => {
      emitOutboxCount(3)
    })

    expect(screen.getByTestId('outbox').textContent).toBe('3')
    expect(stateRenderCount).toBe(2)
    expect(actionsRenderCount).toBe(1)

    // Trigger theme change via action-only consumer
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }))

    expect(screen.getByTestId('theme').textContent).toBe('dark')
    expect(stateRenderCount).toBe(3)
    expect(actionsRenderCount).toBe(1)
  })

  it('does not re-render Wallet action-only or state consumers when idle warning dialog opens', () => {
    let walletActionsRenderCount = 0
    let walletStateRenderCount = 0

    const WalletActionsProbe = React.memo(function WalletActionsProbe() {
      walletActionsRenderCount += 1
      const { connect } = useWalletActions()
      return (
        <button type="button" onClick={() => void connect()}>
          Connect
        </button>
      )
    })

    const WalletStateProbe = React.memo(function WalletStateProbe() {
      walletStateRenderCount += 1
      const { address } = useWalletStateContext()
      return <span data-testid="wallet-addr">{address}</span>
    })

    render(
      <MemoryRouter>
        <SettingsProvider>
          <ToastProvider>
            <WalletProvider>
              <WalletActionsProbe />
              <WalletStateProbe />
            </WalletProvider>
          </ToastProvider>
        </SettingsProvider>
      </MemoryRouter>
    )

    const actionsCountBeforeDialog = walletActionsRenderCount
    const stateCountBeforeDialog = walletStateRenderCount

    // Open the SessionTimeoutDialog via the idle timeout callback
    act(() => {
      idleCallbacks[0]?.()
    })

    expect(walletActionsRenderCount).toBe(actionsCountBeforeDialog)
    expect(walletStateRenderCount).toBe(stateCountBeforeDialog)
  })

  it('does not re-render Wallet action-only consumers when wallet state changes', () => {
    let walletActionsRenderCount = 0
    let walletStateRenderCount = 0

    const WalletActionsProbe = React.memo(function WalletActionsProbe() {
      walletActionsRenderCount += 1
      const { disconnect } = useWalletActions()
      return (
        <button type="button" onClick={disconnect}>
          Disconnect
        </button>
      )
    })

    const WalletStateProbe = React.memo(function WalletStateProbe() {
      walletStateRenderCount += 1
      const { address } = useWalletStateContext()
      return <span data-testid="wallet-addr">{address}</span>
    })

    function Harness() {
      const [, setTick] = useState(0)
      return (
        <MemoryRouter>
          <SettingsProvider>
            <ToastProvider>
              <WalletProvider>
                <WalletActionsProbe />
                <WalletStateProbe />
                <button
                  type="button"
                  onClick={() => {
                    mockWalletHookState = {
                      ...mockWalletHookState,
                      address: 'GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBWHF',
                    }
                    setTick((n) => n + 1)
                  }}
                >
                  Change Wallet
                </button>
              </WalletProvider>
            </ToastProvider>
          </SettingsProvider>
        </MemoryRouter>
      )
    }

    render(<Harness />)

    const actionsCountBefore = walletActionsRenderCount
    const stateCountBefore = walletStateRenderCount

    fireEvent.click(screen.getByRole('button', { name: 'Change Wallet' }))

    expect(screen.getByTestId('wallet-addr').textContent).toBe(
      'GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBWHF'
    )
    expect(walletStateRenderCount).toBeGreaterThan(stateCountBefore)
    expect(walletActionsRenderCount).toBe(actionsCountBefore)
  })

  it('keeps useSettings facade compatible with split contexts', () => {
    function FacadeConsumer() {
      const { themeMode, applyThemeMode } = useSettings()
      return (
        <button type="button" onClick={() => applyThemeMode('light')}>
          {themeMode}
        </button>
      )
    }

    render(
      <SettingsProvider>
        <FacadeConsumer />
      </SettingsProvider>
    )

    fireEvent.click(screen.getByRole('button'))
    expect(screen.getByRole('button').textContent).toBe('light')
  })
})
