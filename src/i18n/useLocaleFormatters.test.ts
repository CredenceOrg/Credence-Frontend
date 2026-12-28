import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import i18n from './config'
import { resolveIntlLocale, useLocaleFormatters } from './useLocaleFormatters'

describe('resolveIntlLocale', () => {
  it('maps en to en-US and es to es-ES', () => {
    expect(resolveIntlLocale('en')).toBe('en-US')
    expect(resolveIntlLocale('es')).toBe('es-ES')
  })

  it('falls back to en-US for empty or invalid locales', () => {
    expect(resolveIntlLocale('')).toBe('en-US')
    expect(resolveIntlLocale(undefined)).toBe('en-US')
    expect(resolveIntlLocale('not-a-valid-locale-12345')).toBe('en-US')
  })
})

describe('useLocaleFormatters', () => {
  afterEach(async () => {
    await act(async () => {
      await i18n.changeLanguage('en')
    })
  })

  it('formats dates, times, dateTimes, and relative times in English by default', () => {
    const { result } = renderHook(() => useLocaleFormatters())

    expect(result.current.locale).toBe('en-US')
    expect(result.current.date('2026-03-15T00:00:00Z', 'long')).toBe('March 15, 2026')
    expect(result.current.time('2026-03-15T14:30:00Z', '24h')).toBe('14:30:00')
    expect(result.current.dateTime('2026-03-15T14:30:00Z', { timeZone: 'UTC' })).toContain('2026')
    expect(result.current.relative(-2, 'minute')).toMatch(/2 minutes ago/i)
  })

  it('re-renders and switches to Spanish formatting when i18n.changeLanguage("es") is called', async () => {
    const { result } = renderHook(() => useLocaleFormatters())

    expect(result.current.date('2026-03-15T00:00:00Z', 'long')).toBe('March 15, 2026')

    await act(async () => {
      await i18n.changeLanguage('es')
    })

    expect(result.current.locale).toBe('es-ES')
    expect(result.current.date('2026-03-15T00:00:00Z', 'long').toLowerCase()).toContain('marzo')
    expect(result.current.relative(-2, 'minute').toLowerCase()).toContain('hace 2 minutos')
  })

  it('returns "Invalid Date" for invalid dateTime input', () => {
    const { result } = renderHook(() => useLocaleFormatters())
    expect(result.current.dateTime('not-a-date')).toBe('Invalid Date')
  })
})
