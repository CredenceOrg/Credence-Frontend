/**
 * webVitals.ts
 *
 * Lazily loaded Core Web Vitals collector using native `PerformanceObserver`
 * APIs (zero external dependencies):
 *  - LCP  (`largest-contentful-paint`)
 *  - INP  (`event` interaction durations)
 *  - CLS  (`layout-shift` with standard 1 s gap / 5 s max session windows)
 *  - TTFB (`navigation` timing)
 *
 * Collected metrics are flushed once per page load when the document
 * transitions to `hidden` (`visibilitychange`), scrubbed of PII, and forwarded
 * to Sentry via `reportPerformanceMeasurements` (respecting `SENTRY_CONFIG.enabled`
 * and `SENTRY_CONFIG.tracesSampleRate`).
 */
import {
  PERFORMANCE_BUDGETS,
  PERFORMANCE_METRIC_UNITS,
  isOverPerformanceBudget,
  type PerformanceMetricName,
} from '../config/performanceBudgets'
import {
  reportPerformanceMeasurements,
  warnPerformanceBudget,
  type PerformanceMeasurement,
} from './errorReporting'
import { resolveRoutePattern } from './routeTiming'

export interface WebVitalsSnapshot {
  LCP?: number
  INP?: number
  CLS?: number
  TTFB?: number
}

interface LayoutShiftEntry extends PerformanceEntry {
  value: number
  hadRecentInput: boolean
}

interface EventTimingEntry extends PerformanceEntry {
  interactionId?: number
}

interface NavigationTimingEntry extends PerformanceEntry {
  responseStart: number
  requestStart: number
}

const CLS_SESSION_GAP_MS = 1000
const CLS_SESSION_MAX_DURATION_MS = 5000

/**
 * Start observing Core Web Vitals for the current page load.
 *
 * Returns a cleanup function that disconnects all observers and removes the
 * `visibilitychange` listener. Safe to call in environments without
 * `PerformanceObserver` (no-op).
 */
export function initWebVitals(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {}
  }

  if (typeof PerformanceObserver === 'undefined') {
    return () => {}
  }

  const metrics: WebVitalsSnapshot = {}
  const observers: PerformanceObserver[] = []
  let reported = false

  // Session-window state for CLS
  let clsSessionValue = 0
  let clsSessionStart = 0
  let clsSessionLast = 0
  let clsMaxSession = 0

  const observe = (
    type: string,
    onEntries: (entries: PerformanceEntryList) => void,
    extraOptions?: Record<string, unknown>
  ): void => {
    try {
      const observer = new PerformanceObserver((list) => {
        onEntries(list.getEntries())
      })
      observer.observe({ type, buffered: true, ...extraOptions } as PerformanceObserverInit)
      observers.push(observer)
    } catch {
      // Unsupported entry type in this browser — skip gracefully.
    }
  }

  // 1. LCP
  observe('largest-contentful-paint', (entries) => {
    const last = entries[entries.length - 1]
    if (last && Number.isFinite(last.startTime)) {
      metrics.LCP = last.startTime
    }
  })

  // 2. INP (worst interaction duration from event timing entries)
  observe(
    'event',
    (entries) => {
      for (const raw of entries) {
        const entry = raw as EventTimingEntry
        if (
          typeof entry.interactionId === 'number' &&
          entry.interactionId > 0 &&
          Number.isFinite(entry.duration)
        ) {
          metrics.INP = Math.max(metrics.INP ?? 0, entry.duration)
        }
      }
    },
    { durationThreshold: 40 }
  )

  // 3. CLS (session-windowed layout shifts, ignoring recent user input)
  observe('layout-shift', (entries) => {
    for (const raw of entries) {
      const entry = raw as LayoutShiftEntry
      if (entry.hadRecentInput || !Number.isFinite(entry.value)) continue

      const startTime = entry.startTime
      const withinGap = startTime - clsSessionLast <= CLS_SESSION_GAP_MS
      const withinWindow = startTime - clsSessionStart <= CLS_SESSION_MAX_DURATION_MS

      if (clsSessionValue > 0 && withinGap && withinWindow) {
        clsSessionValue += entry.value
        clsSessionLast = startTime
      } else {
        clsSessionValue = entry.value
        clsSessionStart = startTime
        clsSessionLast = startTime
      }

      if (clsSessionValue > clsMaxSession) {
        clsMaxSession = clsSessionValue
        metrics.CLS = Number(clsMaxSession.toFixed(4))
      }
    }
  })

  // 4. TTFB (from navigation timing)
  observe('navigation', (entries) => {
    const nav = entries[0] as NavigationTimingEntry | undefined
    if (!nav || !Number.isFinite(nav.responseStart)) return
    const ttfb = Math.max(0, nav.responseStart - (nav.requestStart || 0))
    metrics.TTFB = ttfb
  })

  const disconnectAll = (): void => {
    for (const observer of observers) {
      try {
        observer.disconnect()
      } catch {
        // Ignore observer disconnect errors.
      }
    }
    observers.length = 0
  }

  const flush = (): void => {
    if (reported) return
    reported = true
    disconnectAll()
    document.removeEventListener('visibilitychange', handleVisibilityChange)

    const measurements: Record<string, PerformanceMeasurement> = {}
    const route = resolveRoutePattern(window.location?.pathname ?? '/')

    const metricKeys: (keyof WebVitalsSnapshot)[] = ['LCP', 'INP', 'CLS', 'TTFB']
    for (const key of metricKeys) {
      const value = metrics[key]
      if (typeof value !== 'number' || !Number.isFinite(value)) continue

      const metricName: PerformanceMetricName = key
      measurements[key.toLowerCase()] = {
        value,
        unit: PERFORMANCE_METRIC_UNITS[metricName],
      }

      if (isOverPerformanceBudget(metricName, value)) {
        warnPerformanceBudget(metricName, value, PERFORMANCE_BUDGETS[metricName], { route })
      }
    }

    if (Object.keys(measurements).length === 0) return

    void reportPerformanceMeasurements('web-vitals', measurements, { route })
  }

  const handleVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') {
      flush()
    }
  }

  document.addEventListener('visibilitychange', handleVisibilityChange)

  return () => {
    disconnectAll()
    document.removeEventListener('visibilitychange', handleVisibilityChange)
  }
}
