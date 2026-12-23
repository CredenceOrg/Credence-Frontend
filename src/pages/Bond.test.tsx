import { render as renderBase, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest'
import Bond from './Bond'
import { useBonds, type UseBondsResult } from '../hooks/useBonds'
import type { Bond as ApiBond } from '../api/types'
import { ApiError } from '../api/client'

vi.mock('../hooks/useBonds', () => ({
  useBonds: vi.fn(),
}))

const mockAddToast = vi.fn()
const mockConnect = vi.fn()
const mockNavigate = vi.fn()
const mockSetNetwork = vi.fn()

let mockConnected = true
let mockAppNetwork: 'public' | 'test' = 'public'
let mockWalletNetwork: 'public' | 'test' | null = 'public'
let mockNetworkMismatch = {
  mismatch: false,
  expected: 'Public (Mainnet)',
  actual: '',
}

const mockBonds: ApiBond[] = [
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
  {
    id: '3',
    borrower: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    amount: '750.00',
    asset: 'USDC',
    status: 'slashed',
    createdAt: '2026-01-03T00:00:00Z',
  },
]

vi.mock('../components/ToastProvider', () => ({
  useToast: () => ({
    addToast: mockAddToast,
  }),
}))

vi.mock('../context/SettingsContext', () => ({
  useSettings: () => ({
    network: mockAppNetwork,
    setNetwork: mockSetNetwork,
  }),
}))

vi.mock('../context/WalletContext', () => ({
  useWallet: () => ({
    isConnected: mockConnected,
    address: mockConnected ? 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' : '',
    connect: mockConnect,
    disconnect: vi.fn(),
    isConnecting: false,
    error: null,
    network: mockWalletNetwork,
  }),
}))

vi.mock('../hooks/useNetworkMismatch', () => ({
  useNetworkMismatch: () => mockNetworkMismatch,
}))

vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => mockNavigate,
}))

vi.mock('../components/ConfirmDialog', () => ({
  default: vi.fn(() => null),
}))

function LocationProbe() {
  return <output data-testid="location-search">{useLocation().search}</output>
}

function render(ui: React.ReactElement, url = '/bond') {
  return renderBase(
    <MemoryRouter initialEntries={[url]}>
      {ui}
      <LocationProbe />
    </MemoryRouter>
  )
}

function bondsResult(overrides: Partial<UseBondsResult> = {}): UseBondsResult {
  return {
    data: mockBonds,
    isLoading: false,
    error: null,
    refetch: vi.fn().mockResolvedValue(undefined),
    hasMore: false,
    loadMore: vi.fn().mockResolvedValue(undefined),
    isLoadingMore: false,
    loadMoreError: null,
    droppedCount: 0,
    ...overrides,
  }
}

describe('Bond Page', () => {
  beforeEach(() => {
    vi.mocked(useBonds).mockReturnValue(bondsResult())
    mockAddToast.mockClear()
    mockConnect.mockClear()
    mockNavigate.mockClear()
    mockSetNetwork.mockClear()
    mockConnected = true
    mockAppNetwork = 'public'
    mockWalletNetwork = 'public'
    mockNetworkMismatch = {
      mismatch: false,
      expected: 'Public (Mainnet)',
      actual: '',
    }
  })

  it('renders the page header and description', () => {
    render(<Bond />)
    expect(screen.getByRole('heading', { name: /Bond USDC/i })).toBeInTheDocument()
    expect(screen.getByText(/Lock USDC into the Credence contract/i)).toBeInTheDocument()
  })

  it('renders bonds returned by the API', () => {
    render(<Bond />)
    expect(screen.getAllByText('1,000 USDC').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('500 USDC').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('750 USDC').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('Pending', { selector: ':not(option)' })).toBeInTheDocument()
  })

  it('shows a penalty button for bonds that have not matured', () => {
    render(<Bond />)
    const penaltyBtns = screen.getAllByRole('button', { name: /show penalty/i })
    expect(penaltyBtns).toHaveLength(1)
  })

  it('shows No early-withdrawal penalty for the active bond', () => {
    render(<Bond />)
    expect(screen.getAllByText(/No early-withdrawal penalty/i).length).toBeGreaterThanOrEqual(1)
  })

  it('disclosure starts collapsed (aria-expanded=false)', () => {
    render(<Bond />)
    const [firstBtn] = screen.getAllByRole('button', { name: /show penalty/i })
    expect(firstBtn).toHaveAttribute('aria-expanded', 'false')
  })

  it('toggles disclosure open and updates aria-expanded', async () => {
    const user = userEvent.setup()
    render(<Bond />)
    const [firstBtn] = screen.getAllByRole('button', { name: /show penalty/i })
    await user.click(firstBtn)
    expect(firstBtn).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: /hide penalty/i })).toBeInTheDocument()
  })

  it('disclosure panel is reachable via aria-controls', async () => {
    const user = userEvent.setup()
    render(<Bond />)
    const [firstBtn] = screen.getAllByRole('button', { name: /show penalty/i })
    const panelId = firstBtn.getAttribute('aria-controls')!
    await user.click(firstBtn)
    expect(document.getElementById(panelId)).toBeVisible()
  })

  it('locked bond breakdown shows 20% penalty and correct values', async () => {
    const user = userEvent.setup()
    render(<Bond />)
    // bond #1 is locked: 1000 USDC, 20% penalty → 200 USDC penalty, 800 USDC received
    const [lockedBtn] = screen.getAllByRole('button', { name: /show penalty/i })
    await user.click(lockedBtn)
    expect(screen.getByText('Penalty (20%)')).toBeInTheDocument()
    const penaltyAmount = screen.getByText('−200 USDC')
    expect(penaltyAmount).toBeInTheDocument()
    expect(penaltyAmount).toHaveClass('bond__penaltyAmount')
    expect(screen.getAllByText('800 USDC').length).toBeGreaterThanOrEqual(1)
  })

  it('renders the loading state while bonds are being fetched', () => {
    vi.mocked(useBonds).mockReturnValue(bondsResult({ data: [], isLoading: true }))

    render(<Bond />)
    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument()
  })

  it('renders an error state with a retry action when loading bonds fails', () => {
    const refetch = vi.fn().mockResolvedValue(undefined)
    vi.mocked(useBonds).mockReturnValue(
      bondsResult({ data: [], error: new ApiError(503, 'Service unavailable'), refetch })
    )

    render(<Bond />)
    fireEvent.click(screen.getByRole('button', { name: /try again/i }))
    expect(refetch).toHaveBeenCalledOnce()
  })

  it('renders the empty state when the API returns no bonds', () => {
    vi.mocked(useBonds).mockReturnValue(bondsResult({ data: [] }))

    render(<Bond />)
    expect(screen.getByText('No active bonds')).toBeInTheDocument()
  })

  it('shows the Create New Bond card with a create bond button when connected', () => {
    render(<Bond />)
    expect(screen.getByRole('button', { name: /^Create bond$/i })).toBeInTheDocument()
  })

  it('navigates to /bond/new when Create bond is clicked while connected', async () => {
    vi.useFakeTimers()
    render(<Bond />)
    fireEvent.click(screen.getByRole('button', { name: /^Create bond$/i }))
    await vi.runAllTimersAsync()
    expect(mockNavigate).toHaveBeenCalledWith('/bond/new')
    expect(mockConnect).not.toHaveBeenCalled()
    vi.useRealTimers()
  })

  it('calls connect when Create bond is clicked while disconnected', () => {
    mockConnected = false
    render(<Bond />)
    fireEvent.click(screen.getByRole('button', { name: /connect wallet to continue/i }))
    expect(mockConnect).toHaveBeenCalledTimes(1)
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it('shows wallet gating banner when disconnected', () => {
    mockConnected = false
    render(<Bond />)
    expect(
      screen.getByText(/Create bond and withdraw actions require a connected Stellar wallet/i)
    ).toBeInTheDocument()
  })

  it('shows a warning banner and disables create bond when the wallet network differs', () => {
    mockWalletNetwork = 'test'
    mockNetworkMismatch = {
      mismatch: true,
      expected: 'Public (Mainnet)',
      actual: 'Test (Testnet)',
    }
    render(<Bond />)

    const mismatchBanner = screen
      .getAllByRole('alert')
      .find((el) => el.textContent?.includes('Network mismatch'))
    expect(mismatchBanner).toHaveTextContent(
      /Credence is set to Public \(Mainnet\), but Freighter is on Test \(Testnet\)/i
    )
    expect(screen.getByRole('button', { name: /^Create bond$/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /^Create bond$/i })).toHaveAttribute(
      'aria-describedby',
      'bond-network-mismatch'
    )
    expect(
      screen.getByRole('button', { name: /switch app to test \(testnet\)/i })
    ).toBeInTheDocument()
  })

  it('switches the app network to the connected wallet network from the mismatch banner', () => {
    mockWalletNetwork = 'test'
    mockNetworkMismatch = {
      mismatch: true,
      expected: 'Public (Mainnet)',
      actual: 'Test (Testnet)',
    }
    render(<Bond />)

    fireEvent.click(screen.getByRole('button', { name: /switch app to test \(testnet\)/i }))
    expect(mockSetNetwork).toHaveBeenCalledWith('test')
  })

  describe('sort, filter and pagination', () => {
    const shownAmounts = () =>
      Array.from(document.querySelectorAll('.bond__amount'), (node) => node.textContent)

    it('restores sort and filter from the URL', () => {
      vi.mocked(useBonds).mockReturnValue(
        bondsResult({ data: [...mockBonds, { ...mockBonds[1]!, id: '4', amount: '600.00' }] })
      )
      render(<Bond />, '/bond?sort=amount&status=active')

      expect(shownAmounts()).toEqual(['600 USDC', '500 USDC'])
      expect(screen.getByRole('radio', { name: 'Amount' })).toBeChecked()
      expect(screen.getByLabelText('Filter bonds by status')).toHaveValue('active')
      expect(screen.getByText('Showing 2 of 4 bonds')).toHaveAttribute('aria-live', 'polite')
    })

    it('writes sort and filter to the URL and keeps other parameters', async () => {
      const user = userEvent.setup()
      render(<Bond />, '/bond?ref=home')
      expect(shownAmounts()).toEqual(['750 USDC', '500 USDC', '1,000 USDC'])

      await user.click(screen.getByRole('radio', { name: 'Amount' }))
      expect(shownAmounts()).toEqual(['1,000 USDC', '750 USDC', '500 USDC'])

      await user.selectOptions(screen.getByLabelText('Filter bonds by status'), 'slashed')
      expect(shownAmounts()).toEqual(['750 USDC'])
      expect(screen.getByTestId('location-search')).toHaveTextContent(
        '?ref=home&status=slashed&sort=amount'
      )
    })

    it.each([
      ['matured', 'No matured bonds'],
      ['settled', 'No settled bonds'],
      ['cancelled', 'No cancelled bonds'],
    ])('shows an empty state for the %s filter that can be cleared', async (status, title) => {
      const user = userEvent.setup()
      render(<Bond />, `/bond?status=${status}`)
      expect(screen.getByText(title)).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Show all bonds' }))
      expect(shownAmounts()).toHaveLength(3)
    })

    it('offers to load more even when no loaded bond matches the filter', async () => {
      const user = userEvent.setup()
      const loadMore = vi.fn().mockResolvedValue(undefined)
      vi.mocked(useBonds).mockReturnValue(bondsResult({ hasMore: true, loadMore }))
      render(<Bond />, '/bond?status=settled')

      expect(screen.getByText(/none of the bonds loaded so far match/i)).toBeInTheDocument()
      expect(
        screen.getByText('Showing 0 of 3 loaded bonds. More are available.')
      ).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Load more' }))
      expect(loadMore).toHaveBeenCalledOnce()
    })

    it('keeps the list visible when a later page fails', () => {
      vi.mocked(useBonds).mockReturnValue(
        bondsResult({ hasMore: true, loadMoreError: new ApiError(503, 'Service unavailable') })
      )
      render(<Bond />)

      expect(screen.getByText('Unable to load more bonds. Please try again.')).toBeInTheDocument()
      expect(shownAmounts()).toHaveLength(3)
    })

    it('reports dropped rows next to the valid ones', () => {
      vi.mocked(useBonds).mockReturnValue(bondsResult({ droppedCount: 2 }))
      render(<Bond />)

      expect(screen.getByText('2 bonds could not be read and are not shown.')).toBeInTheDocument()
      expect(shownAmounts()).toHaveLength(3)
    })

    it('does not claim there are no bonds when every row was dropped', () => {
      vi.mocked(useBonds).mockReturnValue(bondsResult({ data: [], droppedCount: 1 }))
      render(<Bond />)

      expect(screen.getByText('1 bond could not be read and is not shown.')).toBeInTheDocument()
      expect(screen.getByText('No bonds to show')).toBeInTheDocument()
      expect(screen.queryByText('No active bonds')).not.toBeInTheDocument()
    })
  })

  describe('bond row navigation to detail page', () => {
    it('renders bond rows with role="link"', () => {
      render(<Bond />)
      const rows = screen.getAllByRole('link')
      expect(rows.length).toBeGreaterThanOrEqual(3)
    })

    it('clicking a bond row navigates to /bond/:id', () => {
      render(<Bond />)
      const rows = screen.getAllByRole('link')
      fireEvent.click(rows[0])
      expect(mockNavigate).toHaveBeenCalledWith('/bond/1')
    })

    it('clicking the second bond row navigates to /bond/2', () => {
      render(<Bond />)
      const rows = screen.getAllByRole('link')
      fireEvent.click(rows[1])
      expect(mockNavigate).toHaveBeenCalledWith('/bond/2')
    })

    it('Enter key on a bond row navigates to /bond/:id', () => {
      render(<Bond />)
      const rows = screen.getAllByRole('link')
      fireEvent.keyDown(rows[0], { key: 'Enter' })
      expect(mockNavigate).toHaveBeenCalledWith('/bond/1')
    })

    it('Space key on a bond row navigates to /bond/:id', () => {
      render(<Bond />)
      const rows = screen.getAllByRole('link')
      fireEvent.keyDown(rows[0], { key: ' ' })
      expect(mockNavigate).toHaveBeenCalledWith('/bond/1')
    })

    it('shows time remaining text for bonds with durationDays', () => {
      render(<Bond />)
      expect(screen.getAllByText(/days remaining/i).length).toBeGreaterThanOrEqual(1)
    })
  })

  describe('transaction pending states', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    it('create bond button enters aria-busy while transaction is in flight', async () => {
      render(<Bond />)

      const createBtn = screen.getByRole('button', { name: /^Create bond$/i })
      expect(createBtn).not.toHaveAttribute('aria-busy', 'true')

      fireEvent.click(createBtn)
      expect(screen.getByRole('button', { name: /create bond/i })).toHaveAttribute(
        'aria-busy',
        'true'
      )

      await vi.runAllTimersAsync()
    })

    it('aria-live region announces "Submitting transaction…" while in flight', async () => {
      render(<Bond />)

      fireEvent.click(screen.getByRole('button', { name: /^Create bond$/i }))
      const statusAnnouncer = screen
        .getAllByRole('status')
        .find((el) => el.classList.contains('sr-only'))!
      expect(statusAnnouncer).toHaveTextContent('Submitting transaction…')

      await vi.runAllTimersAsync()
    })

    it('aria-live region is cleared after transaction completes', async () => {
      render(<Bond />)

      fireEvent.click(screen.getByRole('button', { name: /^Create bond$/i }))
      await vi.runAllTimersAsync()

      const statusAnnouncer = screen
        .getAllByRole('status')
        .find((el) => el.classList.contains('sr-only'))!
      expect(statusAnnouncer).toHaveTextContent('')
    })

    it('navigates to /bond/new after create transaction completes', async () => {
      render(<Bond />)

      fireEvent.click(screen.getByRole('button', { name: /^Create bond$/i }))
      await vi.runAllTimersAsync()

      expect(mockNavigate).toHaveBeenCalledWith('/bond/new')
    })

    it('prevents double-submit: second click while pending is a no-op', async () => {
      render(<Bond />)

      const createBtn = screen.getByRole('button', { name: /^Create bond$/i })
      fireEvent.click(createBtn)

      // Button is now disabled (aria-busy + disabled), second click should not fire
      fireEvent.click(createBtn)

      await vi.runAllTimersAsync()

      // navigate should only have been called once despite two clicks
      expect(mockNavigate).toHaveBeenCalledTimes(1)
    })

    it('create bond button resets to non-loading after transaction completes', async () => {
      render(<Bond />)

      fireEvent.click(screen.getByRole('button', { name: /^Create bond$/i }))
      await vi.runAllTimersAsync()

      const btn = screen.getByRole('button', { name: /^Create bond$/i })
      expect(btn).not.toHaveAttribute('aria-busy', 'true')
      expect(btn).not.toBeDisabled()
    })

    it('ties action buttons to the live status region and slash-penalty descriptions', () => {
      render(<Bond />)

      const statusRegion = screen
        .getAllByRole('status')
        .find((el) => el.classList.contains('sr-only'))!
      const createBtn = screen.getByRole('button', { name: /^Create bond$/i })
      expect(createBtn).toHaveAttribute('aria-controls', statusRegion.id)

      const withdrawBtns = screen.getAllByRole('button', { name: /^Withdraw$/i })
      for (const btn of withdrawBtns) {
        const describedBy = btn.getAttribute('aria-describedby')
        expect(describedBy).toBeTruthy()
        expect(document.getElementById(describedBy!)).toBeInTheDocument()
      }
    })
  })
})
