// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { subscribeStorageKey } from './crossTabStore'

function fireStorage(
  target: EventTarget,
  key: string,
  newValue: string | null,
  oldValue: string | null = null
) {
  target.dispatchEvent(
    new StorageEvent('storage', { key, newValue, oldValue, storageArea: window.localStorage })
  )
}

describe('subscribeStorageKey', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('calls onChange after the debounce window for a matching key', () => {
    const onChange = vi.fn()
    const unsub = subscribeStorageKey({
      key: 'credence:pinned_widgets',
      coerce: (raw) => (raw ? (JSON.parse(raw) as string[]) : null),
      onChange,
      debounceMs: 50,
      eventTarget: window,
    })

    fireStorage(window, 'credence:pinned_widgets', JSON.stringify(['a', 'b']))
    expect(onChange).not.toHaveBeenCalled()

    vi.advanceTimersByTime(50)
    expect(onChange).toHaveBeenCalledOnce()
    expect(onChange).toHaveBeenCalledWith(['a', 'b'], 'credence:pinned_widgets')

    unsub()
  })

  it('coalesces bursts into a single onChange call', () => {
    const onChange = vi.fn()
    const unsub = subscribeStorageKey({
      key: 'credence:pinned_widgets',
      coerce: (raw) => (raw ? (JSON.parse(raw) as string[]) : null),
      onChange,
      debounceMs: 50,
      eventTarget: window,
    })

    fireStorage(window, 'credence:pinned_widgets', JSON.stringify(['a']))
    vi.advanceTimersByTime(10)
    fireStorage(window, 'credence:pinned_widgets', JSON.stringify(['a', 'b']))
    vi.advanceTimersByTime(10)
    fireStorage(window, 'credence:pinned_widgets', JSON.stringify(['a', 'b', 'c']))

    vi.advanceTimersByTime(50)
    expect(onChange).toHaveBeenCalledOnce()
    expect(onChange).toHaveBeenCalledWith(['a', 'b', 'c'], 'credence:pinned_widgets')

    unsub()
  })

  it('ignores non-matching keys', () => {
    const onChange = vi.fn()
    const unsub = subscribeStorageKey({
      key: 'credence:pinned_widgets',
      coerce: (raw) => raw,
      onChange,
      debounceMs: 0,
      eventTarget: window,
    })

    fireStorage(window, 'some-other-key', 'value')
    expect(onChange).not.toHaveBeenCalled()

    unsub()
  })

  it('calls onChange with null when coerce returns null (corrupt data)', () => {
    const onChange = vi.fn()
    const unsub = subscribeStorageKey({
      key: 'credence:pinned_widgets',
      coerce: (_raw) => null, // always rejects
      onChange,
      debounceMs: 0,
      eventTarget: window,
    })

    fireStorage(window, 'credence:pinned_widgets', 'not-valid-json')
    expect(onChange).toHaveBeenCalledOnce()
    expect(onChange).toHaveBeenCalledWith(null, 'credence:pinned_widgets')

    unsub()
  })

  it('calls onChange with null when the key is removed (newValue is null)', () => {
    const onChange = vi.fn()
    const unsub = subscribeStorageKey({
      key: 'credence:pinned_widgets',
      coerce: (raw) => (raw ? (JSON.parse(raw) as string[]) : null),
      onChange,
      debounceMs: 0,
      eventTarget: window,
    })

    fireStorage(window, 'credence:pinned_widgets', null, JSON.stringify(['a']))
    expect(onChange).toHaveBeenCalledWith(null, 'credence:pinned_widgets')

    unsub()
  })

  it('stops reacting after unsubscribe', () => {
    const onChange = vi.fn()
    const unsub = subscribeStorageKey({
      key: 'credence:pinned_widgets',
      coerce: (raw) => raw,
      onChange,
      debounceMs: 0,
      eventTarget: window,
    })

    unsub()
    fireStorage(window, 'credence:pinned_widgets', 'value')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('matches keys by prefix when matchPrefix is true', () => {
    const onChange = vi.fn()
    const unsub = subscribeStorageKey({
      key: 'credence:address-book:v1:',
      matchPrefix: true,
      coerce: (raw) => raw,
      onChange,
      debounceMs: 0,
      eventTarget: window,
    })

    fireStorage(
      window,
      'credence:address-book:v1:public:GWALLET1',
      '{"schemaVersion":1,"entries":[]}'
    )
    expect(onChange).toHaveBeenCalledOnce()
    expect(onChange).toHaveBeenCalledWith(
      '{"schemaVersion":1,"entries":[]}',
      'credence:address-book:v1:public:GWALLET1'
    )

    // Non-matching key
    fireStorage(window, 'credence:address-book:public:GWALLET1', 'legacy')
    expect(onChange).toHaveBeenCalledOnce() // still only once

    unsub()
  })

  it('handles storage.clear() (key === null) without throwing', () => {
    const onChange = vi.fn()
    const unsub = subscribeStorageKey({
      key: 'credence:pinned_widgets',
      coerce: (raw) => raw,
      onChange,
      debounceMs: 0,
      eventTarget: window,
    })

    // storage.clear() fires a StorageEvent with key=null
    window.dispatchEvent(new StorageEvent('storage', { key: null }))
    expect(onChange).not.toHaveBeenCalled()

    unsub()
  })

  it('fires immediately when debounceMs is 0', () => {
    const onChange = vi.fn()
    const unsub = subscribeStorageKey({
      key: 'credence:pinned_widgets',
      coerce: (raw) => raw,
      onChange,
      debounceMs: 0,
      eventTarget: window,
    })

    fireStorage(window, 'credence:pinned_widgets', 'immediate')
    expect(onChange).toHaveBeenCalledOnce()
    expect(onChange).toHaveBeenCalledWith('immediate', 'credence:pinned_widgets')

    unsub()
  })

  it('no-ops in a non-browser environment (SSR guard)', () => {
    // The SSR guard returns a no-op immediately when window is undefined.
    // We test the return value is callable without error (can't undefine window in jsdom).
    const onChange = vi.fn()
    const unsub = subscribeStorageKey({
      key: 'credence:pinned_widgets',
      coerce: (raw) => raw,
      onChange,
      debounceMs: 0,
      eventTarget: { addEventListener: vi.fn(), removeEventListener: vi.fn() },
    })
    expect(() => unsub()).not.toThrow()
  })
})
