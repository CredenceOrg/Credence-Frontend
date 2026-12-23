import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useApiQuery, clearApiQueryCache } from './useApiQuery'

const apiFetchMock = vi.fn<typeof import('../api/client').apiFetch>()

vi.mock('../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client')>()
  return {
    ...actual,
    apiFetch: (...args: Parameters<typeof actual.apiFetch>) => apiFetchMock(...args),
  }
})

function setOnline(online: boolean) {
  Object.defineProperty(window.navigator, 'onLine', {
    configurable: true,
    value: online,
  })
}

function makeVisible() {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: 'visible',
  })
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
  apiFetchMock.mockReset()
  clearApiQueryCache()
  setOnline(true)
  vi.useRealTimers()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('useApiQuery reconnect and focus refetching', () => {
  it('fetches after an offline mount when the browser comes online', async () => {
    setOnline(false)
    apiFetchMock.mockResolvedValueOnce({ value: 'online' })

    const { result } = renderHook(() => useApiQuery<{ value: string }>('/offline-query'))

    expect(apiFetchMock).not.toHaveBeenCalled()
    expect(result.current.isLoading).toBe(false)

    setOnline(true)
    act(() => window.dispatchEvent(new Event('online')))

    await waitFor(() => expect(result.current.data).toEqual({ value: 'online' }))
    expect(apiFetchMock).toHaveBeenCalledTimes(1)
  })

  it('does not fetch on focus while cached data is fresh', async () => {
    apiFetchMock.mockResolvedValueOnce({ value: 'fresh' })
    const { result } = renderHook(() =>
      useApiQuery<{ value: string }>('/fresh-query', { staleTimeMs: 60_000 })
    )

    await waitFor(() => expect(result.current.data).toEqual({ value: 'fresh' }))
    act(() => makeVisible())

    expect(apiFetchMock).toHaveBeenCalledTimes(1)
  })

  it('fetches stale data once for visibility events within the throttle window', async () => {
    apiFetchMock
      .mockResolvedValueOnce({ value: 'initial' })
      .mockResolvedValueOnce({ value: 'updated' })
    const { result } = renderHook(() =>
      useApiQuery<{ value: string }>('/stale-query', { staleTimeMs: 0 })
    )

    await waitFor(() => expect(result.current.data).toEqual({ value: 'initial' }))
    act(() => {
      makeVisible()
      makeVisible()
    })

    await waitFor(() => expect(result.current.data).toEqual({ value: 'updated' }))
    expect(apiFetchMock).toHaveBeenCalledTimes(2)
  })

  it('does not refetch on reconnect or visibility events when both options are false', async () => {
    const windowAddListener = vi.spyOn(window, 'addEventListener')
    const documentAddListener = vi.spyOn(document, 'addEventListener')
    apiFetchMock.mockResolvedValueOnce({ value: 'initial' })

    const { result } = renderHook(() =>
      useApiQuery('/disabled-events', {
        refetchOnReconnect: false,
        refetchOnWindowFocus: false,
      })
    )
    await waitFor(() => expect(result.current.isLoading).toBe(false))

    expect(windowAddListener).not.toHaveBeenCalledWith('online', expect.any(Function))
    expect(documentAddListener).not.toHaveBeenCalledWith('visibilitychange', expect.any(Function))

    act(() => {
      window.dispatchEvent(new Event('online'))
      makeVisible()
    })
    expect(apiFetchMock).toHaveBeenCalledTimes(1)
  })

  it('removes reconnect and visibility listeners on unmount', () => {
    const windowRemoveListener = vi.spyOn(window, 'removeEventListener')
    const documentRemoveListener = vi.spyOn(document, 'removeEventListener')
    const { unmount } = renderHook(() => useApiQuery('/listener-cleanup'))

    unmount()

    expect(windowRemoveListener).toHaveBeenCalledWith('online', expect.any(Function))
    expect(documentRemoveListener).toHaveBeenCalledWith('visibilitychange', expect.any(Function))
  })
})
