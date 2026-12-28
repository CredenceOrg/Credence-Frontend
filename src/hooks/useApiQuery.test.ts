import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import {
  useApiQuery,
  invalidateApiQuery,
  clearApiQueryCache,
  getApiQueryCacheSize,
  hasApiQueryCacheEntry,
  setApiQueryCacheMaxEntries,
} from './useApiQuery'
import { QUERY_CACHE_TTLS } from '../config/queryCache'

const apiFetchMock = vi.fn<typeof import('../api/client').apiFetch>()

vi.mock('../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client')>()
  return {
    ...actual,
    apiFetch: (...args: Parameters<typeof actual.apiFetch>) => apiFetchMock(...args),
  }
})

interface MockData {
  score: number
  tier: string
}

const mockData: MockData = { score: 720, tier: 'gold' }

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

beforeEach(() => {
  apiFetchMock.mockReset()
  clearApiQueryCache()
  vi.unstubAllGlobals()
})

afterEach(() => {
  vi.restoreAllMocks()
  setApiQueryCacheMaxEntries(QUERY_CACHE_TTLS.MAX_ENTRIES)
})

describe('useApiQuery', () => {
  it('fetches on mount and transitions loading → success', async () => {
    apiFetchMock.mockResolvedValueOnce(mockData)

    const { result } = renderHook(() => useApiQuery<MockData>('/trust-score/GABC'))

    expect(result.current.isLoading).toBe(true)
    expect(result.current.data).toBeUndefined()
    expect(result.current.error).toBeNull()

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.data).toEqual(mockData)
    expect(result.current.error).toBeNull()
    expect(result.current.isStale).toBe(false)
  })

  it('scrubs PII before exposing and caching a query response', async () => {
    apiFetchMock.mockResolvedValueOnce({
      score: 720,
      tier: 'gold',
      email: 'holder@example.com',
      profile: { fullName: 'Wallet Holder', score: 720 },
    })

    const { result, unmount } = renderHook(() =>
      useApiQuery<MockData & { email: string; profile: { fullName: string; score: number } }>(
        '/trust-score/GABC'
      )
    )

    await waitFor(() => expect(result.current.isLoading).toBe(false))

    expect(result.current.data).toMatchObject({
      score: 720,
      email: '[REDACTED]',
      profile: { fullName: '[REDACTED]', score: 720 },
    })

    unmount()
    const { result: cachedResult } = renderHook(() =>
      useApiQuery<MockData & { email: string; profile: { fullName: string; score: number } }>(
        '/trust-score/GABC'
      )
    )
    expect(cachedResult.current.data?.email).toBe('[REDACTED]')
    expect(apiFetchMock).toHaveBeenCalledTimes(1)
  })

  it('skips fetch when enabled=false', async () => {
    const { result } = renderHook(() =>
      useApiQuery<MockData>('/trust-score/GABC', { enabled: false })
    )

    expect(result.current.isLoading).toBe(false)
    expect(result.current.data).toBeUndefined()
    expect(apiFetchMock).not.toHaveBeenCalled()
  })

  it('transitions loading → error when the API rejects', async () => {
    apiFetchMock.mockRejectedValueOnce(new ApiError(503, 'Service unavailable'))

    const { result } = renderHook(() => useApiQuery<MockData>('/trust-score/GABC'))

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.data).toBeUndefined()
    expect(result.current.error).toMatchObject({
      status: 503,
      message: 'Service unavailable',
    })
  })

  it('serves from cache within stale time', async () => {
    apiFetchMock.mockResolvedValue(mockData)

    const { result, unmount } = renderHook(() => useApiQuery<MockData>('/trust-score/GABC'))

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(apiFetchMock).toHaveBeenCalledTimes(1)
    unmount()

    const { result: result2 } = renderHook(() => useApiQuery<MockData>('/trust-score/GABC'))

    expect(result2.current.data).toEqual(mockData)
    expect(apiFetchMock).toHaveBeenCalledTimes(1)
  })

  it('re-fetches when stale time has expired', async () => {
    apiFetchMock.mockResolvedValue(mockData)

    const { result, unmount } = renderHook(() =>
      useApiQuery<MockData>('/trust-score/GABC', { staleTimeMs: 1 })
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    unmount()

    await act(async () => {
      await new Promise((r) => setTimeout(r, 10))
    })

    const { result: result2 } = renderHook(() =>
      useApiQuery<MockData>('/trust-score/GABC', { staleTimeMs: 1 })
    )

    await waitFor(() => {
      expect(result2.current.isLoading).toBe(false)
    })

    expect(apiFetchMock).toHaveBeenCalledTimes(2)
  })

  it('uses per-query ttl and gcTimeMs overrides', async () => {
    vi.useFakeTimers()
    apiFetchMock.mockResolvedValue(mockData)

    const { result, unmount } = renderHook(() =>
      useApiQuery<MockData>('/trust-score/TTL', {
        staleTimeMs: 10,
        ttlMs: 20,
        gcTimeMs: 100,
      })
    )

    await act(async () => {
      await Promise.resolve()
    })
    expect(result.current.data).toEqual(mockData)
    unmount()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(15)
    })

    const stale = renderHook(() =>
      useApiQuery<MockData>('/trust-score/TTL', {
        staleTimeMs: 10,
        ttlMs: 20,
        gcTimeMs: 100,
      })
    )
    expect(stale.result.current.data).toEqual(mockData)
    expect(stale.result.current.isStale).toBe(true)
    expect(apiFetchMock).toHaveBeenCalledTimes(2)
    stale.unmount()

    vi.useRealTimers()
  })

  it('does not serve stale data after ttl expires', async () => {
    vi.useFakeTimers()
    apiFetchMock.mockResolvedValue(mockData)

    const first = renderHook(() =>
      useApiQuery<MockData>('/trust-score/EXPIRED', {
        staleTimeMs: 5,
        ttlMs: 20,
        gcTimeMs: 100,
      })
    )
    await act(async () => {
      await Promise.resolve()
    })
    first.unmount()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20)
    })

    const expired = renderHook(() =>
      useApiQuery<MockData>('/trust-score/EXPIRED', {
        staleTimeMs: 5,
        ttlMs: 20,
        gcTimeMs: 100,
      })
    )
    expect(expired.result.current.data).toBeUndefined()
    expect(apiFetchMock).toHaveBeenCalledTimes(2)
    expired.unmount()

    vi.useRealTimers()
  })

  it('refetch() always bypasses cache', async () => {
    const freshData = { score: 900, tier: 'platinum' }
    apiFetchMock.mockResolvedValueOnce(mockData).mockResolvedValueOnce(freshData)

    const { result } = renderHook(() => useApiQuery<MockData>('/trust-score/GABC'))

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.data).toEqual(mockData)
    expect(apiFetchMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      await result.current.refetch()
    })

    expect(result.current.data).toEqual(freshData)
    expect(apiFetchMock).toHaveBeenCalledTimes(2)
  })

  it('aborts in-flight request on unmount', async () => {
    const pending = deferred<MockData>()
    apiFetchMock.mockReturnValueOnce(pending.promise)

    const { result, unmount } = renderHook(() => useApiQuery<MockData>('/trust-score/GABC'))

    expect(result.current.isLoading).toBe(true)

    const signal = apiFetchMock.mock.calls[0]?.[1]?.signal as AbortSignal
    expect(signal.aborted).toBe(false)

    unmount()

    expect(signal.aborted).toBe(true)
  })

  it('aborts superseded request when refetch is called', async () => {
    const first = deferred<MockData>()
    const second = deferred<MockData>()
    apiFetchMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)

    const { result } = renderHook(() => useApiQuery<MockData>('/trust-score/GABC'))

    await waitFor(() => {
      expect(apiFetchMock).toHaveBeenCalledTimes(1)
    })

    const firstSignal = apiFetchMock.mock.calls[0]?.[1]?.signal as AbortSignal
    expect(firstSignal.aborted).toBe(false)

    // Fire refetch without awaiting — avoids deadlock with deferred
    act(() => {
      void result.current.refetch()
    })

    expect(firstSignal.aborted).toBe(true)

    await act(async () => {
      second.resolve({ score: 810, tier: 'platinum' })
      await second.promise
    })

    await waitFor(() => {
      expect(result.current.data?.score).toBe(810)
    })
  })

  it('wraps unexpected errors in ApiError', async () => {
    apiFetchMock.mockRejectedValueOnce('unexpected string error')

    const { result } = renderHook(() => useApiQuery<MockData>('/trust-score/GABC'))

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.error).toBeInstanceOf(ApiError)
    expect(result.current.error?.status).toBe(0)
  })

  it('isStale is true when cached data is older than staleTimeMs', async () => {
    apiFetchMock.mockResolvedValue(mockData)

    const { result, unmount } = renderHook(() =>
      useApiQuery<MockData>('/trust-score/GABC', { staleTimeMs: 1 })
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.isStale).toBe(false)
    unmount()

    await act(async () => {
      await new Promise((r) => setTimeout(r, 10))
    })

    const { result: result2 } = renderHook(() =>
      useApiQuery<MockData>('/trust-score/GABC', { staleTimeMs: 1 })
    )

    expect(result2.current.data).toEqual(mockData)
    expect(result2.current.isStale).toBe(true)
  })

  it('invalidateApiQuery clears a specific cached entry', async () => {
    apiFetchMock.mockResolvedValue(mockData)

    const { result, unmount } = renderHook(() => useApiQuery<MockData>('/trust-score/GABC'))

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    unmount()
    invalidateApiQuery('/trust-score/GABC')

    const { result: result2 } = renderHook(() => useApiQuery<MockData>('/trust-score/GABC'))

    await waitFor(() => {
      expect(result2.current.isLoading).toBe(false)
    })

    expect(apiFetchMock).toHaveBeenCalledTimes(2)
  })

  it('clearApiQueryCache removes all entries', async () => {
    apiFetchMock.mockResolvedValue(mockData)

    const { result, unmount } = renderHook(() => useApiQuery<MockData>('/trust-score/GABC'))

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    unmount()
    clearApiQueryCache()

    const { result: result2 } = renderHook(() => useApiQuery<MockData>('/trust-score/GABC'))

    await waitFor(() => {
      expect(result2.current.isLoading).toBe(false)
    })

    expect(apiFetchMock).toHaveBeenCalledTimes(2)
  })

  it('does not fetch when offline', async () => {
    vi.stubGlobal('navigator', { onLine: false })

    const { result } = renderHook(() => useApiQuery<MockData>('/trust-score/GABC'))

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.data).toBeUndefined()
    expect(apiFetchMock).not.toHaveBeenCalled()
  })

  it('passes AbortSignal to apiFetch', async () => {
    apiFetchMock.mockResolvedValueOnce(mockData)

    const { result } = renderHook(() => useApiQuery<MockData>('/trust-score/GABC'))

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(apiFetchMock).toHaveBeenCalledWith(
      '/trust-score/GABC',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    )
  })

  it('isolates cache and aborts in-flight requests when identityKey changes (network switch)', async () => {
    const publicDeferred = deferred<MockData>()
    const testData: MockData = { score: 410, tier: 'bronze' }
    let capturedSignal: AbortSignal | null | undefined
    let capturedSignal: AbortSignal | undefined

    apiFetchMock.mockImplementationOnce((_path, init) => {
      capturedSignal = init?.signal
      return publicDeferred.promise
    })

    const { result, rerender } = renderHook(
      ({ id }) => useApiQuery<MockData>('/trust-score/GABC', { identityKey: id }),
      { initialProps: { id: 'public:GADDR1' } }
    )
    expect(result.current.isLoading).toBe(true)
    expect(capturedSignal?.aborted).toBe(false)

    // Switch network while the public request is still in-flight
    apiFetchMock.mockResolvedValueOnce(testData)
    rerender({ id: 'test:GADDR1' })

    expect(capturedSignal?.aborted).toBe(true)
    expect(result.current.data).toBeUndefined()

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.data).toEqual(testData)

    // Resolving the aborted public request must not overwrite the new data
    await act(async () => {
      publicDeferred.resolve({ score: 999, tier: 'platinum' })
      await Promise.resolve()
    })
    expect(result.current.data).toEqual(testData)
  })

  it('isolates cache and aborts in-flight requests when identityKey changes (wallet address switch)', async () => {
    const addr1Deferred = deferred<MockData>()
    const addr2Data: MockData = { score: 500, tier: 'silver' }
    let capturedSignal: AbortSignal | undefined

    apiFetchMock.mockImplementationOnce((_path, init) => {
      capturedSignal = init?.signal
      return addr1Deferred.promise
    })

    const { result, rerender } = renderHook(
      ({ id }) => useApiQuery<MockData>('/trust-score/GABC', { identityKey: id }),
      { initialProps: { id: 'public:GADDR1' } }
    )
    expect(result.current.isLoading).toBe(true)
    expect(capturedSignal?.aborted).toBe(false)

    // Switch wallet address while the first wallet's request is still in-flight
    apiFetchMock.mockResolvedValueOnce(addr2Data)
    rerender({ id: 'public:GADDR2' })

    expect(capturedSignal?.aborted).toBe(true)
    expect(result.current.data).toBeUndefined()

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.data).toEqual(addr2Data)

    // A late resolve of the previous wallet's request must not leak into this identity
    await act(async () => {
      addr1Deferred.resolve({ score: 800, tier: 'gold' })
      await Promise.resolve()
    })
    expect(result.current.data).toEqual(addr2Data)
  })

  it('scopes cached results to their identityKey across switches', async () => {
    const addr1Data: MockData = { score: 800, tier: 'gold' }
    const addr2Data: MockData = { score: 500, tier: 'silver' }
    apiFetchMock.mockResolvedValueOnce(addr1Data).mockResolvedValueOnce(addr2Data)

    const { result, rerender } = renderHook(
      ({ id }) => useApiQuery<MockData>('/trust-score/GABC', { identityKey: id }),
      { initialProps: { id: 'public:GADDR1' } }
    )
    await waitFor(() => expect(result.current.data).toEqual(addr1Data))

    rerender({ id: 'public:GADDR2' })
    // addr1Data is cached under a different identity key and must not be shown
    expect(result.current.data).toBeUndefined()
    await waitFor(() => expect(result.current.data).toEqual(addr2Data))

    rerender({ id: 'public:GADDR1' })
    await waitFor(() => expect(result.current.data).toEqual(addr1Data))
    expect(apiFetchMock).toHaveBeenCalledTimes(2)
  })
})

describe('useApiQuery — bounded LRU cache', () => {
  async function load(path: string) {
    apiFetchMock.mockResolvedValueOnce({ path })
    const hook = renderHook(() => useApiQuery<{ path: string }>(path))
    await waitFor(() => expect(hook.result.current.data).toEqual({ path }))
    hook.unmount()
  }

  it('evicts the least recently used entry once the bound is exceeded', async () => {
    setApiQueryCacheMaxEntries(2)

    await load('/a')
    await load('/b')
    await load('/c')

    expect(getApiQueryCacheSize()).toBe(2)
    expect(hasApiQueryCacheEntry('/a')).toBe(false)
    expect(hasApiQueryCacheEntry('/b')).toBe(true)
    expect(hasApiQueryCacheEntry('/c')).toBe(true)
  })

  it('a fresh cache hit marks the entry as recently used', async () => {
    setApiQueryCacheMaxEntries(2)

    await load('/a')
    await load('/b')

    // Reading /a from cache (no request) makes /b the eviction candidate.
    const hit = renderHook(() => useApiQuery<{ path: string }>('/a'))
    expect(hit.result.current.data).toEqual({ path: '/a' })
    hit.unmount()
    expect(apiFetchMock).toHaveBeenCalledTimes(2)

    await load('/c')

    expect(hasApiQueryCacheEntry('/a')).toBe(true)
    expect(hasApiQueryCacheEntry('/b')).toBe(false)
    expect(hasApiQueryCacheEntry('/c')).toBe(true)
  })

  it('shrinking the bound evicts immediately', async () => {
    await load('/a')
    await load('/b')
    await load('/c')
    expect(getApiQueryCacheSize()).toBe(3)

    setApiQueryCacheMaxEntries(1)

    expect(getApiQueryCacheSize()).toBe(1)
    expect(hasApiQueryCacheEntry('/c')).toBe(true)
  })

  it('defaults to a finite bound', () => {
    expect(Number.isFinite(QUERY_CACHE_TTLS.MAX_ENTRIES)).toBe(true)
    expect(QUERY_CACHE_TTLS.MAX_ENTRIES).toBeGreaterThan(0)
  })
})

describe('useApiQuery — validate / transform / mapError', () => {
  it('passes validate through to apiFetch', async () => {
    apiFetchMock.mockResolvedValueOnce(mockData)
    const validate = (value: unknown): value is MockData =>
      typeof value === 'object' && value !== null && 'score' in value

    const { result } = renderHook(() => useApiQuery<MockData>('/v', { validate }))
    await waitFor(() => expect(result.current.data).toEqual(mockData))

    expect(apiFetchMock).toHaveBeenCalledWith('/v', expect.objectContaining({ validate }))
  })

  it('caches the transformed value', async () => {
    apiFetchMock.mockResolvedValueOnce({ score: '720', tier: 'gold' })
    const transform = (raw: unknown) => {
      const r = raw as { score: string; tier: string }
      return { score: Number(r.score), tier: r.tier.toUpperCase() }
    }

    const first = renderHook(() => useApiQuery('/t', { transform }))
    await waitFor(() => expect(first.result.current.data).toEqual({ score: 720, tier: 'GOLD' }))
    first.unmount()

    const second = renderHook(() => useApiQuery('/t', { transform }))
    expect(second.result.current.data).toEqual({ score: 720, tier: 'GOLD' })
    expect(apiFetchMock).toHaveBeenCalledTimes(1)
  })

  it('a throwing transform surfaces an error and caches nothing', async () => {
    apiFetchMock.mockResolvedValueOnce({ junk: true })
    const transform = () => {
      throw new ApiError(0, 'Malformed response')
    }

    const { result } = renderHook(() => useApiQuery('/bad', { transform }))
    await waitFor(() => expect(result.current.error?.message).toBe('Malformed response'))

    expect(result.current.data).toBeUndefined()
    expect(hasApiQueryCacheEntry('/bad')).toBe(false)
  })

  it('maps non-ApiError failures through mapError', async () => {
    apiFetchMock.mockRejectedValueOnce(new TypeError('boom'))
    const mapError = () => new ApiError(0, 'Friendly message')

    const { result } = renderHook(() => useApiQuery('/m', { mapError }))
    await waitFor(() => expect(result.current.error?.message).toBe('Friendly message'))
  })

  it('keeps ApiError failures as they are', async () => {
    apiFetchMock.mockRejectedValueOnce(new ApiError(404, 'Not found'))
    const mapError = vi.fn(() => new ApiError(0, 'should not be used'))

    const { result } = renderHook(() => useApiQuery('/nf', { mapError }))
    await waitFor(() => expect(result.current.error?.status).toBe(404))
    expect(mapError).not.toHaveBeenCalled()
  })

  it('never surfaces an abort as an error', async () => {
    const abortError = new Error('The operation was aborted')
    abortError.name = 'AbortError'
    apiFetchMock.mockRejectedValueOnce(abortError)

    const { result } = renderHook(() => useApiQuery('/ab'))
    await waitFor(() => expect(result.current.isLoading).toBe(false))

    expect(result.current.error).toBeNull()
    expect(hasApiQueryCacheEntry('/ab')).toBe(false)
  })
})
