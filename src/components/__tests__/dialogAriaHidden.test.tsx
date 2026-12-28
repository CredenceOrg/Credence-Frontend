/**
 * Regression test: no role=dialog may have an aria-hidden ancestor.
 *
 * Issue #1655 — Seven dialog components rendered their role="dialog" element
 * inside a backdrop div with aria-hidden="true", removing the dialog from the
 * accessibility tree. This suite ensures the fix holds and catches regressions.
 *
 * Each test opens the dialog, finds the role="dialog" element, and asserts:
 *   1. The dialog is present in the document.
 *   2. No ancestor has aria-hidden="true".
 *   3. Backdrop click still closes the dialog.
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AttestationDetailDrawer from '../AttestationDetailDrawer'
import ConfirmDialog from '../ConfirmDialog'
import KeyboardShortcutsDialog from '../KeyboardShortcutsDialog'
import ReauthPrompt from '../ReauthPrompt'
import WhatsNewDialog from '../WhatsNewDialog'
import ActionLauncher from '../ActionLauncher'
import ConnectWalletModal from '../ConnectWalletModal'
import type { ActivityItem } from '../../events'

// ---------------------------------------------------------------------------
// Shared mocks
// ---------------------------------------------------------------------------

vi.mock('../../hooks/useProductUpdates', () => ({
  useProductUpdates: vi.fn(() => ({
    updates: [],
    unreadCount: 0,
    isLoading: false,
    error: null,
    markAllRead: vi.fn(),
    refetch: vi.fn(),
  })),
  PRODUCT_UPDATES_STORAGE_KEY: 'credence:last-seen-update-id',
}))

vi.mock('../../context/WalletContext', () => ({
  useWallet: () => ({
    connect: vi.fn(),
    isConnected: false,
    isConnecting: false,
    error: null,
    disconnect: vi.fn(),
    address: '',
    network: null,
  }),
}))

vi.mock('../../context/SettingsContext', () => ({
  useSettings: () => ({ network: 'testnet' }),
}))

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Asserts that no ancestor of the dialog has aria-hidden="true". */
function assertNoAriaHiddenAncestor(dialog: HTMLElement): void {
  let node: HTMLElement | null = dialog.parentElement
  while (node) {
    expect(
      node.getAttribute('aria-hidden'),
      `Expected no aria-hidden="true" ancestor, but found one on <${node.tagName.toLowerCase()}>`
    ).not.toBe('true')
    node = node.parentElement
  }
}

const DRAWER_LABELS = {
  closeAria: 'Close attestation details',
  closeText: 'Close',
  validator: 'Validator',
  transaction: 'Transaction hash',
  rule: 'Rule',
  windowOrNote: 'Note',
  evidence: 'Evidence',
  timestamp: 'Timestamp',
  viewOnExplorer: 'View on Stellar Explorer',
  emptyTitle: 'No attestation selected',
}

const SAMPLE_ITEM: ActivityItem = {
  id: 'test-1',
  timestamp: '2026-01-01T00:00:00.000Z',
  title: 'Test attestation',
  description: 'Test description',
  actor: 'Validator A',
  statusLabel: 'Accepted',
  tone: 'success',
  meta: 'Tx abc123',
  status: 'accepted',
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    cb(0)
    return 0
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  document.body.style.overflow = ''
})

describe('No role=dialog has an aria-hidden ancestor when open', () => {
  it('AttestationDetailDrawer — dialog is not inside an aria-hidden ancestor', () => {
    render(
      <AttestationDetailDrawer
        open
        item={SAMPLE_ITEM}
        onClose={vi.fn()}
        labels={DRAWER_LABELS}
      />
    )
    const dialog = screen.getByRole('dialog', { name: /test attestation/i })
    expect(dialog).toBeInTheDocument()
    assertNoAriaHiddenAncestor(dialog)
  })

  it('AttestationDetailDrawer — backdrop click still closes the dialog', () => {
    const onClose = vi.fn()
    render(
      <AttestationDetailDrawer
        open
        item={SAMPLE_ITEM}
        onClose={onClose}
        labels={DRAWER_LABELS}
      />
    )
    const backdrop = document.querySelector('.attestationDrawer__backdrop') as HTMLElement
    expect(backdrop).not.toBeNull()
    // Simulate a mousedown+click that started on the backdrop (outside the drawer)
    fireEvent.mouseDown(backdrop, { target: backdrop })
    fireEvent.click(backdrop, { target: backdrop })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('ConfirmDialog — dialog is not inside an aria-hidden ancestor', () => {
    render(
      <ConfirmDialog
        open
        title="Confirm action"
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />
    )
    const dialog = screen.getByRole('dialog', { name: /confirm action/i })
    expect(dialog).toBeInTheDocument()
    assertNoAriaHiddenAncestor(dialog)
  })

  it('KeyboardShortcutsDialog — dialog is not inside an aria-hidden ancestor', () => {
    render(<KeyboardShortcutsDialog open onClose={vi.fn()} />)
    const dialog = screen.getByRole('dialog', { name: /keyboard shortcuts/i })
    expect(dialog).toBeInTheDocument()
    assertNoAriaHiddenAncestor(dialog)
  })

  it('ReauthPrompt — dialog is not inside an aria-hidden ancestor', () => {
    render(
      <ReauthPrompt
        open
        onConfirm={vi.fn(async () => {})}
        onCancel={vi.fn()}
      />
    )
    const dialog = screen.getByRole('dialog', { name: /re-authenticate to view balances/i })
    expect(dialog).toBeInTheDocument()
    assertNoAriaHiddenAncestor(dialog)
  })

  it('WhatsNewDialog — dialog is not inside an aria-hidden ancestor', () => {
    render(<WhatsNewDialog open onClose={vi.fn()} />)
    const dialog = screen.getByRole('dialog', { name: /what.s new/i })
    expect(dialog).toBeInTheDocument()
    assertNoAriaHiddenAncestor(dialog)
  })

  it('ConnectWalletModal — dialog is not inside an aria-hidden ancestor', () => {
    render(<ConnectWalletModal open onClose={vi.fn()} />)
    const dialog = screen.getByRole('dialog', { name: /connect.*wallet/i })
    expect(dialog).toBeInTheDocument()
    assertNoAriaHiddenAncestor(dialog)
  })

  it('ActionLauncher — dialog is not inside an aria-hidden ancestor', () => {
    render(
      <MemoryRouter>
        <ActionLauncher open onClose={vi.fn()} onOpenKeyboardShortcuts={vi.fn()} />
      </MemoryRouter>
    )
    const dialog = screen.getByRole('dialog', { name: /command launcher/i })
    expect(dialog).toBeInTheDocument()
    assertNoAriaHiddenAncestor(dialog)
  })
})
