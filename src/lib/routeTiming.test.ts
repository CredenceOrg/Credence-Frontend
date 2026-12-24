// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

const reportMock = vi.hoisted(() => ({
  reportPerformanceMeasurements: vi.fn().mockResolvedValue(true),
  warnPerformanceBudget: vi.fn(),
}))

vi.mock('./errorReporting', () => ({
  reportPerformanceMeasurements: reportMock.reportPerformanceMeasurements,
  warnPerformanceBudget: reportMock.warnPerformanceBudget,
}))

import {
  resolveRoutePattern,
  markRouteNavigationStart,
  measureRouteTransition,
  resetRouteTiming,
} from './routeTiming'

const WALLET = `G${'A'.repeat(55)}`

beforeEach(() => {
  resetRouteTiming()
  reportMock.reportPerformanceMeasurements.mockClear()
  reportMock.warnPerformanceBudget.mockClear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('resolveRoutePattern', () => {
  it('preserves static route patterns', () => {
    expect(resolveRoutePattern('/')).toBe('/')
    expect(resolveRoutePattern('/dashboard')).toBe('/dashboard')
    expect(resolveRoutePattern('/bond/new')).toBe('/bond/new')
    expect(resolveRoutePattern('/trust/summary')).toBe('/trust/summary')
    expect(resolveRoutePattern('/settings/')).toBe('/settings')
  })

  it('replaces concrete bond IDs and wallet addresses with route patterns', () => {
    expect(resolveRoutePattern('/bond/bond-98765')).toBe('/bond/:id')
    expect(resolveRoutePattern(`/trust/${WALLET}`)).toBe('/trust/:address')
    expect(resolveRoutePattern(`/trust/${WALLET}?tab=history#top`)).toBe('/trust/:address')
  })

  it('falls back to /* for unknown or empty paths', () => {
    expect(resolveRoutePattern('/unknown/path/123')).toBe('/*')
    expect(resolveRoutePattern('')).toBe('/*')
    expect(resolveRoutePattern(null)).toBe('/*')
  })
})

describe('route transition measurement', () => {
  it('measures elapsed time and reports only the route pattern', () => {
    let now = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => now)

    const pattern = markRouteNavigationStart(`/bond/secret-bond-42`)
    expect(pattern).toBe('/bond/:id')

    now = 1245
    const duration = measureRouteTransition('/bond/secret-bond-42')

    expect(duration).toBe(245)
    expect(reportMock.reportPerformanceMeasurements).toHaveBeenCalledTimes(1)
    expect(reportMock.reportPerformanceMeasurements).toHaveBeenCalledWith(
      'route-change',
      {
        'route.transition': { value: 245, unit: 'millisecond' },
      },
      { route: '/bond/:id' }
    )
    expect(reportMock.warnPerformanceBudget).not.toHaveBeenCalled()
  })

  it('emits a budget warning when transition exceeds 1000ms', () => {
    let now = 500
    vi.spyOn(performance, 'now').mockImplementation(() => now)

    markRouteNavigationStart(`/trust/${WALLET}`)
    now = 1850
    const duration = measureRouteTransition(`/trust/${WALLET}`)

    expect(duration).toBe(1350)
    expect(reportMock.warnPerformanceBudget).toHaveBeenCalledWith('routeChange', 1350, 1000, {
      route: '/trust/:address',
    })
  })

  it('returns null if measureRouteTransition is called without a pending start', () => {
    expect(measureRouteTransition('/dashboard')).toBeNull()
    expect(reportMock.reportPerformanceMeasurements).not.toHaveBeenCalled()
  })
})
