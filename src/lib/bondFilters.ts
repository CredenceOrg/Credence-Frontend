import type { Bond } from '../api/types'

/** `matured` is derived from `maturesAt`; every other value is an API status. */
export const BOND_STATUS_FILTERS = [
  'all',
  'active',
  'pending',
  'matured',
  'settled',
  'slashed',
  'cancelled',
] as const
export const BOND_SORTS = ['created', 'matures', 'amount'] as const

export type BondStatusFilter = (typeof BOND_STATUS_FILTERS)[number]
export type BondSort = (typeof BOND_SORTS)[number]
export interface BondFilters {
  status: BondStatusFilter
  sort: BondSort
}

export const DEFAULT_BOND_FILTERS: BondFilters = { status: 'all', sort: 'created' }

/** Unknown URL values fall back to the defaults. */
export function parseBondFilters(params: URLSearchParams): BondFilters {
  const status = params.get('status')
  const sort = params.get('sort')
  return {
    status: BOND_STATUS_FILTERS.find((value) => value === status) ?? DEFAULT_BOND_FILTERS.status,
    sort: BOND_SORTS.find((value) => value === sort) ?? DEFAULT_BOND_FILTERS.sort,
  }
}

/** Omit defaults and retain query parameters owned by other features. */
export function serializeBondFilters(
  filters: BondFilters,
  current = new URLSearchParams()
): URLSearchParams {
  const next = new URLSearchParams(current)
  for (const key of ['status', 'sort'] as const) {
    next.delete(key)
    if (filters[key] !== DEFAULT_BOND_FILTERS[key]) next.set(key, filters[key])
  }
  return next
}

/** A bond that is still open although its lock has expired. */
function isMatured(bond: Bond, now: number): boolean {
  return (
    (bond.status === 'active' || bond.status === 'pending') &&
    bond.maturesAt !== undefined &&
    Date.parse(bond.maturesAt) <= now
  )
}

/** Missing or unparsable dates use `fallback` so those rows sort last. */
function toTime(value: string | undefined, fallback: number): number {
  const time = value ? Date.parse(value) : NaN
  return Number.isNaN(time) ? fallback : time
}

const COMPARATORS: Record<BondSort, (a: Bond, b: Bond) => number> = {
  // Newest first
  created: (a, b) => toTime(b.createdAt, 0) - toTime(a.createdAt, 0),
  // Soonest unlock first; bonds without a lock last
  matures: (a, b) =>
    toTime(a.maturesAt, Number.MAX_SAFE_INTEGER) - toTime(b.maturesAt, Number.MAX_SAFE_INTEGER),
  // Largest first
  amount: (a, b) => Number(b.amount) - Number(a.amount),
}

export function applyBondFilters(
  bonds: readonly Bond[],
  { status, sort }: BondFilters,
  now = Date.now()
): Bond[] {
  return bonds
    .filter((bond) => {
      if (status === 'all') return true
      return status === 'matured' ? isMatured(bond, now) : bond.status === status
    })
    .sort(COMPARATORS[sort])
}
