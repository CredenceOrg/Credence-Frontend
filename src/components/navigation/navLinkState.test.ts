import { describe, expect, it } from 'vitest'
import { isWalletRequired } from './navLinkState'

describe('isWalletRequired', () => {
  it.each([
    '/dashboard',
    '/bond',
    '/bond/new',
    '/bond/123',
    '/attestations',
    '/transactions',
    '/settings',
    '/dashboard?tab=activity',
    '/bond/42#details',
  ])('returns true for private route %s', (path) => {
    expect(isWalletRequired(path)).toBe(true)
  })

  it.each(['/', '/trust', '/trust/summary', '/signin', '/unknown'])(
    'returns false for public or non-private route %s',
    (path) => {
      expect(isWalletRequired(path)).toBe(false)
    }
  )
})
