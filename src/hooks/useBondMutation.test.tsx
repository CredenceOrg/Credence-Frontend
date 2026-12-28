/**
 * @file useBondMutation.test.tsx
 * @description Bond mutation hook tests (adapter-agnostic) for create/withdraw.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useBondMutation } from './useBondMutation'
import { useWallet } from '../context/WalletContext'
import { useUsdcBalance } from './useUsdcBalance'
import { clearVersionRegistry, clearInflightMutations } from '../lib/mutationQueue'
import * as horizon from '../lib/horizon'
import * as stellar from '../lib/stellar'
import * as registry from '../lib/wallet/registry'
import { createWalletAdapterStub } from '../test/walletAdapterStub'

vi.mock('../context/WalletContext')
vi.mock('./useUsdcBalance')
vi.mock('../lib/horizon', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/horizon')>()
  return {
    ...actual,
    loadAccount: vi.fn(),
    submitTransaction: vi.fn(),
  }
})
vi.mock('../lib/stellar', () => ({
  buildCreateBondTransactionXdr: vi.fn(),
  buildWithdrawBondTransactionXdr: vi.fn(),
}))
vi.mock('../lib/wallet/registry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/wallet/registry')>()
  return {
    ...actual,
    getWalletAdapter: vi.fn(),
  }
})

const ADAPTER_IDS = ['freighter', 'xbull'] as const

describe('useBondMutation (adapter-agnostic)', () => {
  const mockAddress = 'GXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX'

  const createMockWalletState = (
    overrides: Partial<ReturnType<typeof useWallet>> = {}
  ): ReturnType<typeof useWallet> =>
    ({
      address: mockAddress,
      isConnected: true,
      connected: true,
      isConnecting: false,
      isRestoring: false,
      error: null,
      connect: vi.fn(async () => undefined),
      disconnect: vi.fn(),
      network: 'public',
      adapterId: 'freighter',
      lastReauthTime: null,
      reauth: vi.fn(async () => false),
      requestReauth: vi.fn(async () => false),
      isReauthRequired: vi.fn(() => false),
      signTransaction: vi.fn(),
      ...overrides,
    }) as any

  beforeEach(() => {
    clearVersionRegistry()
    clearInflightMutations()
    vi.clearAllMocks()

    vi.mocked(useUsdcBalance).mockReturnValue({
      balance: 5000,
      status: 'ready',
      error: null,
      refetch: vi.fn(),
      isReauthRequired: false,
    } as any)

    vi.mocked(stellar.buildCreateBondTransactionXdr).mockResolvedValue('UNSIGNED_CREATE_ENVELOPE')
    vi.mocked(stellar.buildWithdrawBondTransactionXdr).mockResolvedValue(
      'UNSIGNED_WITHDRAW_ENVELOPE'
    )
    vi.mocked(horizon.submitTransaction).mockResolvedValue('REAL_TRANSACTION_HASH')
  })

  describe.each(ADAPTER_IDS)('with %s adapter', (adapterId) => {
    function setup(
      signResult: any = { ok: true, signedTxXdr: 'SIGNED_ENVELOPE_MOCK' },
      opts?: { address?: string | null; network?: any }
    ) {
      const adapter = createWalletAdapterStub({
        id: adapterId,
        address: opts?.address === undefined ? mockAddress : opts.address,
        network: opts?.network === undefined ? 'public' : opts.network,
        signResult,
      })
      vi.mocked(registry.getWalletAdapter).mockReturnValue(adapter as any)
      vi.mocked(useWallet).mockReturnValue(
        createMockWalletState({
          adapterId,
          signTransaction: adapter.signTransaction as any,
        })
      )
      return adapter
    }

    it('creates bond through active adapter signer', async () => {
      const adapter = setup()
      const { result } = renderHook(() => useBondMutation())

      let createResult: any
      await act(async () => {
        createResult = await result.current.createBond({
          amountUsdc: 1000,
          durationDays: 90,
          balanceVersion: Date.now(),
        })
      })

      expect(createResult.ok).toBe(true)
      expect(createResult.data.transactionHash).toBe('REAL_TRANSACTION_HASH')
      expect(stellar.buildCreateBondTransactionXdr).toHaveBeenCalledWith(
        1000,
        90,
        mockAddress,
        'public'
      )
      expect((adapter as any).signCalls).toHaveLength(1)
      expect((adapter as any).signCalls[0]).toMatchObject({
        xdr: 'UNSIGNED_CREATE_ENVELOPE',
        opts: {
          networkPassphrase: 'Public Global Stellar Network ; September 2015',
          address: mockAddress,
        },
      })
      expect(horizon.submitTransaction).toHaveBeenCalledWith(
        'SIGNED_ENVELOPE_MOCK',
        'public',
        undefined
      )
    })

    it('withdraws bond through active adapter signer', async () => {
      const adapter = setup()
      const { result } = renderHook(() => useBondMutation())

      let withdrawResult: any
      await act(async () => {
        withdrawResult = await result.current.withdrawBond({
          bondId: 'bond-123',
          expectedAmount: 1000,
          balanceVersion: Date.now(),
        })
      })

      expect(withdrawResult.ok).toBe(true)
      expect(withdrawResult.data).toMatchObject({
        bondId: 'bond-123',
        transactionHash: 'REAL_TRANSACTION_HASH',
      })
      expect(stellar.buildWithdrawBondTransactionXdr).toHaveBeenCalledWith(
        mockAddress,
        'public',
        1000
      )
      expect((adapter as any).signCalls[0].xdr).toBe('UNSIGNED_WITHDRAW_ENVELOPE')
    })

    it('maps adapter rejection to cancelled/non-retryable', async () => {
      setup({ ok: false, code: 'rejected', message: 'User rejected' })
      const { result } = renderHook(() => useBondMutation())
      let res: any
      await act(async () => {
        res = await result.current.createBond({ amountUsdc: 1000, durationDays: 90 })
      })
      expect(res.ok).toBe(false)
      expect(res.code).toBe('cancelled')
      expect(res.retryable).toBe(false)
    })

    it('blocks signing when adapter account mismatches session', async () => {
      const adapter = setup(
        { ok: true, signedTxXdr: 'SIGNED' },
        { address: 'GDIFFERENTXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX' }
      )
      const { result } = renderHook(() => useBondMutation())
      let res: any
      await act(async () => {
        res = await result.current.createBond({ amountUsdc: 1000, durationDays: 90 })
      })
      expect(res.ok).toBe(false)
      expect(res.code).toBe('rejected')
      expect(res.message).toMatch(/account changed/i)
      expect((adapter as any).signCalls).toHaveLength(0)
    })

    it('blocks signing when adapter network mismatches session', async () => {
      const adapter = setup({ ok: true, signedTxXdr: 'SIGNED' }, { network: 'test' })
      const { result } = renderHook(() => useBondMutation())
      let res: any
      await act(async () => {
        res = await result.current.withdrawBond({ bondId: 'bond-1' })
      })
      expect(res.ok).toBe(false)
      expect(res.code).toBe('network')
      expect(res.message).toMatch(/network changed/i)
      expect((adapter as any).signCalls).toHaveLength(0)
    })
  })
})
