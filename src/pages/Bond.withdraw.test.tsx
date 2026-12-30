import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import Bond from './Bond'
import ToastProvider from '../components/ToastProvider'
import { SettingsProvider } from '../context/SettingsContext'
import { useBonds } from '../hooks/useBonds'
import { useBondMutation } from '../hooks/useBondMutation'
import { useTransactions } from '../hooks/useTransactions'
import { useWallet } from '../context/WalletContext'
import type { Bond as ApiBond } from '../api/types'

vi.mock('../hooks/useBonds', () => ({
  useBonds: vi.fn(),
}))

vi.mock('../hooks/useBondMutation', () => ({
  useBondMutation: vi.fn(),
}))

vi.mock('../hooks/useTransactions', () => ({
  useTransactions: vi.fn(),
}))

vi.mock('../context/WalletContext', () => ({
  useWallet: vi.fn(),
}))

const mockWithdrawBond = vi.fn()
const mockRefetchBonds = vi.fn()
const mockAddPendingTransaction = vi.fn()

const MOCK_BONDS: ApiBond[] = [
  {
    id: '1',
    borrower: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    amount: '1000.00',
    asset: 'USDC',
    status: 'pending',
    createdAt: '2026-01-01T00:00:00Z',
    maturesAt: '2099-01-01T00:00:00Z',
  },
  {
    id: '2',
    borrower: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    amount: '500.00',
    asset: 'USDC',
    status: 'active',
    createdAt: '2026-01-02T00:00:00Z',
  },
]

function renderBond() {
  return render(
    <MemoryRouter initialEntries={['/bond']}>
      <SettingsProvider>
        <ToastProvider>
          <Bond />
        </ToastProvider>
      </SettingsProvider>
    </MemoryRouter>
  )
}

async function openWithdrawDialogForBond(amountLabel: string) {
  const row = screen.getAllByText(amountLabel)[0].closest('li') as HTMLElement
  const withdrawButton = within(row).getByRole('button', { name: /^withdraw$/i })
  fireEvent.click(withdrawButton)
  return screen.findByRole('dialog')
}

async function confirmWithdraw(dialog: HTMLElement) {
  const input = within(dialog).getByRole('textbox')
  fireEvent.change(input, { target: { value: 'CONFIRM' } })
  const confirmButton = within(dialog).getByRole('button', { name: /withdraw bond/i })
  fireEvent.click(confirmButton)
  return confirmButton
}

async function findToastWithText(pattern: RegExp): Promise<HTMLElement> {
  const matches = await screen.findAllByText(pattern)
  const toast = matches.map((node) => node.closest('.toast')).find(Boolean)
  expect(toast).toBeTruthy()
  return toast as HTMLElement
}

beforeEach(() => {
  vi.clearAllMocks()
  mockWithdrawBond.mockReset()
  mockRefetchBonds.mockReset().mockResolvedValue(undefined)
  mockAddPendingTransaction.mockReset()

  vi.mocked(useBonds).mockReturnValue({
    data: MOCK_BONDS,
    isLoading: false,
    error: null,
    refetch: mockRefetchBonds,
    hasMore: false,
    loadMore: vi.fn().mockResolvedValue(undefined),
    isLoadingMore: false,
    loadMoreError: null,
    droppedCount: 0,
  })

  vi.mocked(useBondMutation).mockReturnValue({
    withdrawBond: mockWithdrawBond,
    createBond: vi.fn(),
    isCreating: false,
    isWithdrawing: false,
    createError: null,
    withdrawError: null,
  })

  vi.mocked(useTransactions).mockReturnValue({
    addPendingTransaction: mockAddPendingTransaction,
  } as ReturnType<typeof useTransactions>)

  vi.mocked(useWallet).mockReturnValue({
    isConnected: true,
    address: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    connect: vi.fn(),
    disconnect: vi.fn(),
    isConnecting: false,
    error: null,
    network: 'public',
  } as unknown as ReturnType<typeof useWallet>)
})

describe('Bond withdraw flow', () => {
  test('success: closes dialog, shows toast with the real mutation hash, and returns focus', async () => {
    mockWithdrawBond.mockResolvedValueOnce({
      ok: true,
      data: { bondId: '1', transactionHash: 'abc123' },
    })

    renderBond()
    const dialog = await openWithdrawDialogForBond('1,000 USDC')
    await confirmWithdraw(dialog)

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    expect(mockWithdrawBond).toHaveBeenCalledTimes(1)
    expect(mockWithdrawBond).toHaveBeenCalledWith({ bondId: '1', expectedAmount: 1000 })
    expect(mockRefetchBonds).toHaveBeenCalledTimes(1)
    expect(mockAddPendingTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'withdraw',
        hash: 'abc123',
        status: 'pending',
        amountUsdc: 1000,
      })
    )

    const successToast = await findToastWithText(/Bond withdrawn/i)
    const link = within(successToast).getByRole('link', { name: /stellar explorer/i })
    expect(link.getAttribute('href')).toMatch(/\/tx\/abc123$/)

    const row = screen.getAllByText('1,000 USDC')[0].closest('li') as HTMLElement
    const withdrawBtn = within(row).getByRole('button', { name: /^withdraw$/i })
    await waitFor(() => {
      expect(document.activeElement).toBe(withdrawBtn)
    })
  })

  test('rejection: keeps dialog open, shows retryable error, and does not refetch or toast', async () => {
    mockWithdrawBond.mockResolvedValueOnce({
      ok: false,
      code: 'rejected',
      message: '',
      retryable: false,
    })

    renderBond()
    const dialog = await openWithdrawDialogForBond('1,000 USDC')
    await confirmWithdraw(dialog)

    expect(await within(dialog).findByText(/Request rejected in Freighter/i)).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: /retry/i })).toBeInTheDocument()

    const confirmAgain = within(dialog).getByRole('button', { name: /withdraw bond/i })
    expect(confirmAgain).not.toBeDisabled()
    expect(screen.queryAllByText(/Bond withdrawn/i)).toHaveLength(0)
    expect(mockRefetchBonds).not.toHaveBeenCalled()
    expect(mockAddPendingTransaction).not.toHaveBeenCalled()
  })

  test('network failure: retry calls withdrawBond again and completes with the returned hash', async () => {
    mockWithdrawBond.mockResolvedValueOnce({
      ok: false,
      code: 'network',
      message: 'Network error',
      retryable: true,
    })
    mockWithdrawBond.mockResolvedValueOnce({
      ok: true,
      data: { bondId: '1', transactionHash: 'retryhash' },
    })

    renderBond()
    const dialog = await openWithdrawDialogForBond('1,000 USDC')
    await confirmWithdraw(dialog)

    const retryBtn = await within(dialog).findByRole('button', { name: /retry/i })
    fireEvent.click(retryBtn)

    await waitFor(() => {
      expect(mockWithdrawBond).toHaveBeenCalledTimes(2)
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    const successToast = await findToastWithText(/Bond withdrawn/i)
    const link = within(successToast).getByRole('link', { name: /stellar explorer/i })
    expect(link.getAttribute('href')).toMatch(/\/tx\/retryhash$/)
  })

  test('double-click confirm only calls withdrawBond once', async () => {
    let resolve!: (value: unknown) => void
    mockWithdrawBond.mockReturnValue(
      new Promise((res) => {
        resolve = res
      })
    )

    renderBond()
    const dialog = await openWithdrawDialogForBond('1,000 USDC')
    const input = within(dialog).getByRole('textbox')
    fireEvent.change(input, { target: { value: 'CONFIRM' } })
    const confirmBtn = within(dialog).getByRole('button', { name: /withdraw bond/i })
    fireEvent.click(confirmBtn)
    fireEvent.click(confirmBtn)

    await waitFor(() => {
      expect(mockWithdrawBond).toHaveBeenCalledTimes(1)
    })

    resolve({ ok: true, data: { bondId: '1', transactionHash: 'abc123' } })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
  })

  test('after success, opening another bond dialog has enabled buttons', async () => {
    mockWithdrawBond.mockResolvedValueOnce({
      ok: true,
      data: { bondId: '1', transactionHash: 'abc123' },
    })

    renderBond()
    const dialog = await openWithdrawDialogForBond('1,000 USDC')
    await confirmWithdraw(dialog)

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    const secondDialog = await openWithdrawDialogForBond('500 USDC')
    const cancelBtn = within(secondDialog).getByRole('button', { name: /^cancel$/i })
    expect(cancelBtn).not.toBeDisabled()

    fireEvent.change(within(secondDialog).getByRole('textbox'), { target: { value: 'CONFIRM' } })
    const confirmBtn = within(secondDialog).getByRole('button', { name: /withdraw bond/i })
    expect(confirmBtn).not.toBeDisabled()
    expect(confirmBtn.textContent).toMatch(/withdraw bond/i)
  })

  test('toast shows the returned hash instead of any hard-coded literal', async () => {
    mockWithdrawBond.mockResolvedValueOnce({
      ok: true,
      data: { bondId: '1', transactionHash: 'abc123' },
    })

    renderBond()
    const dialog = await openWithdrawDialogForBond('1,000 USDC')
    await confirmWithdraw(dialog)

    const successToast = await findToastWithText(/Bond withdrawn/i)
    expect(successToast.textContent).toContain('Bond withdrawn')
    expect(successToast.querySelector('a')?.getAttribute('href')).toMatch(/\/tx\/abc123$/)
  })
})
