import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from './config'
import { formatRelativeTimestamp, useRelativeTime } from './useRelativeTime'

describe('formatRelativeTimestamp', () => {
  const baseNow = new Date('2026-03-15T12:00:00Z').getTime()

  it('selects appropriate units for seconds, minutes, hours, and days', () => {
    expect(formatRelativeTimestamp(baseNow - 20_000, 'en-US', baseNow)).toBe('20 seconds ago')
    expect(formatRelativeTimestamp(baseNow - 5 * 60_000, 'en-US', baseNow)).toBe('5 minutes ago')
    expect(formatRelativeTimestamp(baseNow - 3 * 3_600_000, 'en-US', baseNow)).toBe('3 hours ago')
    expect(formatRelativeTimestamp(baseNow - 2 * 86_400_000, 'en-US', baseNow)).toBe('2 days ago')
  })

  it('formats in Spanish when locale is es-ES', () => {
    expect(formatRelativeTimestamp(baseNow - 5 * 60_000, 'es-ES', baseNow).toLowerCase()).toContain(
      'hace 5 minutos'
    )
  })

  it('returns empty string for invalid timestamps', () => {
    expect(formatRelativeTimestamp('not-a-date', 'en-US', baseNow)).toBe('')
  })
})

describe('useRelativeTime', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-03-15T12:00:00Z'))
  })

  afterEach(async () => {
    vi.useRealTimers()
    await act(async () => {
      await i18n.changeLanguage('en')
    })
  })

  it('updates automatically on the shared 30s ticker', () => {
    const timestamp = new Date('2026-03-15T11:59:00Z').toISOString()
    const { result } = renderHook(() => useRelativeTime(timestamp))

    expect(result.current).toBe('1 minute ago')

    act(() => {
      vi.advanceTimersByTime(60_000)
    })

    expect(result.current).toBe('2 minutes ago')
  })

  it('updates immediately when the active language changes to Spanish', async () => {
    const timestamp = new Date('2026-03-15T11:55:00Z').toISOString()
    const { result } = renderHook(() => useRelativeTime(timestamp))

    expect(result.current).toBe('5 minutes ago')

    await act(async () => {
      await i18n.changeLanguage('es')
    })

    expect(result.current.toLowerCase()).toContain('hace 5 minutos')
  })

  it('returns empty string when timestamp is null or undefined', () => {
    const { result } = renderHook(() => useRelativeTime(null))
    expect(result.current).toBe('')
  })
})
