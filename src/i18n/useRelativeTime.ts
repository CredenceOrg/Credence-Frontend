import { useEffect, useState } from 'react'
import { formatRelativeTime } from '../lib/format'
import { useLocaleFormatters } from './useLocaleFormatters'

const TICK_INTERVAL_MS = 30_000
const SECOND_MS = 1_000
const MINUTE_MS = 60 * SECOND_MS
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS
const MONTH_MS = 30 * DAY_MS
const YEAR_MS = 365 * DAY_MS

type TickListener = () => void

const listeners = new Set<TickListener>()
let tickerId: ReturnType<typeof setInterval> | null = null

function subscribeTicker(listener: TickListener): () => void {
  listeners.add(listener)
  if (tickerId === null) {
    tickerId = setInterval(() => {
      listeners.forEach((cb) => cb())
    }, TICK_INTERVAL_MS)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && tickerId !== null) {
      clearInterval(tickerId)
      tickerId = null
    }
  }
}

/**
 * Formats a timestamp relative to `now` using `Intl.RelativeTimeFormat` via
 * `formatRelativeTime`, automatically selecting the most appropriate unit.
 */
export function formatRelativeTimestamp(
  timestamp: Date | string | number,
  locale: string,
  now: number = Date.now()
): string {
  const targetMs =
    timestamp instanceof Date
      ? timestamp.getTime()
      : typeof timestamp === 'number'
        ? timestamp
        : new Date(timestamp).getTime()

  if (!Number.isFinite(targetMs)) return ''

  const diffMs = targetMs - now
  const absMs = Math.abs(diffMs)

  let value: number
  let unit: Intl.RelativeTimeFormatUnit

  if (absMs < MINUTE_MS) {
    value = Math.trunc(diffMs / SECOND_MS)
    unit = 'second'
  } else if (absMs < HOUR_MS) {
    value = Math.trunc(diffMs / MINUTE_MS)
    unit = 'minute'
  } else if (absMs < DAY_MS) {
    value = Math.trunc(diffMs / HOUR_MS)
    unit = 'hour'
  } else if (absMs < MONTH_MS) {
    value = Math.trunc(diffMs / DAY_MS)
    unit = 'day'
  } else if (absMs < YEAR_MS) {
    value = Math.trunc(diffMs / MONTH_MS)
    unit = 'month'
  } else {
    value = Math.trunc(diffMs / YEAR_MS)
    unit = 'year'
  }

  return formatRelativeTime(value, unit, locale, { numeric: 'auto' })
}

/**
 * React hook that returns a live-updating, locale-aware relative time string
 * for `timestamp`. All active subscribers share a single 30-second interval.
 */
export function useRelativeTime(timestamp: Date | string | number | null | undefined): string {
  const { locale } = useLocaleFormatters()
  const [, setTick] = useState(0)

  useEffect(() => {
    if (timestamp == null) return
    return subscribeTicker(() => {
      setTick((t) => t + 1)
    })
  }, [timestamp])

  if (timestamp == null) return ''
  return formatRelativeTimestamp(timestamp, locale, Date.now())
}
