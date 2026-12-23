import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { shouldPrefetchRoutes, useRoutePrefetch } from './useRoutePrefetch'

function stubConnection(connection: { saveData?: boolean; effectiveType?: string }) {
  Object.defineProperty(navigator, 'connection', { configurable: true, value: connection })
}

describe('useRoutePrefetch', () => {
  it('calls preload on first onMouseEnter', () => {
    const preload = vi.fn().mockResolvedValue(undefined)
    const { result } = renderHook(() => useRoutePrefetch(preload))

    result.current.onMouseEnter()

    expect(preload).toHaveBeenCalledTimes(1)
  })

  it('logs debug events on preload start and success', async () => {
    const preload = vi.fn().mockResolvedValue(undefined)
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => {})
    const { result } = renderHook(() => useRoutePrefetch(preload))

    result.current.onMouseEnter()

    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(debug).toHaveBeenCalledTimes(2)
    expect(debug.mock.calls[0]?.[0]).toMatch(/event=route_prefetch_start/)
    expect(debug.mock.calls[1]?.[0]).toMatch(/event=route_prefetch_complete/)
  })

  it('logs debug event on preload failure and allows retry', async () => {
    const preload = vi
      .fn()
      .mockRejectedValueOnce(new Error('fail'))
      .mockResolvedValueOnce(undefined)
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => {})
    const { result } = renderHook(() => useRoutePrefetch(preload))

    result.current.onMouseEnter()

    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(debug.mock.calls[0]?.[0]).toMatch(/event=route_prefetch_start/)
    expect(debug.mock.calls[1]?.[0]).toMatch(/event=route_prefetch_retry/)

    result.current.onMouseEnter()

    expect(preload).toHaveBeenCalledTimes(2)
  })

  it('calls preload on onFocus', () => {
    const preload = vi.fn().mockResolvedValue(undefined)
    const { result } = renderHook(() => useRoutePrefetch(preload))

    result.current.onFocus()

    expect(preload).toHaveBeenCalledTimes(1)
  })

  it('calls preload on onTouchStart', () => {
    const preload = vi.fn().mockResolvedValue(undefined)
    const { result } = renderHook(() => useRoutePrefetch(preload))

    result.current.onTouchStart()

    expect(preload).toHaveBeenCalledTimes(1)
  })

  it('deduplicates across onMouseEnter and onFocus', () => {
    const preload = vi.fn().mockResolvedValue(undefined)
    const { result } = renderHook(() => useRoutePrefetch(preload))

    result.current.onMouseEnter()
    result.current.onFocus()
    result.current.onTouchStart()

    expect(preload).toHaveBeenCalledTimes(1)
  })

  it('allows retry when preload rejects', async () => {
    const preload = vi
      .fn()
      .mockRejectedValueOnce(new Error('fail'))
      .mockResolvedValueOnce(undefined)
    const { result } = renderHook(() => useRoutePrefetch(preload))

    result.current.onMouseEnter()

    await new Promise((resolve) => setTimeout(resolve, 0))

    result.current.onMouseEnter()

    expect(preload).toHaveBeenCalledTimes(2)
  })

  it('returns stable handlers across renders', () => {
    const preload = vi.fn().mockResolvedValue(undefined)
    const { result, rerender } = renderHook(() => useRoutePrefetch(preload))

    const first = result.current

    rerender()

    expect(result.current.onMouseEnter).toBe(first.onMouseEnter)
    expect(result.current.onFocus).toBe(first.onFocus)
    expect(result.current.onTouchStart).toBe(first.onTouchStart)
  })
})

describe('useRoutePrefetch network conditions', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'connection')
    vi.restoreAllMocks()
  })

  it.each([
    { connection: { saveData: true, effectiveType: '4g' }, reason: 'save-data' },
    { connection: { saveData: false, effectiveType: '2g' }, reason: '2g' },
    { connection: { saveData: false, effectiveType: 'slow-2g' }, reason: 'slow-2g' },
  ])('skips preload and logs the reason for $reason', ({ connection, reason }) => {
    stubConnection(connection)
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => {})
    debug.mockClear()
    const preload = vi.fn().mockResolvedValue(undefined)
    const { result } = renderHook(() => useRoutePrefetch(preload))

    result.current.onMouseEnter()
    result.current.onFocus()
    result.current.onTouchStart()

    expect(shouldPrefetchRoutes()).toBe(false)
    expect(preload).not.toHaveBeenCalled()
    expect(debug).toHaveBeenCalledTimes(3)
    expect(debug.mock.calls[0]?.[0]).toMatch(
      new RegExp(`event=route_prefetch_skipped reason=${reason}$`),
    )
  })

  it('calls preload on 4g without Save-Data', () => {
    stubConnection({ saveData: false, effectiveType: '4g' })
    const preload = vi.fn().mockResolvedValue(undefined)
    const { result } = renderHook(() => useRoutePrefetch(preload))

    result.current.onMouseEnter()

    expect(shouldPrefetchRoutes()).toBe(true)
    expect(preload).toHaveBeenCalledTimes(1)
  })

  it('calls preload when navigator.connection is missing', () => {
    expect('connection' in navigator).toBe(false)
    const preload = vi.fn().mockResolvedValue(undefined)
    const { result } = renderHook(() => useRoutePrefetch(preload))

    result.current.onMouseEnter()

    expect(shouldPrefetchRoutes()).toBe(true)
    expect(preload).toHaveBeenCalledTimes(1)
  })

  it('prefetches on a later hover once conditions improve', () => {
    stubConnection({ effectiveType: '2g' })
    const preload = vi.fn().mockResolvedValue(undefined)
    const { result } = renderHook(() => useRoutePrefetch(preload))

    result.current.onMouseEnter()
    expect(preload).not.toHaveBeenCalled()

    stubConnection({ effectiveType: '4g' })
    result.current.onMouseEnter()
    expect(preload).toHaveBeenCalledTimes(1)
  })
})
