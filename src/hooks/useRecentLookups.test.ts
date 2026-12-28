// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRecentLookups } from './useRecentLookups'
import {
  RECENT_LOOKUPS_LEGACY_KEY,
  RECENT_LOOKUPS_V1_KEY,
  type RecentLookupItem,
} from '../lib/recentLookupsStorage'

// A valid 56-char Stellar G-address used across all tests.
const ADDR_1 = 'GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H'

// Generate a second deterministically valid address using the same helper
// pattern as addressBookStorage.test.ts
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
function encodeB32(bytes: Uint8Array): string {
  let bits = 0,
    val = 0,
    out = ''
  for (const b of bytes) {
    val = (val << 8) | b
    bits += 8
    while (bits >= 5) {
      out += BASE32[(val >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += BASE32[(val << (5 - bits)) & 31]
  return out
}
function crc16(bytes: Uint8Array): number {
  let crc = 0
  for (const b of bytes) {
    crc ^= b << 8
    for (let i = 0; i < 8; i++)
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
  }
  return crc
}
function makeAddr(seed: number): string {
  const p = new Uint8Array(33)
  p[0] = 6 << 3
  for (let i = 1; i < 33; i++) p[i] = (seed * 31 + i * 17) & 0xff
  const c = crc16(p),
    f = new Uint8Array(35)
  f.set(p)
  f[33] = c & 0xff
  f[34] = (c >>> 8) & 0xff
  return encodeB32(f)
}
const ADDR_2 = makeAddr(42)

function makeItem(address: string, timestamp = Date.now()): RecentLookupItem {
  return { address, timestamp }
}

function fireStorageEvent(key: string, newValue: string | null) {
  window.dispatchEvent(
    new StorageEvent('storage', { key, newValue, storageArea: window.localStorage })
  )
}

function writeV1(items: RecentLookupItem[]) {
  localStorage.setItem(RECENT_LOOKUPS_V1_KEY, JSON.stringify({ schemaVersion: 1, items }))
}

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('useRecentLookups', () => {
  it('initialises to empty when storage is clear', () => {
    const { result } = renderHook(() => useRecentLookups())
    expect(result.current[0]).toEqual([])
  })

  it('hydrates from v1 storage on mount', () => {
    const items = [makeItem(ADDR_1, 1000)]
    writeV1(items)
    const { result } = renderHook(() => useRecentLookups())
    expect(result.current[0]).toHaveLength(1)
    expect(result.current[0][0].address).toBe(ADDR_1)
  })

  it('setAndPersist updates state and writes to storage', () => {
    const { result } = renderHook(() => useRecentLookups())
    const next = [makeItem(ADDR_1, 2000)]
    act(() => {
      result.current[1](next)
    })
    expect(result.current[0]).toEqual(next)
    const stored = JSON.parse(localStorage.getItem(RECENT_LOOKUPS_V1_KEY)!)
    expect(stored.items).toHaveLength(1)
  })

  it('removeItem removes an address from state and storage', () => {
    writeV1([makeItem(ADDR_1, 1000), makeItem(ADDR_2, 2000)])
    const { result } = renderHook(() => useRecentLookups())
    act(() => {
      result.current[2](ADDR_1)
    })
    expect(result.current[0].map((i) => i.address)).toEqual([ADDR_2.toUpperCase()])
  })

  // ── Cross-tab sync via v1 key ───────────────────────────────────────────────

  it('updates state when another tab writes the v1 key', () => {
    const { result } = renderHook(() => useRecentLookups())
    expect(result.current[0]).toEqual([])

    const remoteItems = [makeItem(ADDR_1, 9999)]
    const payload = JSON.stringify({ schemaVersion: 1, items: remoteItems })

    act(() => {
      localStorage.setItem(RECENT_LOOKUPS_V1_KEY, payload)
      fireStorageEvent(RECENT_LOOKUPS_V1_KEY, payload)
    })
    act(() => {
      vi.advanceTimersByTime(50)
    })

    expect(result.current[0]).toHaveLength(1)
    expect(result.current[0][0].address).toBe(ADDR_1)
  })

  it('updates state when another tab writes the legacy key', () => {
    const { result } = renderHook(() => useRecentLookups())

    const legacyItems = [makeItem(ADDR_2, 1234)]
    const raw = JSON.stringify(legacyItems)

    act(() => {
      localStorage.setItem(RECENT_LOOKUPS_LEGACY_KEY, raw)
      fireStorageEvent(RECENT_LOOKUPS_LEGACY_KEY, raw)
    })
    act(() => {
      vi.advanceTimersByTime(50)
    })

    expect(result.current[0]).toHaveLength(1)
    expect(result.current[0][0].address).toBe(ADDR_2.toUpperCase())
  })

  it('resets to empty when another tab removes the v1 key', () => {
    writeV1([makeItem(ADDR_1, 1000)])
    const { result } = renderHook(() => useRecentLookups())
    expect(result.current[0]).toHaveLength(1)

    act(() => {
      localStorage.removeItem(RECENT_LOOKUPS_V1_KEY)
      fireStorageEvent(RECENT_LOOKUPS_V1_KEY, null)
    })
    act(() => {
      vi.advanceTimersByTime(50)
    })

    expect(result.current[0]).toEqual([])
  })

  it('ignores cross-tab events for unrelated keys', () => {
    const { result } = renderHook(() => useRecentLookups())
    act(() => {
      fireStorageEvent('some-other-key', '["something"]')
    })
    act(() => {
      vi.advanceTimersByTime(50)
    })
    expect(result.current[0]).toEqual([])
  })

  it('sanitizes incoming cross-tab data — rejects non-Stellar addresses', () => {
    const { result } = renderHook(() => useRecentLookups())
    const badPayload = JSON.stringify({
      schemaVersion: 1,
      items: [
        { address: ADDR_1, timestamp: 1000 },
        { address: 'not-a-stellar-address', timestamp: 2000 },
      ],
    })

    act(() => {
      localStorage.setItem(RECENT_LOOKUPS_V1_KEY, badPayload)
      fireStorageEvent(RECENT_LOOKUPS_V1_KEY, badPayload)
    })
    act(() => {
      vi.advanceTimersByTime(50)
    })

    // Only valid address passes through the sanitizer
    expect(result.current[0]).toHaveLength(1)
    expect(result.current[0][0].address).toBe(ADDR_1)
  })

  it('ignores corrupt JSON from another tab without throwing', () => {
    const { result } = renderHook(() => useRecentLookups())
    act(() => {
      fireStorageEvent(RECENT_LOOKUPS_V1_KEY, '{not valid}')
    })
    act(() => {
      vi.advanceTimersByTime(50)
    })
    expect(result.current[0]).toEqual([])
  })
})
