import { useEffect, useMemo, useState } from 'react'
import i18n from './config'
import {
  DEFAULT_LOCALE,
  formatDate,
  formatRelativeTime,
  formatTime,
  getValidLocale,
} from '../lib/format'

const LANGUAGE_LOCALE_MAP: Record<string, string> = {
  en: 'en-US',
  es: 'es-ES',
}

/**
 * Maps an i18next language code (e.g. "en", "es", "es-MX") to a validated
 * BCP 47 locale tag suitable for Intl formatters.
 */
export function resolveIntlLocale(language?: string): string {
  if (!language) return DEFAULT_LOCALE
  const normalized = language.trim()
  if (LANGUAGE_LOCALE_MAP[normalized]) {
    return getValidLocale(LANGUAGE_LOCALE_MAP[normalized])
  }
  const base = normalized.split('-')[0]
  if (LANGUAGE_LOCALE_MAP[base] && normalized === base) {
    return getValidLocale(LANGUAGE_LOCALE_MAP[base])
  }
  return getValidLocale(normalized)
}

export interface LocaleFormatters {
  locale: string
  date: (
    dateInput: Date | string | number,
    formatStyle?: 'short' | 'medium' | 'long',
    timeZone?: string
  ) => string
  time: (
    dateInput: Date | string | number,
    style?: '12h' | '24h',
    timeZone?: string
  ) => string
  dateTime: (
    dateInput: Date | string | number,
    options?: Intl.DateTimeFormatOptions
  ) => string
  relative: (
    value: number,
    unit: Intl.RelativeTimeFormatUnit,
    options?: Intl.RelativeTimeFormatOptions
  ) => string
}

/**
 * React hook that binds `src/lib/format.ts` date, time, dateTime, and relative
 * time formatters to the active i18next language and updates automatically on
 * `languageChanged`.
 */
export function useLocaleFormatters(): LocaleFormatters {
  const [language, setLanguage] = useState<string>(() => i18n.language || 'en')

  useEffect(() => {
    const handleLanguageChanged = (lng: string) => {
      setLanguage(lng || 'en')
    }

    i18n.on('languageChanged', handleLanguageChanged)
    // Sync in case language changed between render and effect
    if (i18n.language && i18n.language !== language) {
      setLanguage(i18n.language)
    }
    return () => {
      i18n.off('languageChanged', handleLanguageChanged)
    }
  }, [])

  const locale = resolveIntlLocale(language)

  return useMemo<LocaleFormatters>(() => {
    const date: LocaleFormatters['date'] = (dateInput, formatStyle = 'medium', timeZone = 'UTC') =>
      formatDate(dateInput, formatStyle, locale, timeZone)

    const time: LocaleFormatters['time'] = (dateInput, style = '12h', timeZone = 'UTC') =>
      formatTime(dateInput, style, locale, timeZone)

    const dateTime: LocaleFormatters['dateTime'] = (dateInput, options) => {
      const d = dateInput instanceof Date ? dateInput : new Date(dateInput)
      if (Number.isNaN(d.getTime())) return 'Invalid Date'
      const formatOptions: Intl.DateTimeFormatOptions = {
        dateStyle: 'medium',
        timeStyle: 'short',
        ...options,
      }
      try {
        return new Intl.DateTimeFormat(locale, formatOptions).format(d)
      } catch {
        return new Intl.DateTimeFormat(DEFAULT_LOCALE, formatOptions).format(d)
      }
    }

    const relative: LocaleFormatters['relative'] = (value, unit, options) =>
      formatRelativeTime(value, unit, locale, options)

    return { locale, date, time, dateTime, relative }
  }, [locale])
}
