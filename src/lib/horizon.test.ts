import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { getTransaction, getTransactionDetail, HorizonError } from './horizon'

const fetchMock = vi.fn()

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('window', { fetch: fetchMock })
})

afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

describe('getTransaction', () => {
  const HASH = 'abc123'

  it('returns found+successful when Horizon reports success', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ successful: true }), { status: 200 })
    )
    const result = await getTransaction(HASH, 'test')
    expect(result).toEqual({ status: 'found', successful: true })
  })

  it('returns found+failed when Horizon reports unsuccessful', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ successful: false }), { status: 200 })
    )
    const result = await getTransaction(HASH, 'test')
    expect(result).toEqual({ status: 'found', successful: false })
  })

  it('returns notFound on 404', async () => {
    fetchMock.mockResolvedValueOnce(new Response('not found', { status: 404 }))
    const result = await getTransaction(HASH, 'test')
    expect(result).toEqual({ status: 'notFound' })
  })

  it('returns failed on HTTP 500', async () => {
    fetchMock.mockResolvedValueOnce(new Response('err', { status: 500 }))
    const result = await getTransaction(HASH, 'test')
    expect(result).toEqual({ status: 'failed' })
  })

  it('returns failed on network error', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('network down'))
    const result = await getTransaction(HASH, 'test')
    expect(result).toEqual({ status: 'failed' })
  })

  it('throws on AbortError', async () => {
    const abort = new DOMException('The operation was aborted.', 'AbortError')
    fetchMock.mockRejectedValueOnce(abort)
    await expect(getTransaction(HASH, 'test')).rejects.toThrow('aborted')
  })

  it('uses the correct testnet URL', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ successful: true }), { status: 200 })
    )
    await getTransaction(HASH, 'test')
    expect(fetchMock).toHaveBeenCalledWith(
      'https://horizon-testnet.stellar.org/transactions/abc123',
      expect.anything()
    )
  })

  it('uses the correct public-network URL', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ successful: true }), { status: 200 })
    )
    await getTransaction(HASH, 'public')
    expect(fetchMock).toHaveBeenCalledWith(
      'https://horizon.stellar.org/transactions/abc123',
      expect.anything()
    )
  })
})

describe('getTransactionDetail', () => {
  const HASH = 'a'.repeat(64)

  const validTx = {
    hash: HASH,
    successful: true,
    ledger: 5123456,
    created_at: '2026-12-20T12:00:00Z',
    fee_charged: '100',
    max_fee: '1000',
    source_account: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
    memo_type: 'text',
    memo: 'bond-deposit',
    operation_count: 1,
  }

  const validOps = {
    _embedded: {
      records: [
        {
          id: '1001',
          type: 'payment',
          type_i: 1,
          source_account: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
          from: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
          to: 'GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB6T',
          amount: '100.0000000',
          asset_type: 'credit_alphanum4',
          asset_code: 'USDC',
          transaction_successful: true,
          created_at: '2026-12-20T12:00:00Z',
        },
      ],
    },
  }

  it('returns transaction details and decoded operations when found', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify(validTx), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(validOps), { status: 200 }))

    const detail = await getTransactionDetail(HASH, 'public')
    expect(detail).toEqual({
      status: 'found',
      hash: HASH,
      successful: true,
      ledger: 5123456,
      createdAt: '2026-12-20T12:00:00Z',
      feeCharged: '100',
      maxFee: '1000',
      sourceAccount: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
      memoType: 'text',
      memo: 'bond-deposit',
      operationCount: 1,
      operations: [
        {
          id: '1001',
          type: 'payment',
          typeI: 1,
          sourceAccount: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
          from: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
          to: 'GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB6T',
          amount: '100.0000000',
          assetType: 'credit_alphanum4',
          assetCode: 'USDC',
          assetIssuer: undefined,
          startingBalance: undefined,
          transactionSuccessful: true,
          createdAt: '2026-12-20T12:00:00Z',
        },
      ],
    })
  })

  it('returns notFound on Horizon 404 without fetching operations', async () => {
    fetchMock.mockResolvedValueOnce(new Response('not found', { status: 404 }))

    const detail = await getTransactionDetail(HASH, 'test')
    expect(detail).toEqual({ status: 'notFound' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('throws HorizonError on malformed transaction payload', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ hash: HASH }), { status: 200 })
    )

    await expect(getTransactionDetail(HASH, 'public')).rejects.toThrow(HorizonError)
  })

  it('throws HorizonError on malformed operations payload', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify(validTx), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ _embedded: {} }), { status: 200 }))

    await expect(getTransactionDetail(HASH, 'public')).rejects.toThrow(HorizonError)
  })

  it('throws HorizonError when response exceeds size bound', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('x', {
        status: 200,
        headers: { 'content-length': String(600 * 1024) },
      })
    )

    await expect(getTransactionDetail(HASH, 'public')).rejects.toThrow(HorizonError)
  })

  it('rethrows AbortError when cancelled', async () => {
    const abort = new DOMException('The operation was aborted.', 'AbortError')
    fetchMock.mockRejectedValueOnce(abort)

    await expect(getTransactionDetail(HASH, 'public')).rejects.toThrow('aborted')
  })
})
