import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BondList } from '../api/types'
import { ApiError } from '../api/client'
import { MAX_AUTO_PAGES, MAX_PAGES, useBonds } from './useBonds'

const apiFetchMock = vi.fn<typeof import('../api/client').apiFetch>()

let mockAddress = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
let mockWalletNetwork: 'public' | 'test' | null = 'public'

vi.mock('../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client')>()
  return {
    ...actual,
    apiFetch: (...args: Parameters<typeof actual.apiFetch>) => apiFetchMock(...args),
  }
})

vi.mock('../context/WalletContext', () => ({
  useWallet: () => ({ address: mockAddress, network: mockWalletNetwork }),
}))

vi.mock('../context/SettingsContext', () => ({
  useSettings: () => ({ network: 'public' }),
}))

const bondList = (id: string, nextCursor?: string): BondList => ({
  nextCursor,
  items: [
    {
      id,
      borrower: mockAddress,
      amount: '100.00',
      asset: 'USDC',
      status: 'active',
      createdAt: '2026-01-01T00:00:00Z',
    },
  ],
})

beforeEach(() => {
  apiFetchMock.mockReset()
  mockAddress = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
  mockWalletNetwork = 'public'
})

describe('useBonds', () => {
  it('fetches the typed bond list for the connected wallet', async () => {
    apiFetchMock.mockResolvedValueOnce(bondList('bond-1'))

    const { result } = renderHook(() => useBonds())

    await waitFor(() => expect(result.current.data).toHaveLength(1))

    expect(apiFetchMock).toHaveBeenCalledWith(
      '/bonds?limit=100',
      expect.objectContaining({ identityEpoch: expect.any(Number) })
    )
    expect(result.current.data[0]?.id).toBe('bond-1')
  })

  it('does not expose cached data after the wallet identity changes', async () => {
    apiFetchMock
      .mockResolvedValueOnce(bondList('first-wallet-bond'))
      .mockResolvedValueOnce(bondList('second-wallet-bond'))

    const { result, rerender } = renderHook(() => useBonds())
    await waitFor(() => expect(result.current.data[0]?.id).toBe('first-wallet-bond'))

    act(() => {
      mockAddress = 'GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB'
      rerender()
    })

    expect(result.current.data).toEqual([])
    await waitFor(() => expect(result.current.data[0]?.id).toBe('second-wallet-bond'))
    expect(apiFetchMock).toHaveBeenCalledTimes(2)
  })

  it('appends further pages with loadMore and echoes the cursor', async () => {
    apiFetchMock
      .mockResolvedValueOnce(bondList('bond-1', 'cursor/2'))
      .mockResolvedValueOnce(bondList('bond-2'))

    const { result } = renderHook(() => useBonds())
    await waitFor(() => expect(result.current.hasMore).toBe(true))
    expect(apiFetchMock).toHaveBeenCalledTimes(1)

    await act(() => result.current.loadMore())

    expect(apiFetchMock).toHaveBeenLastCalledWith(
      '/bonds?limit=100&cursor=cursor%2F2',
      expect.anything()
    )
    expect(result.current.data.map((bond) => bond.id)).toEqual(['bond-1', 'bond-2'])
    expect(result.current.hasMore).toBe(false)

    await act(() => result.current.loadMore())
    expect(apiFetchMock).toHaveBeenCalledTimes(2)
  })

  it('ignores loadMore while a page is already loading', async () => {
    let resolvePage: (page: BondList) => void = () => {}
    apiFetchMock
      .mockResolvedValueOnce(bondList('bond-1', 'c2'))
      .mockReturnValueOnce(new Promise((resolve) => (resolvePage = resolve)))

    const { result } = renderHook(() => useBonds())
    await waitFor(() => expect(result.current.hasMore).toBe(true))

    act(() => {
      void result.current.loadMore()
      void result.current.loadMore()
    })
    expect(result.current.isLoadingMore).toBe(true)
    expect(result.current.isLoading).toBe(false)

    await act(async () => resolvePage(bondList('bond-2')))
    expect(result.current.isLoadingMore).toBe(false)
    expect(apiFetchMock).toHaveBeenCalledTimes(2)
  })

  it('stops a cursor loop at the max-pages guard without duplicating rows', async () => {
    apiFetchMock.mockResolvedValue(bondList('bond-1', 'same-cursor'))

    const { result } = renderHook(() => useBonds())
    await waitFor(() => expect(result.current.hasMore).toBe(true))

    for (let page = 1; page < MAX_PAGES + 5; page += 1) {
      await act(() => result.current.loadMore())
    }

    expect(apiFetchMock).toHaveBeenCalledTimes(MAX_PAGES)
    expect(result.current.hasMore).toBe(false)
    expect(result.current.data).toHaveLength(1)
  })

  it('loads every page on its own with fetchAll', async () => {
    apiFetchMock
      .mockResolvedValueOnce(bondList('bond-1', 'c2'))
      .mockResolvedValueOnce(bondList('bond-2', 'c3'))
      .mockResolvedValueOnce(bondList('bond-3'))

    const { result } = renderHook(() => useBonds({ fetchAll: true }))

    await waitFor(() => expect(result.current.data).toHaveLength(3))
    await waitFor(() => expect(result.current.isLoadingMore).toBe(false))
    expect(apiFetchMock).toHaveBeenCalledTimes(3)
  })

  it('bounds fetchAll when the server never ends the stream', async () => {
    apiFetchMock.mockResolvedValue(bondList('bond-1', 'same-cursor'))

    const { result } = renderHook(() => useBonds({ fetchAll: true }))

    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(MAX_AUTO_PAGES))
    await waitFor(() => expect(result.current.isLoadingMore).toBe(false))
    expect(apiFetchMock).toHaveBeenCalledTimes(MAX_AUTO_PAGES)
  })

  it('drops only the malformed rows and counts them across pages', async () => {
    const [valid] = bondList('valid').items
    apiFetchMock
      .mockResolvedValueOnce({
        items: [
          { ...valid, id: 'not-a-number', amount: 'abc' },
          valid,
          { ...valid, id: 'negative', amount: '-1' },
          { ...valid, id: 'blank', amount: ' ' },
          { ...valid, id: 'missing', amount: undefined },
          null,
        ],
        nextCursor: 'c2',
      })
      .mockResolvedValueOnce({
        items: [
          { ...valid, id: 'valid-2' },
          { ...valid, id: 'infinite', amount: 'Infinity' },
        ],
      })

    const { result } = renderHook(() => useBonds())
    await waitFor(() => expect(result.current.droppedCount).toBe(5))
    expect(result.current.data.map((bond) => bond.id)).toEqual(['valid'])
    expect(result.current.error).toBeNull()

    await act(() => result.current.loadMore())
    expect(result.current.data.map((bond) => bond.id)).toEqual(['valid', 'valid-2'])
    expect(result.current.droppedCount).toBe(6)
  })

  it('keeps loaded bonds when a later page fails and can retry it', async () => {
    apiFetchMock
      .mockResolvedValueOnce(bondList('bond-1', 'c2'))
      .mockRejectedValueOnce(new ApiError(503, 'Service unavailable'))
      .mockResolvedValueOnce(bondList('bond-2'))

    const { result } = renderHook(() => useBonds())
    await waitFor(() => expect(result.current.hasMore).toBe(true))

    await act(() => result.current.loadMore())
    expect(result.current.loadMoreError?.status).toBe(503)
    expect(result.current.error).toBeNull()
    expect(result.current.data).toHaveLength(1)

    await act(() => result.current.loadMore())
    expect(result.current.loadMoreError).toBeNull()
    expect(result.current.data).toHaveLength(2)
  })

  it('reports a first-page failure and recovers through refetch', async () => {
    apiFetchMock
      .mockRejectedValueOnce(new ApiError(503, 'Service unavailable'))
      .mockResolvedValueOnce(bondList('bond-1'))

    const { result } = renderHook(() => useBonds())
    await waitFor(() => expect(result.current.error?.status).toBe(503))

    await act(() => result.current.refetch())
    expect(result.current.error).toBeNull()
    expect(result.current.data).toHaveLength(1)
  })

  it('does not fetch while disabled', () => {
    const { result } = renderHook(() => useBonds({ enabled: false }))

    expect(result.current.isLoading).toBe(false)
    expect(result.current.data).toEqual([])
    expect(apiFetchMock).not.toHaveBeenCalled()
  })
})
