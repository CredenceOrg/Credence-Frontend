import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  WALLET_CONNECT_TIMEOUT_MS,
  WALLET_READ_TIMEOUT_MS,
  WALLET_SIGN_TIMEOUT_MS,
} from '../../config/constants'
import * as freighterClient from '../freighterClient'
import { FREIGHTER_ADAPTER_ID, freighterAdapter } from './freighterAdapter'

vi.mock('../freighterClient', () => ({
  checkFreighterInstalled: vi.fn(),
  requestFreighterAccess: vi.fn(),
  fetchFreighterAddress: vi.fn(),
  fetchFreighterNetwork: vi.fn(),
  signFreighterTransaction: vi.fn(),
  createWalletWatcher: vi.fn(),
}))

const TEST_ADDRESS = 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWNA'
const TEST_XDR = 'AAAAAgAAAQAB...'
const TEST_SIGNED_XDR = 'AAAAAgAAAQAB...freighter-signed'

describe('freighterAdapter', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('exposes the expected adapter metadata', () => {
    expect(freighterAdapter.id).toBe(FREIGHTER_ADAPTER_ID)
    expect(freighterAdapter.id).toBe('freighter')
    expect(freighterAdapter.name).toBe('Freighter')
    expect(freighterAdapter.installUrl).toBe('https://www.freighter.app/')
  })

  it('delegates isInstalled to checkFreighterInstalled', async () => {
    vi.mocked(freighterClient.checkFreighterInstalled).mockResolvedValueOnce(true)

    await expect(freighterAdapter.isInstalled()).resolves.toBe(true)
    expect(freighterClient.checkFreighterInstalled).toHaveBeenCalledOnce()
  })

  it('delegates connect to requestFreighterAccess', async () => {
    const result = { ok: true as const, address: TEST_ADDRESS }
    vi.mocked(freighterClient.requestFreighterAccess).mockResolvedValueOnce(result)

    await expect(freighterAdapter.connect()).resolves.toEqual(result)
    expect(freighterClient.requestFreighterAccess).toHaveBeenCalledOnce()
  })

  it('delegates getAddress to fetchFreighterAddress', async () => {
    vi.mocked(freighterClient.fetchFreighterAddress).mockResolvedValueOnce(TEST_ADDRESS)

    await expect(freighterAdapter.getAddress()).resolves.toBe(TEST_ADDRESS)
    expect(freighterClient.fetchFreighterAddress).toHaveBeenCalledOnce()
  })

  it('delegates getNetwork to fetchFreighterNetwork', async () => {
    vi.mocked(freighterClient.fetchFreighterNetwork).mockResolvedValueOnce('test')

    await expect(freighterAdapter.getNetwork()).resolves.toBe('test')
    expect(freighterClient.fetchFreighterNetwork).toHaveBeenCalledOnce()
  })

  it('delegates signTransaction with xdr, networkPassphrase, and address options', async () => {
    const result = { ok: true as const, signedTxXdr: TEST_SIGNED_XDR }
    const opts = {
      networkPassphrase: 'Test SDF Network ; September 2015',
      address: TEST_ADDRESS,
    }
    vi.mocked(freighterClient.signFreighterTransaction).mockResolvedValueOnce(result)

    await expect(freighterAdapter.signTransaction(TEST_XDR, opts)).resolves.toEqual(result)
    expect(freighterClient.signFreighterTransaction).toHaveBeenCalledWith(TEST_XDR, opts)
  })

  it('treats disconnect as a no-op without calling freighterClient', async () => {
    await expect(Promise.resolve(freighterAdapter.disconnect())).resolves.toBeUndefined()

    expect(freighterClient.checkFreighterInstalled).not.toHaveBeenCalled()
    expect(freighterClient.requestFreighterAccess).not.toHaveBeenCalled()
    expect(freighterClient.fetchFreighterAddress).not.toHaveBeenCalled()
    expect(freighterClient.fetchFreighterNetwork).not.toHaveBeenCalled()
    expect(freighterClient.signFreighterTransaction).not.toHaveBeenCalled()
    expect(freighterClient.createWalletWatcher).not.toHaveBeenCalled()
  })

  it('delegates watchChanges to createWalletWatcher', async () => {
    const handle = { stop: vi.fn() }
    const onChange = vi.fn()
    vi.mocked(freighterClient.createWalletWatcher).mockResolvedValueOnce(handle)

    await expect(freighterAdapter.watchChanges?.(onChange)).resolves.toBe(handle)
    expect(freighterClient.createWalletWatcher).toHaveBeenCalledWith(onChange)
  })

  it('returns timeout fallbacks when underlying client calls hang', async () => {
    vi.useFakeTimers()
    vi.mocked(freighterClient.checkFreighterInstalled).mockReturnValueOnce(new Promise(() => {}))
    vi.mocked(freighterClient.requestFreighterAccess).mockReturnValueOnce(new Promise(() => {}))
    vi.mocked(freighterClient.signFreighterTransaction).mockReturnValueOnce(new Promise(() => {}))

    const installedPromise = freighterAdapter.isInstalled()
    await vi.advanceTimersByTimeAsync(WALLET_READ_TIMEOUT_MS)
    await expect(installedPromise).resolves.toBe(false)

    const connectPromise = freighterAdapter.connect()
    await vi.advanceTimersByTimeAsync(WALLET_CONNECT_TIMEOUT_MS)
    await expect(connectPromise).resolves.toMatchObject({ ok: false, code: 'timeout' })

    const signPromise = freighterAdapter.signTransaction(TEST_XDR)
    await vi.advanceTimersByTimeAsync(WALLET_SIGN_TIMEOUT_MS)
    await expect(signPromise).resolves.toMatchObject({ ok: false, code: 'timeout' })
  })
})
