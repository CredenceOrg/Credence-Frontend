/**
 * routeTiming.ts
 *
 * Measures client-side SPA route transitions from router location change until
 * the lazy route component resolves and `RouteAnnouncer` fires.
 *
 * Privacy guarantee: only the normalized route pattern (e.g. `/bond/:id`,
 * `/trust/:address`, `/dashboard`) is attached to telemetry — never concrete
 * wallet addresses, contract addresses, or bond IDs. All attributes are also
 * passed through `scrubTelemetryPII` as defense in depth.
 */
import {
  PERFORMANCE_BUDGETS,
  PERFORMANCE_METRIC_UNITS,
  isOverPerformanceBudget,
} from '../config/performanceBudgets'
import { reportPerformanceMeasurements, warnPerformanceBudget } from './errorReporting'
import { scrubTelemetryPII } from './piiScrub'

/**
 * Known route patterns matching `src/App.tsx`.
 * Order matters: static paths are checked before parameterized patterns.
 */
const STATIC_ROUTE_PATTERNS = new Set([
  '/',
  '/dashboard',
  '/bond',
  '/bond/new',
  '/trust',
  '/trust/summary',
  '/attestations',
  '/transactions',
  '/settings',
  '/signin',
  '/test-amount-input',
  '/dev/toasts',
])

const PARAMETERIZED_ROUTE_PATTERNS = ['/bond/:id', '/trust/:address'] as const

/**
 * Normalize a concrete pathname into a privacy-safe route pattern.
 * Concrete IDs and Stellar/hex addresses are never returned.
 */
export function resolveRoutePattern(pathname: string | null | undefined): string {
  if (typeof pathname !== 'string' || !pathname.trim()) {
    return '/*'
  }

  const withoutQuery = pathname.split(/[?#]/)[0] ?? ''
  const collapsed = withoutQuery.replace(/\/+/g, '/')
  const normalized = collapsed.length > 1 ? collapsed.replace(/\/+$/, '') : collapsed

  if (STATIC_ROUTE_PATTERNS.has(normalized)) {
    return normalized
  }

  const pathSegments = normalized.split('/')
  for (const pattern of PARAMETERIZED_ROUTE_PATTERNS) {
    const patternSegments = pattern.split('/')
    if (
      patternSegments.length === pathSegments.length &&
      patternSegments.every(
        (segment, index) => segment.startsWith(':') || segment === pathSegments[index]
      )
    ) {
      return pattern
    }
  }

  return '/*'
}

interface PendingNavigation {
  pattern: string
  startTime: number
}

let pendingNavigation: PendingNavigation | null = null

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now()
  }
  return Date.now()
}

/**
 * Record the start of a client-side route navigation.
 */
export function markRouteNavigationStart(pathname: string): string {
  const pattern = scrubTelemetryPII(resolveRoutePattern(pathname))
  pendingNavigation = {
    pattern,
    startTime: nowMs(),
  }

  try {
    if (typeof performance !== 'undefined' && typeof performance.mark === 'function') {
      performance.mark('credence:route-nav-start')
    }
  } catch {
    // Ignore Performance API errors in restricted environments.
  }

  return pattern
}

/**
 * Complete the active route navigation measurement when `RouteAnnouncer` fires,
 * check against `PERFORMANCE_BUDGETS.routeChange`, and forward the timing to
 * Sentry (subject to `SENTRY_CONFIG.enabled` and `tracesSampleRate`).
 */
export function measureRouteTransition(pathname: string): number | null {
  if (!pendingNavigation) return null

  const pattern = scrubTelemetryPII(resolveRoutePattern(pathname))
  const duration = Math.max(0, nowMs() - pendingNavigation.startTime)
  pendingNavigation = null

  try {
    if (
      typeof performance !== 'undefined' &&
      typeof performance.mark === 'function' &&
      typeof performance.measure === 'function'
    ) {
      performance.mark('credence:route-nav-end')
      performance.measure(
        'credence:route-transition',
        'credence:route-nav-start',
        'credence:route-nav-end'
      )
    }
  } catch {
    // Ignore Performance API errors.
  }

  if (isOverPerformanceBudget('routeChange', duration)) {
    warnPerformanceBudget('routeChange', duration, PERFORMANCE_BUDGETS.routeChange, {
      route: pattern,
    })
  }

  void reportPerformanceMeasurements(
    'route-change',
    {
      'route.transition': {
        value: duration,
        unit: PERFORMANCE_METRIC_UNITS.routeChange,
      },
    },
    { route: pattern }
  )

  return duration
}

/**
 * Reset in-memory navigation state (intended for unit tests).
 */
export function resetRouteTiming(): void {
  pendingNavigation = null
}
