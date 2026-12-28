import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import TrustCompare from './TrustCompare'

vi.mock('../hooks/useSeo', () => ({ useSeo: () => {} }))
vi.mock('../context/WalletContext', () => ({ useWallet: () => ({ address: '' }) }))
vi.mock('../hooks/useAddressBook', () => ({ useAddressBook: () => ({ entries: [] }) }))
vi.mock('../hooks/useRecentLookups', () => ({ useRecentLookups: () => [[]] }))
vi.mock('../hooks/useTrustScore', () => ({
  useTrustScore: (address: string) => ({
    data: {
      address,
      score: address.includes('AAAA') ? 90 : 40,
      tier: address.includes('AAAA') ? 'platinum' : 'silver',
      attestation_count: 2,
      last_updated: '2026-01-01T00:00:00Z',
    },
    loading: false,
    error: null,
  }),
}))
vi.mock('../hooks/useTrustHistory', () => ({
  useTrustHistory: (address: string, enabled = true) => ({
    data: enabled
      ? [
          { score: 10, recordedAt: '2026-01-01T00:00:00Z' },
          { score: address.includes('AAAA') ? 90 : 40, recordedAt: '2026-02-01T00:00:00Z' },
        ]
      : [],
    isLoading: false,
    error: null,
    refetch: () => {},
  }),
}))

const A = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
const B = 'GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB'

describe('TrustCompare', () => {
  beforeEach(() => vi.clearAllMocks())

  it('renders side-by-side cards and history chart for addresses in URL', async () => {
    render(
      <MemoryRouter initialEntries={[`/trust/compare?addresses=${A},${B}`]}>
        <Routes>
          <Route path="/trust/compare" element={<TrustCompare />} />
        </Routes>
      </MemoryRouter>
    )

    expect(screen.getByText(/Compare trust scores/i)).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByText(/Last update/i).length).toBeGreaterThan(0))
    expect(screen.getByText(A)).toBeInTheDocument()
    expect(screen.getByText(B)).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /comparing trust score history/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Remove/ })).toBeInTheDocument()
  })
})
