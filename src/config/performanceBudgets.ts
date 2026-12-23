/**
 * Core Web Vitals and SPA route-transition performance budgets.
 *
 * Thresholds follow Google's "Good" Core Web Vitals recommendations and a 1 s
 * budget for client-side route transitions (including lazy chunk resolution and
 * `RouteAnnouncer` completion).
 *
 * Exceeding a budget in development logs a warning breadcrumb via
 * `errorReporting.ts` so regressions are surfaced during local development
 * before they reach production.
 */

export type PerformanceMetricName = 'LCP' | 'INP' | 'CLS' | 'TTFB' | 'routeChange'

export type PerformanceMetricUnit = 'millisecond' | 'none'

export const PERFORMANCE_BUDGETS: Readonly<Record<PerformanceMetricName, number>> = {
  /** Largest Contentful Paint (ms). */
  LCP: 2500,
  /** Interaction to Next Paint (ms). */
  INP: 200,
  /** Cumulative Layout Shift (unitless session-window score). */
  CLS: 0.1,
  /** Time to First Byte (ms). */
  TTFB: 800,
  /** SPA route change from location change to RouteAnnouncer fire (ms). */
  routeChange: 1000,
} as const

export const PERFORMANCE_METRIC_UNITS: Readonly<
  Record<PerformanceMetricName, PerformanceMetricUnit>
> = {
  LCP: 'millisecond',
  INP: 'millisecond',
  CLS: 'none',
  TTFB: 'millisecond',
  routeChange: 'millisecond',
} as const

/**
 * Returns true when `value` strictly exceeds the configured budget for
 * `metric`.
 */
export function isOverPerformanceBudget(metric: PerformanceMetricName, value: number): boolean {
  if (!Number.isFinite(value)) return false
  return value > PERFORMANCE_BUDGETS[metric]
}
