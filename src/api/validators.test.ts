import { describe, expect, it } from 'vitest'
import { ApiError, ApiResponseShapeError } from './client'
import {
  validateActivityList,
  validateBond,
  validateBondList,
  validateTransactionList,
  validateTrustScore,
  validateTrustScoreHistory,
} from './validators'

const VALID_TRUST_SCORE = {
  address: 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWNA',
  score: 840,
  tier: 'gold' as const,
  attestations: 12,
  updatedAt: '2026-06-29T10:00:00Z',
}

const VALID_TRANSACTION = {
  id: 'tx-1',
  type: 'bond' as const,
  amountUsdc: 500.25,
  timestamp: '2026-06-29T10:00:00Z',
  status: 'confirmed' as const,
  hash: 'b6d396a84d41bf162d05f32a51f8a846b0a6fb2abccedb441f71f11e9f1a2380',
}

describe('validateTrustScore', () => {
  it('accepts a valid TrustScore payload', () => {
    expect(validateTrustScore(VALID_TRUST_SCORE)).toEqual(VALID_TRUST_SCORE)
  })

  it('accepts zero score and zero attestations across all tiers', () => {
    for (const tier of ['bronze', 'silver', 'gold', 'platinum'] as const) {
      const payload = { ...VALID_TRUST_SCORE, score: 0, attestations: 0, tier }
      expect(validateTrustScore(payload)).toEqual(payload)
    }
  })

  it('rejects non-object payloads with ApiResponseShapeError', () => {
    for (const input of [null, undefined, 'string', 42, []]) {
      let caught: unknown
      try {
        validateTrustScore(input)
      } catch (err) {
        caught = err
      }
      expect(caught).toBeInstanceOf(ApiResponseShapeError)
      expect(caught).toBeInstanceOf(ApiError)
      const shapeErr = caught as ApiResponseShapeError
      expect(shapeErr.status).toBe(502)
      expect(shapeErr.code).toBe('invalid_response_shape')
      expect(shapeErr.retryable).toBe(true)
      expect(shapeErr.issues).toEqual([{ path: '', message: 'expected an object' }])
    }
  })

  it('rejects missing required fields', () => {
    for (const field of ['address', 'score', 'tier', 'attestations', 'updatedAt'] as const) {
      const malformed: Record<string, unknown> = { ...VALID_TRUST_SCORE }
      delete malformed[field]
      expect(() => validateTrustScore(malformed)).toThrow(ApiResponseShapeError)
    }
  })

  it('rejects wrong types and out-of-range values', () => {
    const invalidCases: Array<[string, Record<string, unknown>]> = [
      ['empty address', { ...VALID_TRUST_SCORE, address: '   ' }],
      ['numeric address', { ...VALID_TRUST_SCORE, address: 123 }],
      ['string score', { ...VALID_TRUST_SCORE, score: '840' }],
      ['negative score', { ...VALID_TRUST_SCORE, score: -1 }],
      ['non-integer score', { ...VALID_TRUST_SCORE, score: 840.5 }],
      ['unknown tier', { ...VALID_TRUST_SCORE, tier: 'diamond' }],
      ['non-string tier', { ...VALID_TRUST_SCORE, tier: 2 }],
      ['negative attestations', { ...VALID_TRUST_SCORE, attestations: -3 }],
      ['non-integer attestations', { ...VALID_TRUST_SCORE, attestations: 1.5 }],
      ['invalid updatedAt', { ...VALID_TRUST_SCORE, updatedAt: 'not-a-date' }],
      ['numeric updatedAt', { ...VALID_TRUST_SCORE, updatedAt: 1719655200000 }],
    ]

    for (const [, payload] of invalidCases) {
      expect(() => validateTrustScore(payload)).toThrow(ApiResponseShapeError)
    }
  })
})

describe('validateTransactionList', () => {
  it('accepts an empty transaction list without nextCursor', () => {
    expect(validateTransactionList({ items: [] })).toEqual({ items: [] })
  })

  it('accepts a valid list with items, optional amountUsdc, and nextCursor', () => {
    const withoutAmount = {
      id: 'tx-2',
      type: 'attestation' as const,
      timestamp: '2026-06-29T10:05:00Z',
      status: 'pending' as const,
      hash: 'a'.repeat(64),
    }
    const payload = {
      items: [VALID_TRANSACTION, withoutAmount],
      nextCursor: 'cursor-page-2',
    }
    expect(validateTransactionList(payload)).toEqual(payload)
  })

  it('rejects non-object payloads', () => {
    for (const input of [null, undefined, [], 'bad', 123]) {
      expect(() => validateTransactionList(input)).toThrow(ApiResponseShapeError)
    }
  })

  it('rejects missing or non-array items', () => {
    expect(() => validateTransactionList({})).toThrow(ApiResponseShapeError)
    expect(() => validateTransactionList({ items: 'not-an-array' })).toThrow(ApiResponseShapeError)
  })

  it('rejects non-object transaction items', () => {
    expect(() => validateTransactionList({ items: [null] })).toThrow(ApiResponseShapeError)
    expect(() => validateTransactionList({ items: ['tx'] })).toThrow(ApiResponseShapeError)
  })

  it('rejects missing required transaction fields', () => {
    for (const field of ['id', 'type', 'timestamp', 'status', 'hash'] as const) {
      const malformed: Record<string, unknown> = { ...VALID_TRANSACTION }
      delete malformed[field]
      expect(() => validateTransactionList({ items: [malformed] })).toThrow(ApiResponseShapeError)
    }
  })

  it('rejects invalid amountUsdc values using src/api/amount.ts rules', () => {
    const invalidAmounts: unknown[] = [
      '500.00', // string amount
      -10, // negative
      Number.NaN, // non-finite
      Number.POSITIVE_INFINITY, // non-finite
      12.345, // excess fractional precision (> 2 decimals)
      0.1 + 0.2, // float drift
      1e20, // overflow beyond int64 scaled bound
      null,
      true,
    ]

    for (const amountUsdc of invalidAmounts) {
      expect(() =>
        validateTransactionList({ items: [{ ...VALID_TRANSACTION, amountUsdc }] })
      ).toThrow(ApiResponseShapeError)
    }
  })

  it('rejects invalid nextCursor values', () => {
    for (const nextCursor of ['', '   ', null, 123, {}]) {
      expect(() => validateTransactionList({ items: [], nextCursor })).toThrow(
        ApiResponseShapeError
      )
    }
  })

  it('rejects invalid transaction enum values and timestamps', () => {
    expect(() =>
      validateTransactionList({ items: [{ ...VALID_TRANSACTION, type: 'slash' }] })
    ).toThrow(ApiResponseShapeError)
    expect(() =>
      validateTransactionList({ items: [{ ...VALID_TRANSACTION, status: 'unknown' }] })
    ).toThrow(ApiResponseShapeError)
    expect(() =>
      validateTransactionList({ items: [{ ...VALID_TRANSACTION, timestamp: 'invalid-date' }] })
    ).toThrow(ApiResponseShapeError)
  })
})

const VALID_BOND = {
  id: 'bond-1',
  borrower: 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWNA',
  amount: '1000.00',
  asset: 'USDC',
  status: 'active' as const,
  createdAt: '2026-06-29T10:00:00Z',
}

const VALID_HISTORY = {
  address: 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWNA',
  points: [{ score: 720, recordedAt: '2026-06-29T10:00:00Z' }],
}

const VALID_ACTIVITY = {
  id: 'evt-1',
  timestamp: 'Apr 28, 14:22 UTC',
  title: 'Attestation submitted',
  description: 'Evidence package uploaded.',
  actor: 'Validator Node 12',
  statusLabel: 'Accepted',
  tone: 'success' as const,
  meta: 'Tx 0x93a1',
}

describe('validateBond', () => {
  it('accepts a valid minimal bond and a bond with optional fields', () => {
    expect(validateBond(VALID_BOND)).toEqual(VALID_BOND)
    const full = {
      ...VALID_BOND,
      lender: 'GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H',
      maturesAt: '2026-12-31T23:59:59Z',
    }
    expect(validateBond(full)).toEqual(full)
  })

  it('rejects non-object payloads and missing required fields', () => {
    for (const input of [null, undefined, 'bond', 42, []]) {
      expect(() => validateBond(input)).toThrow(ApiResponseShapeError)
    }
    for (const field of ['id', 'borrower', 'amount', 'asset', 'status', 'createdAt'] as const) {
      const malformed: Record<string, unknown> = { ...VALID_BOND }
      delete malformed[field]
      expect(() => validateBond(malformed)).toThrow(ApiResponseShapeError)
    }
  })

  it('rejects wrong types, unknown status, and invalid amounts', () => {
    const invalidCases: Array<Record<string, unknown>> = [
      { ...VALID_BOND, id: '' },
      { ...VALID_BOND, amount: 1000 },
      { ...VALID_BOND, amount: 'abc' },
      { ...VALID_BOND, amount: '-1' },
      { ...VALID_BOND, amount: '1.234' },
      { ...VALID_BOND, amount: ' ' },
      { ...VALID_BOND, status: 'liquidated' },
      { ...VALID_BOND, createdAt: 'not-a-date' },
      { ...VALID_BOND, lender: 123 },
      { ...VALID_BOND, maturesAt: 'not-a-date' },
    ]
    for (const payload of invalidCases) {
      expect(() => validateBond(payload)).toThrow(ApiResponseShapeError)
    }
  })
})

describe('validateBondList', () => {
  it('accepts an empty list and a valid list with nextCursor', () => {
    expect(validateBondList({ items: [] })).toEqual({ items: [] })
    const payload = { items: [VALID_BOND], nextCursor: 'cursor-2' }
    expect(validateBondList(payload)).toEqual(payload)
  })

  it('rejects malformed lists and malformed bond rows', () => {
    expect(() => validateBondList(null)).toThrow(ApiResponseShapeError)
    expect(() => validateBondList({ items: 'not-an-array' })).toThrow(ApiResponseShapeError)
    expect(() =>
      validateBondList({ items: [VALID_BOND, { ...VALID_BOND, amount: 'abc' }] })
    ).toThrow(ApiResponseShapeError)
    expect(() => validateBondList({ items: [], nextCursor: '' })).toThrow(ApiResponseShapeError)
  })
})

describe('validateTrustScoreHistory', () => {
  it('accepts valid history including an empty points array', () => {
    expect(validateTrustScoreHistory(VALID_HISTORY)).toEqual(VALID_HISTORY)
    expect(validateTrustScoreHistory({ address: VALID_HISTORY.address, points: [] })).toEqual({
      address: VALID_HISTORY.address,
      points: [],
    })
  })

  it('rejects non-objects, missing fields, and wrong types', () => {
    expect(() => validateTrustScoreHistory(null)).toThrow(ApiResponseShapeError)
    expect(() => validateTrustScoreHistory({ points: [] })).toThrow(ApiResponseShapeError)
    expect(() =>
      validateTrustScoreHistory({ address: VALID_HISTORY.address, points: 'bad' })
    ).toThrow(ApiResponseShapeError)
    expect(() =>
      validateTrustScoreHistory({
        address: VALID_HISTORY.address,
        points: [{ score: '720', recordedAt: '2026-06-29T10:00:00Z' }],
      })
    ).toThrow(ApiResponseShapeError)
    expect(() =>
      validateTrustScoreHistory({
        address: VALID_HISTORY.address,
        points: [{ score: -1, recordedAt: '2026-06-29T10:00:00Z' }],
      })
    ).toThrow(ApiResponseShapeError)
    expect(() =>
      validateTrustScoreHistory({
        address: VALID_HISTORY.address,
        points: [{ score: 720, recordedAt: 'not-a-date' }],
      })
    ).toThrow(ApiResponseShapeError)
  })
})

describe('validateActivityList', () => {
  it('accepts an empty list and valid activity items with optional fields', () => {
    expect(validateActivityList({ items: [] })).toEqual({ items: [] })
    const payload = {
      items: [
        {
          ...VALID_ACTIVITY,
          amountUsdc: 50.25,
          status: 'in-review' as const,
          evidenceHash: 'abc123',
          evidenceFile: {
            name: 'proof.pdf',
            size: 1024,
            type: 'application/pdf',
            lastModified: 1780000000000,
          },
        },
      ],
      nextCursor: 'cursor-2',
    }
    expect(validateActivityList(payload)).toEqual(payload)
  })

  it('rejects malformed lists, missing fields, and wrong types', () => {
    expect(() => validateActivityList(null)).toThrow(ApiResponseShapeError)
    expect(() => validateActivityList({ items: 'bad' })).toThrow(ApiResponseShapeError)
    for (const field of [
      'id',
      'timestamp',
      'title',
      'description',
      'actor',
      'statusLabel',
      'tone',
      'meta',
    ] as const) {
      const malformed: Record<string, unknown> = { ...VALID_ACTIVITY }
      delete malformed[field]
      expect(() => validateActivityList({ items: [malformed] })).toThrow(ApiResponseShapeError)
    }
    const invalidCases: Array<Record<string, unknown>> = [
      { ...VALID_ACTIVITY, tone: 'danger' },
      { ...VALID_ACTIVITY, status: 'unknown' },
      { ...VALID_ACTIVITY, amountUsdc: '50.00' },
      { ...VALID_ACTIVITY, amountUsdc: -5 },
      { ...VALID_ACTIVITY, amountUsdc: 12.345 },
      { ...VALID_ACTIVITY, evidenceFile: 'proof.pdf' },
      {
        ...VALID_ACTIVITY,
        evidenceFile: { name: 'proof.pdf', size: -1, type: 'application/pdf', lastModified: 0 },
      },
    ]
    for (const item of invalidCases) {
      expect(() => validateActivityList({ items: [item] })).toThrow(ApiResponseShapeError)
    }
    expect(() => validateActivityList({ items: [], nextCursor: '   ' })).toThrow(
      ApiResponseShapeError
    )
  })
})
