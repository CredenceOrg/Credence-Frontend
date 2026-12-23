import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nextProvider } from 'react-i18next'
import i18n from '../i18n/config'
import ToastProvider from '../components/ToastProvider'
import { HorizonError } from '../lib/horizon'
import TransactionDetail from './TransactionDetail'

const HASH = 'a'.repeat(64)

const mockGetTransactionDetail = vi.fn()
vi.mock('../lib/horizon', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/horizon')>()
  return {
    ...actual,
    getTransactionDetail: (...args: unknown[]) => mockGetTransactionDetail(...args),
  }
})

const mockListTransactions = vi.fn()
vi.mock('../api/operations', () => ({
  listTransactions: (...args: unknown[]) => mockListTransactions(...args),
}))

vi.mock('../context/SettingsContext', () => ({
  useSettings: () => ({
    network: 'public',
    addressDisplay: 'short',
    toastsEnabled: true,
    autoDismiss: '5s',
    quietHoursEnabled: false,
  }),
}))

vi.mock('../context/WalletContext', () => ({
  useWallet: () => ({
    address: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
    network: 'public',
    connected: true,
  }),
}))

vi.mock('../hooks/useDocumentTitle', () => ({
  useDocumentTitle: () => undefined,
}))

function renderDetail() {
  return render(
    <I18nextProvider i18n={i18n}>
      <ToastProvider>
        <MemoryRouter initialEntries={[`/transactions/${HASH}`]}>
          <Routes>
            <Route path="/transactions/:hash" element={<TransactionDetail />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </I18nextProvider>
  )
}

describe('TransactionDetail', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockListTransactions.mockResolvedValue({
      items: [],
      nextCursor: undefined,
    })
  })

  it('renders Horizon ledger, fee, memo, source, and decoded operations for a confirmed tx', async () => {
    mockListTransactions.mockResolvedValueOnce({
      items: [
        {
          id: 'tx-1',
          type: 'bond',
          amountUsdc: 250,
          status: 'confirmed',
          timestamp: '2026-12-20T12:00:00Z',
          hash: HASH,
        },
      ],
      nextCursor: undefined,
    })

    mockGetTransactionDetail.mockResolvedValueOnce({
      status: 'found',
      hash: HASH,
      successful: true,
      ledger: 5123456,
      createdAt: '2026-12-20T12:00:00Z',
      feeCharged: '100',
      maxFee: '1000',
      sourceAccount: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
      memoType: 'text',
      memo: 'bond-deposit',
      operationCount: 1,
      operations: [
        {
          id: '1001',
          type: 'payment',
          from: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
          to: 'GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB6T',
          amount: '250.0000000',
          assetCode: 'USDC',
        },
      ],
    })

    renderDetail()

    await waitFor(() => {
      expect(screen.getByText('5123456')).toBeInTheDocument()
    })
    expect(screen.getByText('100 stroops')).toBeInTheDocument()
    expect(screen.getByText(/bond-deposit/)).toBeInTheDocument()
    expect(screen.getByText('payment')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows pending banner when Horizon returns 404', async () => {
    mockGetTransactionDetail.mockResolvedValueOnce({ status: 'notFound' })

    renderDetail()

    await waitFor(() => {
      expect(screen.getByText('Transaction pending on Horizon')).toBeInTheDocument()
    })
  })

  it('shows mismatch warning banner when API status disagrees with Horizon', async () => {
    mockListTransactions.mockResolvedValueOnce({
      items: [
        {
          id: 'tx-mismatch',
          type: 'bond',
          amountUsdc: 100,
          status: 'confirmed',
          timestamp: '2026-12-20T12:00:00Z',
          hash: HASH,
        },
      ],
      nextCursor: undefined,
    })

    mockGetTransactionDetail.mockResolvedValueOnce({
      status: 'found',
      hash: HASH,
      successful: false,
      ledger: 5123456,
      createdAt: '2026-12-20T12:00:00Z',
      feeCharged: '100',
      maxFee: '1000',
      sourceAccount: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
      memoType: 'none',
      operationCount: 0,
      operations: [],
    })

    renderDetail()

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Status mismatch detected')
    })
  })

  it('renders error state when Horizon lookup fails', async () => {
    mockGetTransactionDetail.mockRejectedValueOnce(new HorizonError(503, 'Service unavailable'))

    renderDetail()

    await waitFor(() => {
      expect(screen.getByText('Unable to load transaction from Horizon')).toBeInTheDocument()
    })
  })
})
