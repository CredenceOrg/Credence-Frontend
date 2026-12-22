import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetXBullAdapterState, xbullAdapter, type XBullSDK } from './xbullAdapter'

const TEST_ADDRESS = 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWNA'
const TEST_XDR = 'AAAAAgAAAQAB...'
const TEST_SIGNED_XDR = 'AAAAAgAAAQAB...xbull-signed'

describe('xbullAdapter', () => {
  beforeEach(() => {
    resetXBullAdapterState()
    delete (window as { xBullSDK?: XBullSDK }).xBullSDK
  })

  afterEach(() => {
    resetXBullAdapterState()
    delete (window as { xBullSDK?: XBullSDK }).xBullSDK
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('reports not installed when window.xBullSDK is absent', async () => {
    await expect(xbullAdapter.isInstalled()).resolves.toBe(false)
    await expect(xbullAdapter.connect()).resolves.toMatchObject({
      ok: false,
      code: 'not_installed',
    })
  })

  it('detects window.xBullSDK, connects, signs, and disconnects', async () => {
    const closeConnections = vi.fn()
    ;(window as { xBullSDK?: XBullSDK }).xBullSDK = {
      connect: vi.fn(async () => {}),
      getPublicKey: vi.fn(async () => TEST_ADDRESS),
      getNetwork: vi.fn(async () => 'PUBLIC'),
      sign: vi.fn(async () => TEST_SIGNED_XDR),
      closeConnections,
    }

    await expect(xbullAdapter.isInstalled()).resolves.toBe(true)
    await expect(xbullAdapter.connect()).resolves.toEqual({ ok: true, address: TEST_ADDRESS })
    await expect(xbullAdapter.getAddress()).resolves.toBe(TEST_ADDRESS)
    await expect(xbullAdapter.getNetwork()).resolves.toBe('public')
    await expect(xbullAdapter.signTransaction(TEST_XDR)).resolves.toEqual({
      ok: true,
      signedTxXdr: TEST_SIGNED_XDR,
    })

    await xbullAdapter.disconnect()
    expect(closeConnections).toHaveBeenCalledOnce()
  })

  it('resolves the network from the passphrase before the name', async () => {
    ;(window as { xBullSDK?: XBullSDK }).xBullSDK = {
      getNetwork: vi.fn(async () => ({
        network: 'PUBLIC',
        networkPassphrase: 'Test SDF Network ; September 2015',
      })),
    }

    await expect(xbullAdapter.getNetwork()).resolves.toBe('test')
  })

  it('treats an unknown xBull passphrase as unsupported', async () => {
    ;(window as { xBullSDK?: XBullSDK }).xBullSDK = {
      getNetwork: vi.fn(async () => ({
        network: 'PUBLIC',
        networkPassphrase: 'Standalone Network ; February 2017',
      })),
    }

    await expect(xbullAdapter.getNetwork()).resolves.toBeNull()
  })

  it('times out a hung connect with a timeout error', async () => {
    vi.useFakeTimers()
    ;(window as { xBullSDK?: XBullSDK }).xBullSDK = {
      connect: vi.fn(() => new Promise<void>(() => {})),
      getPublicKey: vi.fn(async () => TEST_ADDRESS),
    }

    const result = xbullAdapter.connect()
    await vi.advanceTimersByTimeAsync(60_000)

    await expect(result).resolves.toMatchObject({ ok: false, code: 'timeout' })
  })

  it('returns null when a read-only network call hangs', async () => {
    vi.useFakeTimers()
    ;(window as { xBullSDK?: XBullSDK }).xBullSDK = {
      getNetwork: vi.fn(() => new Promise<string>(() => {})),
    }

    const result = xbullAdapter.getNetwork()
    await vi.advanceTimersByTimeAsync(5_000)

    await expect(result).resolves.toBeNull()
  })

  it('times out a hung signing call', async () => {
    vi.useFakeTimers()
    ;(window as { xBullSDK?: XBullSDK }).xBullSDK = {
      sign: vi.fn(() => new Promise<string>(() => {})),
    }

    const result = xbullAdapter.signTransaction(TEST_XDR)
    await vi.advanceTimersByTimeAsync(120_000)

    await expect(result).resolves.toMatchObject({ ok: false, code: 'timeout' })
  })
})
