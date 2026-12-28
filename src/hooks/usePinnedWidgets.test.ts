// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usePinnedWidgets } from './usePinnedWidgets'

const KEY = 'credence:pinned_widgets'

function fireStorageEvent(key: string, newValue: string | null) {
  window.dispatchEvent(
    new StorageEvent('storage', { key, newValue, storageArea: window.localStorage })
  )
}

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('usePinnedWidgets', () => {
  it('pins and unpins a widget', () => {
    const { result } = renderHook(() => usePinnedWidgets())
    act(() => result.current.togglePin('trust-score'))
    expect(result.current.isPinned('trust-score')).toBe(true)
    act(() => result.current.togglePin('trust-score'))
    expect(result.current.isPinned('trust-score')).toBe(false)
  })

  it('persists to localStorage', () => {
    const { result } = renderHook(() => usePinnedWidgets())
    act(() => result.current.togglePin('active-bonds'))
    expect(JSON.parse(localStorage.getItem(KEY)!)).toContain('active-bonds')
  })

  it.each([JSON.stringify({ slug: 'trust-score' }), JSON.stringify(42)])(
    'ignores non-array stored data: %s',
    (stored) => {
      localStorage.setItem(KEY, stored)
      const { result } = renderHook(() => usePinnedWidgets())
      expect(result.current.pinned).toEqual([])
    }
  )

  it('ignores arrays containing non-string entries', () => {
    localStorage.setItem(KEY, JSON.stringify(['trust-score', 42]))
    const { result } = renderHook(() => usePinnedWidgets())
    expect(result.current.pinned).toEqual([])
  })

  it('removes duplicate stored widgets and respects the maximum', () => {
    localStorage.setItem(KEY, JSON.stringify(['a', 'a', 'b', 'c', 'd', 'e']))
    const { result } = renderHook(() => usePinnedWidgets())
    expect(result.current.pinned).toEqual(['a', 'b', 'c', 'd'])
  })

  it('truncates oversized stored arrays to the maximum', () => {
    localStorage.setItem(KEY, JSON.stringify(['a', 'b', 'c', 'd', 'e']))
    const { result } = renderHook(() => usePinnedWidgets())
    expect(result.current.pinned).toEqual(['a', 'b', 'c', 'd'])
  })

  it('keeps valid stored arrays unchanged', () => {
    const stored = ['transactions', 'trust-score', 'active-bonds']
    localStorage.setItem(KEY, JSON.stringify(stored))
    const { result } = renderHook(() => usePinnedWidgets())
    expect(result.current.pinned).toEqual(stored)
  })

  it('caps at MAX_PINNED_WIDGETS', () => {
    const { result } = renderHook(() => usePinnedWidgets())
    act(() => {
      result.current.togglePin('a')
      result.current.togglePin('b')
      result.current.togglePin('c')
      result.current.togglePin('d')
      result.current.togglePin('e')
    })
    expect(result.current.pinned.length).toBe(4)
  })

  it('moves a pinned widget and persists the new order', () => {
    localStorage.setItem(KEY, JSON.stringify(['a', 'b', 'c']))
    const { result } = renderHook(() => usePinnedWidgets())
    act(() => result.current.move('c', -1))
    expect(result.current.pinned).toEqual(['a', 'c', 'b'])
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(['a', 'c', 'b'])
  })

  it('keeps the order unchanged when moving beyond the bounds or an unpinned widget', () => {
    localStorage.setItem(KEY, JSON.stringify(['a', 'b']))
    const { result } = renderHook(() => usePinnedWidgets())
    act(() => {
      result.current.move('a', -1)
      result.current.move('not-pinned', 1)
    })
    expect(result.current.pinned).toEqual(['a', 'b'])
  })

  // ── Cross-tab sync ──────────────────────────────────────────────────────────

  it('updates state when another tab writes the pinned-widgets key (cross-tab sync)', () => {
    const { result } = renderHook(() => usePinnedWidgets())
    expect(result.current.pinned).toEqual([])

    // Simulate another tab writing the key (native storage event, 50 ms debounce)
    act(() => {
      localStorage.setItem(KEY, JSON.stringify(['trust-score', 'active-bonds']))
      fireStorageEvent(KEY, JSON.stringify(['trust-score', 'active-bonds']))
    })
    act(() => {
      vi.advanceTimersByTime(50)
    })

    expect(result.current.pinned).toEqual(['trust-score', 'active-bonds'])
  })

  it('resets to empty when another tab removes the key', () => {
    localStorage.setItem(KEY, JSON.stringify(['a', 'b']))
    const { result } = renderHook(() => usePinnedWidgets())
    expect(result.current.pinned).toEqual(['a', 'b'])

    act(() => {
      localStorage.removeItem(KEY)
      fireStorageEvent(KEY, null)
    })
    act(() => {
      vi.advanceTimersByTime(50)
    })

    expect(result.current.pinned).toEqual([])
  })

  it('ignores a cross-tab event that carries corrupt JSON', () => {
    localStorage.setItem(KEY, JSON.stringify(['a']))
    const { result } = renderHook(() => usePinnedWidgets())

    act(() => {
      fireStorageEvent(KEY, 'not-valid-json')
    })
    act(() => {
      vi.advanceTimersByTime(50)
    })

    // Falls back to empty (coerce returns null → onChange receives null → [])
    expect(result.current.pinned).toEqual([])
  })

  it('coalesces rapid cross-tab events into a single update', () => {
    const { result } = renderHook(() => usePinnedWidgets())

    act(() => {
      fireStorageEvent(KEY, JSON.stringify(['a']))
      fireStorageEvent(KEY, JSON.stringify(['a', 'b']))
      fireStorageEvent(KEY, JSON.stringify(['a', 'b', 'c']))
    })
    act(() => {
      vi.advanceTimersByTime(50)
    })

    expect(result.current.pinned).toEqual(['a', 'b', 'c'])
  })

  it('does not react to storage events for unrelated keys', () => {
    const { result } = renderHook(() => usePinnedWidgets())
    act(() => {
      fireStorageEvent('some-other-key', JSON.stringify(['a']))
    })
    act(() => {
      vi.advanceTimersByTime(50)
    })
    expect(result.current.pinned).toEqual([])
  })
})
