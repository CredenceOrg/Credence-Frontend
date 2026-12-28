import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WalletAdapter } from './adapter'
import { FREIGHTER_ADAPTER_ID, freighterAdapter } from './freighterAdapter'
import {
  DEFAULT_WALLET_ADAPTER_ID,
  getWalletAdapter,
  getWalletAdapters,
  registerWalletAdapter,
  resetWalletAdapters,
} from './registry'
import { XBULL_ADAPTER_ID, xbullAdapter } from './xbullAdapter'

function createMockAdapter(id: string, name = `Mock ${id}`): WalletAdapter {
  return {
    id,
    name,
    installUrl: `https://example.com/${id}`,
    isInstalled: vi.fn(async () => true),
    connect: vi.fn(async () => ({ ok: true as const, address: 'GABC' })),
    getAddress: vi.fn(async () => 'GABC'),
    getNetwork: vi.fn(async () => 'test' as const),
    signTransaction: vi.fn(async () => ({ ok: true as const, signedTxXdr: 'SIGNED' })),
    disconnect: vi.fn(),
  }
}

describe('wallet adapter registry', () => {
  afterEach(() => {
    resetWalletAdapters()
  })

  it('returns built-in adapters in order: Freighter then xBull', () => {
    const adapters = getWalletAdapters()

    expect(adapters).toHaveLength(2)
    expect(adapters[0]).toBe(freighterAdapter)
    expect(adapters[1]).toBe(xbullAdapter)
    expect(DEFAULT_WALLET_ADAPTER_ID).toBe(FREIGHTER_ADAPTER_ID)
  })

  it('resolves adapters by id and falls back to the first adapter for omitted or unknown ids', () => {
    expect(getWalletAdapter(undefined)).toBe(freighterAdapter)
    expect(getWalletAdapter(null)).toBe(freighterAdapter)
    expect(getWalletAdapter('unknown-wallet')).toBe(freighterAdapter)
    expect(getWalletAdapter(FREIGHTER_ADAPTER_ID)).toBe(freighterAdapter)
    expect(getWalletAdapter(XBULL_ADAPTER_ID)).toBe(xbullAdapter)
  })

  it('appends a newly registered adapter', () => {
    const custom = createMockAdapter('albedo', 'Albedo')

    registerWalletAdapter(custom)

    expect(getWalletAdapters().map((a) => a.id)).toEqual([
      FREIGHTER_ADAPTER_ID,
      XBULL_ADAPTER_ID,
      'albedo',
    ])
    expect(getWalletAdapter('albedo')).toBe(custom)
  })

  it('replaces an existing adapter in place while preserving its position', () => {
    const replacement = createMockAdapter(FREIGHTER_ADAPTER_ID, 'Custom Freighter')

    registerWalletAdapter(replacement)

    const adapters = getWalletAdapters()
    expect(adapters.map((a) => a.id)).toEqual([FREIGHTER_ADAPTER_ID, XBULL_ADAPTER_ID])
    expect(adapters[0]).toBe(replacement)
    expect(getWalletAdapter(FREIGHTER_ADAPTER_ID)).toBe(replacement)
    expect(getWalletAdapter('unknown-wallet')).toBe(replacement)
  })

  it('restores the built-in adapters on resetWalletAdapters()', () => {
    const replacement = createMockAdapter(XBULL_ADAPTER_ID, 'Custom xBull')
    const extra = createMockAdapter('lobstr', 'LOBSTR')

    registerWalletAdapter(replacement)
    registerWalletAdapter(extra)
    expect(getWalletAdapters()).toHaveLength(3)

    resetWalletAdapters()

    const adapters = getWalletAdapters()
    expect(adapters).toHaveLength(2)
    expect(adapters[0]).toBe(freighterAdapter)
    expect(adapters[1]).toBe(xbullAdapter)
    expect(getWalletAdapter('lobstr')).toBe(freighterAdapter)
  })
})
