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

import { initWebVitals } from './webVitals'

type ObserverCallback = (list: { getEntries: () => PerformanceEntry[] }) => void

interface MockObserverRecord {
  type: string
  callback: ObserverCallback
  disconnect: ReturnType<typeof vi.fn>
}

let observerRecords: MockObserverRecord[] = []
const originalPerformanceObserver = globalThis.PerformanceObserver

function installMockPerformanceObserver() {
  observerRecords = []
  class MockPerformanceObserver {
    private callback: ObserverCallback
    public disconnect = vi.fn()

    constructor(callback: ObserverCallback) {
      this.callback = callback
    }

    observe(options: { type?: string }) {
      if (options.type) {
        observerRecords.push({
          type: options.type,
          callback: this.callback,
          disconnect: this.disconnect,
        })
      }
    }
  }

  Object.defineProperty(globalThis, 'PerformanceObserver', {
    configurable: true,
    writable: true,
    value: MockPerformanceObserver,
  })
}

function emitEntries(type: string, entries: Record<string, unknown>[]) {
  for (const record of observerRecords) {
    if (record.type === type) {
      record.callback({
        getEntries: () => entries as unknown as PerformanceEntry[],
      })
    }
  }
}

function setVisibilityState(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: state,
  })
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
  reportMock.reportPerformanceMeasurements.mockClear()
  reportMock.warnPerformanceBudget.mockClear()
  installMockPerformanceObserver()
  window.history.replaceState({}, '', '/dashboard')
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: 'visible',
  })
})

afterEach(() => {
  Object.defineProperty(globalThis, 'PerformanceObserver', {
    configurable: true,
    writable: true,
    value: originalPerformanceObserver,
  })
})

describe('initWebVitals', () => {
  it('collects LCP, INP, CLS (session-windowed), and TTFB and reports once on hidden', () => {
    const cleanup = initWebVitals()

    // LCP: takes the latest entry startTime
    emitEntries('largest-contentful-paint', [{ startTime: 1200 }, { startTime: 1850 }])

    // INP: ignores entries without interactionId, takes worst interaction duration
    emitEntries('event', [
      { interactionId: 0, duration: 500 },
      { interactionId: 1, duration: 64 },
      { interactionId: 2, duration: 148 },
    ])

    // CLS: ignores hadRecentInput, groups into session windows (1s gap / 5s max)
    emitEntries('layout-shift', [
      { startTime: 100, value: 0.02, hadRecentInput: false },
      { startTime: 300, value: 0.03, hadRecentInput: false },
      { startTime: 500, value: 0.5, hadRecentInput: true }, // ignored
      // New session window (>1000ms gap)
      { startTime: 2500, value: 0.01, hadRecentInput: false },
    ])

    // TTFB: responseStart - requestStart
    emitEntries('navigation', [{ requestStart: 50, responseStart: 320 }])

    // Not reported while visible
    expect(reportMock.reportPerformanceMeasurements).not.toHaveBeenCalled()

    // Transition to hidden flushes once
    setVisibilityState('hidden')
    expect(reportMock.reportPerformanceMeasurements).toHaveBeenCalledTimes(1)

    const [name, measurements, attributes] = reportMock.reportPerformanceMeasurements.mock.calls[0]
    expect(name).toBe('web-vitals')
    expect(measurements).toEqual({
      lcp: { value: 1850, unit: 'millisecond' },
      inp: { value: 148, unit: 'millisecond' },
      cls: { value: 0.05, unit: 'none' },
      ttfb: { value: 270, unit: 'millisecond' },
    })
    expect(attributes).toEqual({ route: '/dashboard' })

    // Subsequent hidden transitions do not send a second payload
    setVisibilityState('visible')
    setVisibilityState('hidden')
    expect(reportMock.reportPerformanceMeasurements).toHaveBeenCalledTimes(1)

    // Observers were disconnected on flush
    for (const rec of observerRecords) {
      expect(rec.disconnect).toHaveBeenCalled()
    }

    cleanup()
  })

  it('triggers budget warnings when metrics exceed PERFORMANCE_BUDGETS', () => {
    const cleanup = initWebVitals()

    emitEntries('largest-contentful-paint', [{ startTime: 3200 }])
    emitEntries('event', [{ interactionId: 1, duration: 260 }])
    emitEntries('layout-shift', [{ startTime: 100, value: 0.25, hadRecentInput: false }])
    emitEntries('navigation', [{ requestStart: 10, responseStart: 1200 }])

    setVisibilityState('hidden')

    expect(reportMock.warnPerformanceBudget).toHaveBeenCalledTimes(4)
    expect(reportMock.warnPerformanceBudget).toHaveBeenCalledWith('LCP', 3200, 2500, {
      route: '/dashboard',
    })
    expect(reportMock.warnPerformanceBudget).toHaveBeenCalledWith('INP', 260, 200, {
      route: '/dashboard',
    })
    expect(reportMock.warnPerformanceBudget).toHaveBeenCalledWith('CLS', 0.25, 0.1, {
      route: '/dashboard',
    })
    expect(reportMock.warnPerformanceBudget).toHaveBeenCalledWith('TTFB', 1190, 800, {
      route: '/dashboard',
    })

    cleanup()
  })

  it('normalizes parameterized routes so concrete IDs and addresses are never reported', () => {
    window.history.replaceState({}, '', `/trust/G${'A'.repeat(55)}`)
    const cleanup = initWebVitals()

    emitEntries('largest-contentful-paint', [{ startTime: 900 }])
    setVisibilityState('hidden')

    const [, , attributes] = reportMock.reportPerformanceMeasurements.mock.calls[0]
    expect(attributes).toEqual({ route: '/trust/:address' })

    cleanup()
  })

  it('does not report when no metrics were observed', () => {
    const cleanup = initWebVitals()
    setVisibilityState('hidden')
    expect(reportMock.reportPerformanceMeasurements).not.toHaveBeenCalled()
    cleanup()
  })
})
