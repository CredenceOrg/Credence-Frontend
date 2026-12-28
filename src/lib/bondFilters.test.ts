import { describe, expect, it } from 'vitest'
import type { Bond } from '../api/types'
import {
  applyBondFilters,
  DEFAULT_BOND_FILTERS,
  parseBondFilters,
  serializeBondFilters,
} from './bondFilters'

const NOW = Date.parse('2026-06-01T00:00:00Z')

const bond = (id: string, overrides: Partial<Bond> = {}): Bond => ({
  id,
  borrower: 'GA',
  amount: '10',
  asset: 'USDC',
  status: 'active',
  createdAt: '2026-01-01T00:00:00Z',
  ...overrides,
})

const ids = (bonds: Bond[]) => bonds.map(({ id }) => id)

describe('bond filter URL state', () => {
  it('round-trips and keeps unrelated parameters', () => {
    const params = serializeBondFilters(
      { status: 'matured', sort: 'amount' },
      new URLSearchParams('lang=es')
    )
    expect(params.toString()).toBe('lang=es&status=matured&sort=amount')
    expect(parseBondFilters(params)).toEqual({ status: 'matured', sort: 'amount' })
  })

  it('omits defaults and rejects unknown values', () => {
    expect(
      serializeBondFilters(DEFAULT_BOND_FILTERS, new URLSearchParams('sort=amount')).size
    ).toBe(0)
    expect(parseBondFilters(new URLSearchParams('status=nope&sort=toString'))).toEqual(
      DEFAULT_BOND_FILTERS
    )
  })
})

describe('applyBondFilters', () => {
  it('sorts by newest, soonest unlock (undated last) and largest amount', () => {
    const bonds = [
      bond('a', { amount: '9', createdAt: '2026-01-01T00:00:00Z' }),
      bond('b', {
        amount: '100',
        createdAt: '2026-01-03T00:00:00Z',
        maturesAt: '2027-02-01T00:00:00Z',
      }),
      bond('c', {
        amount: '20',
        createdAt: '2026-01-02T00:00:00Z',
        maturesAt: '2027-01-01T00:00:00Z',
      }),
    ]
    const sorted = (sort: 'created' | 'matures' | 'amount') =>
      ids(applyBondFilters(bonds, { status: 'all', sort }, NOW))

    expect(sorted('created')).toEqual(['b', 'c', 'a'])
    expect(sorted('matures')).toEqual(['c', 'b', 'a'])
    expect(sorted('amount')).toEqual(['b', 'c', 'a'])
    expect(ids(bonds)).toEqual(['a', 'b', 'c'])
  })

  it('filters by API status and derives matured from the unlock date', () => {
    const past = '2026-05-01T00:00:00Z'
    const bonds = [
      bond('open', { maturesAt: '2027-01-01T00:00:00Z' }),
      bond('done', { maturesAt: past }),
      bond('undated', { status: 'pending' }),
      bond('settled', { status: 'settled', maturesAt: past }),
    ]
    const filtered = (status: 'active' | 'pending' | 'matured' | 'slashed') =>
      ids(applyBondFilters(bonds, { status, sort: 'created' }, NOW))

    expect(filtered('active')).toEqual(['open', 'done'])
    expect(filtered('pending')).toEqual(['undated'])
    expect(filtered('matured')).toEqual(['done'])
    expect(filtered('slashed')).toEqual([])
  })
})
