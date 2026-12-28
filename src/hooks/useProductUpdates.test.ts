import { renderHook, act, waitFor } from '@testing-library/react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  useProductUpdates,
  normalizeProductUpdates,
  PRODUCT_UPDATES_STORAGE_KEY,
} from './useProductUpdates'
import { PRODUCT_UPDATES } from '../data/productUpdates'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function jsonResponse(data: unknown) {
  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    json: () => Promise.resolve(data),
  }
}

const mockFeedItems = [
  {
    id: 'update-1',
    date: '2026-07-24',
    title: 'First Update',
    description: 'Description 1',
    tag: 'feature' as const,
  },
  {
    id: 'update-2',
    date: '2026-07-20',
    title: 'Second Update',
    description: 'Description 2',
    tag: 'fix' as const,
  },
]

describe('useProductUpdates', () => {
  beforeEach(() => {
    window.localStorage.clear()
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve(mockFeedItems),
        })
      )
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    window.localStorage.clear()
  })

  it('returns initial fallback updates and updates fetched from JSON feed', async () => {
    const { result } = renderHook(() => useProductUpdates())
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })
    expect(result.current.updates).toEqual(mockFeedItems)
    expect(result.current.error).toBeNull()
  })

  it('falls back to default PRODUCT_UPDATES when fetch fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => Promise.reject(new Error('Network error')))
    )

    const { result } = renderHook(() => useProductUpdates())
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })
    expect(result.current.updates).toBe(PRODUCT_UPDATES)
    expect(result.current.error).toBe('Network error')
  })

  it('returns unreadCount equal to total updates when no update has been seen', async () => {
    const { result } = renderHook(() => useProductUpdates())
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })
    expect(result.current.unreadCount).toBe(mockFeedItems.length)
  })

  it('returns unreadCount of 0 after markAllRead is called', async () => {
    const { result } = renderHook(() => useProductUpdates())
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })
    expect(result.current.unreadCount).toBe(mockFeedItems.length)

    act(() => {
      result.current.markAllRead()
    })

    expect(result.current.unreadCount).toBe(0)
  })

  it('persists the latest update id to localStorage after markAllRead', async () => {
    const { result } = renderHook(() => useProductUpdates())
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    act(() => {
      result.current.markAllRead()
    })

    const stored = JSON.parse(window.localStorage.getItem(PRODUCT_UPDATES_STORAGE_KEY) ?? 'null')
    expect(stored).toBe('update-1')
  })

  it('reads unread count from localStorage on mount', async () => {
    window.localStorage.setItem(PRODUCT_UPDATES_STORAGE_KEY, JSON.stringify('update-2'))

    const { result } = renderHook(() => useProductUpdates())
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })
    expect(result.current.unreadCount).toBe(1)
  })

  it('treats a stale or unrecognised stored id as all-unread', async () => {
    window.localStorage.setItem(
      PRODUCT_UPDATES_STORAGE_KEY,
      JSON.stringify('update-no-longer-exists')
    )

    const { result } = renderHook(() => useProductUpdates())
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })
    expect(result.current.unreadCount).toBe(mockFeedItems.length)
  })

  it('returns unreadCount 0 when the stored id matches the newest update', async () => {
    window.localStorage.setItem(PRODUCT_UPDATES_STORAGE_KEY, JSON.stringify('update-1'))

    const { result } = renderHook(() => useProductUpdates())
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })
    expect(result.current.unreadCount).toBe(0)
  })

  it('exports PRODUCT_UPDATES_STORAGE_KEY as the expected string', () => {
    expect(PRODUCT_UPDATES_STORAGE_KEY).toBe('credence:last-seen-update-id')
  })

  it('keeps only valid entries when the feed has mixed valid and invalid items', () => {
    const feed = [
      {
        id: 'valid-new',
        date: '2026-08-01',
        title: 'Valid New',
        description: 'Newest valid entry',
        tag: 'feature',
      },
      { id: 123, date: '2026-07-01', title: 'Number id', description: 'Bad id', tag: 'fix' },
      { id: 'missing-title', date: '2026-07-02', description: 'No title', tag: 'fix' },
      {
        id: 'bad-date',
        date: 'not-a-date',
        title: 'Bad date',
        description: 'Invalid date',
        tag: 'fix',
      },
      {
        id: 'bad-tag',
        date: '2026-07-03',
        title: 'Bad tag',
        description: 'Unknown tag',
        tag: 'chore',
      },
      {
        id: 'empty-description',
        date: '2026-07-04',
        title: 'Empty description',
        description: '   ',
        tag: 'improvement',
      },
      {
        id: 'valid-old',
        date: '2026-06-01',
        title: 'Valid Old',
        description: 'Older valid entry',
        tag: 'improvement',
      },
      {
        id: 'valid-new',
        date: '2026-01-01',
        title: 'Duplicate',
        description: 'Duplicate id should be dropped',
        tag: 'fix',
      },
    ]

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => Promise.resolve(jsonResponse({ updates: feed })))
    )

    const { result } = renderHook(() => useProductUpdates())
    return waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    }).then(() => {
      expect(result.current.updates).toEqual([
        {
          id: 'valid-new',
          date: '2026-08-01',
          title: 'Valid New',
          description: 'Newest valid entry',
          tag: 'feature',
        },
        {
          id: 'valid-old',
          date: '2026-06-01',
          title: 'Valid Old',
          description: 'Older valid entry',
          tag: 'improvement',
        },
      ])
    })
  })

  it('sorts an unsorted feed newest-first and computes unreadCount on the sorted list', async () => {
    window.localStorage.setItem(PRODUCT_UPDATES_STORAGE_KEY, JSON.stringify('update-mid'))
    const unsortedFeed = [
      {
        id: 'update-old',
        date: '2026-01-01',
        title: 'Old Update',
        description: 'Old',
        tag: 'fix',
      },
      {
        id: 'update-new',
        date: '2026-09-01',
        title: 'New Update',
        description: 'New',
        tag: 'feature',
      },
      {
        id: 'update-mid',
        date: '2026-05-01',
        title: 'Mid Update',
        description: 'Mid',
        tag: 'improvement',
      },
    ]
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => Promise.resolve(jsonResponse(unsortedFeed)))
    )

    const { result } = renderHook(() => useProductUpdates())
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.updates.map((u) => u.id)).toEqual([
      'update-new',
      'update-mid',
      'update-old',
    ])
    expect(result.current.unreadCount).toBe(1)
  })

  it('falls back to PRODUCT_UPDATES when every feed entry is invalid', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockImplementation(() =>
          Promise.resolve(
            jsonResponse([
              { id: 1, date: '2026-07-01', title: 'Bad', description: 'Bad', tag: 'feature' },
              { id: 'no-description', date: '2026-07-01', title: 'Bad', tag: 'feature' },
              'not-an-object',
            ])
          )
        )
    )

    const { result } = renderHook(() => useProductUpdates())
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.updates).toBe(PRODUCT_UPDATES)
    expect(result.current.error).toBeNull()
  })

  it('falls back when the response is not valid JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() =>
        Promise.resolve({
          ok: true,
          status: 200,
          statusText: 'OK',
          json: () => Promise.reject(new SyntaxError('Unexpected token <')),
        })
      )
    )

    const { result } = renderHook(() => useProductUpdates())
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.updates).toBe(PRODUCT_UPDATES)
    expect(result.current.error).not.toBeNull()
  })

  it('aborts the request on unmount and does not update state afterwards', async () => {
    const responseDeferred = deferred<ReturnType<typeof jsonResponse>>()
    let capturedSignal: AbortSignal | undefined
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
        capturedSignal = init?.signal ?? undefined
        return responseDeferred.promise
      })
    )
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const { unmount } = renderHook(() => useProductUpdates())
    expect(capturedSignal).toBeDefined()
    expect(capturedSignal?.aborted).toBe(false)

    unmount()
    expect(capturedSignal?.aborted).toBe(true)

    const lateFeed = [
      {
        id: 'late-update',
        date: '2026-10-01',
        title: 'Late',
        description: 'Should be ignored',
        tag: 'feature',
      },
    ]
    responseDeferred.resolve(jsonResponse(lateFeed))
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()

    expect(consoleErrorSpy).not.toHaveBeenCalled()
  })

  it('makes the later response win when refetch races the initial fetch', async () => {
    const firstResponse = deferred<ReturnType<typeof jsonResponse>>()
    const secondResponse = deferred<ReturnType<typeof jsonResponse>>()
    const signals: AbortSignal[] = []
    const fetchMock = vi
      .fn()
      .mockImplementationOnce((_url: string, init?: RequestInit) => {
        if (init?.signal) signals.push(init.signal)
        return firstResponse.promise
      })
      .mockImplementationOnce((_url: string, init?: RequestInit) => {
        if (init?.signal) signals.push(init.signal)
        return secondResponse.promise
      })
    vi.stubGlobal('fetch', fetchMock)

    const { result } = renderHook(() => useProductUpdates())
    expect(fetchMock).toHaveBeenCalledTimes(1)

    let refetchPromise: Promise<void> = Promise.resolve()
    act(() => {
      refetchPromise = result.current.refetch()
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(signals[0]?.aborted).toBe(true)

    firstResponse.resolve(
      jsonResponse([
        {
          id: 'stale-update',
          date: '2026-08-01',
          title: 'Stale',
          description: 'Older response',
          tag: 'fix',
        },
      ])
    )
    await Promise.resolve()
    await Promise.resolve()

    secondResponse.resolve(
      jsonResponse([
        {
          id: 'fresh-update',
          date: '2026-09-01',
          title: 'Fresh',
          description: 'Newer response',
          tag: 'feature',
        },
      ])
    )

    await act(async () => {
      await refetchPromise
    })
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.updates.map((u) => u.id)).toEqual(['fresh-update'])
    expect(result.current.error).toBeNull()
  })
})

describe('normalizeProductUpdates', () => {
  it('validates, de-duplicates (first wins) and sorts newest-first', () => {
    const result = normalizeProductUpdates([
      { id: 'a', date: '2026-01-01', title: 'A', description: 'A desc', tag: 'feature' },
      { id: 42, date: '2026-05-01', title: 'Bad id', description: 'desc', tag: 'fix' },
      { id: 'b', date: 'not-a-date', title: 'B', description: 'desc', tag: 'fix' },
      { id: 'c', date: '2026-05-01', title: '', description: 'desc', tag: 'fix' },
      { id: 'd', date: '2026-05-01', title: 'D', description: 'desc', tag: 'chore' },
      { id: 'e', date: '2026-04-01', title: 'E', description: 'E desc', tag: 'fix' },
      { id: 'a', date: '2026-12-31', title: 'Duplicate', description: 'dup', tag: 'fix' },
      null,
      'garbage',
    ])

    expect(result).toEqual([
      { id: 'e', date: '2026-04-01', title: 'E', description: 'E desc', tag: 'fix' },
      { id: 'a', date: '2026-01-01', title: 'A', description: 'A desc', tag: 'feature' },
    ])
  })

  it('accepts an object with an updates array and returns [] for other inputs', () => {
    const entry = {
      id: 'x',
      date: '2026-03-01',
      title: 'X',
      description: 'X desc',
      tag: 'improvement',
    }
    expect(normalizeProductUpdates({ updates: [entry] })).toEqual([entry])
    expect(normalizeProductUpdates({ updates: 'nope' })).toEqual([])
    expect(normalizeProductUpdates('not-json')).toEqual([])
    expect(normalizeProductUpdates(null)).toEqual([])
  })
})
