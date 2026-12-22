import { afterEach, describe, expect, it, vi } from 'vitest'
import { normalizeWalletNetwork, withAdapterTimeout } from './adapter'

describe('normalizeWalletNetwork', () => {
  it('prefers an exact passphrase over the display name', () => {
    expect(
      normalizeWalletNetwork({
        passphrase: 'Test SDF Network ; September 2015',
        name: 'Testing Public Fork',
      })
    ).toBe('test')
  })

  it('treats an unknown passphrase as unsupported', () => {
    expect(
      normalizeWalletNetwork({
        passphrase: 'Standalone Network ; February 2017',
        name: 'PUBLIC',
      })
    ).toBeNull()
  })

  it('falls back to the name only when no passphrase is given', () => {
    expect(normalizeWalletNetwork({ name: 'TESTNET' })).toBe('test')
    expect(normalizeWalletNetwork('MAINNET')).toBe('public')
  })
})

describe('withAdapterTimeout', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns the timeout result when the call hangs', async () => {
    vi.useFakeTimers()
    const result = withAdapterTimeout(new Promise<string>(() => {}), 5_000, () => null)
    await vi.advanceTimersByTimeAsync(5_000)
    await expect(result).resolves.toBeNull()
  })

  it('returns the call result when it settles in time', async () => {
    vi.useFakeTimers()
    await expect(withAdapterTimeout(Promise.resolve('ok'), 5_000, () => 'timeout')).resolves.toBe(
      'ok'
    )
    expect(vi.getTimerCount()).toBe(0)
  })
})
