import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Transactions from './Transactions'
import type { Transaction } from '../api/types'

// ── Mocks ───────────────────────────────────────────────────────────
const mockUseTransactions = vi.fn()
vi.mock('../hooks/useTransactions', () => ({
  useTransactions: () => mockUseTransactions(),
  fetchTransactionsPage: vi.fn(),
  MAX_PAGES: 1000,
}))

vi.mock('../context/WalletContext', () => ({
  useWallet: () => ({ address: 'GABC123', network: 'test' }),
}))

vi.mock('../context/SettingsContext', () => ({
  useSettings: () => ({ network: 'public' }),
}))

vi.mock('../hooks/useDocumentTitle', () => ({
  useDocumentTitle: () => undefined,
}))

vi.mock('../components/ToastProvider', () => ({
  useToast: () => ({ addToast: vi.fn() }),
}))

const VIRTUALIZED_ROW_COUNT = 1200

function makeTransactions(count: number): Transaction[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `tx-${index}`,
    hash: `hash-${index}`,
    type: 'bond',
    amountUsdc: 100,
    status: 'confirmed',
    timestamp: '2026-01-15T12:00:00Z',
  })) as Transaction[]
}

beforeEach(() => {
  mockUseTransactions.mockReturnValue({
    data: makeTransactions(VIRTUALIZED_ROW_COUNT),
    isLoading: false,
    error: null,
    refetch: vi.fn(),
    page: 1,
    totalPages: 1,
    hasNextPage: false,
    goToPage: vi.fn(),
    prefetchPage: vi.fn(),
    pendingTimeouts: [],
  })
})

afterEach(() => {
  vi.clearAllMocks()
})

describe('Transactions virtualized scroll reset', () => {
  it('scrolls the table container back to the top when the status filter changes', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <Transactions />
      </MemoryRouter>
    )

    const table = screen.getByRole('table')
    const container = table.parentElement as HTMLDivElement
    expect(container.style.overflowY).toBe('auto')

    // Simulate a user scrolling part-way down the virtualized list.
    Object.defineProperty(container, 'scrollTop', {
      value: 640,
      writable: true,
      configurable: true,
    })
    fireEvent.scroll(container)
    expect(container.scrollTop).toBe(640)

    // "all" and "confirmed" contain the same rows, so the filtered length does
    // not change: only the URL filter dependency can reset the scroll.
    await user.selectOptions(
      screen.getByRole('combobox', { name: /filter by status/i }),
      'confirmed'
    )

    await waitFor(() => expect(container.scrollTop).toBe(0))
  })
})
