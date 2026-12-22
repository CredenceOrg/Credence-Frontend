import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import i18n from '../i18n/config'
import { useLocale } from './useLocale'

const STORAGE_KEY = 'credence:locale'

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(async () => {
  window.localStorage.clear()
  await i18n.changeLanguage('en')
  i18n.removeResourceBundle('en-XA', 'translation')
  i18n.removeResourceBundle('ar-XB', 'translation')
  document.documentElement.dir = ''
})

describe('useLocale with development pseudo-locales', () => {
  it('restores ar-XB from localStorage and sets document dir to rtl', async () => {
    window.localStorage.setItem(STORAGE_KEY, 'ar-XB')

    const { result } = renderHook(() => useLocale())

    expect(result.current.locale).toBe('ar-XB')
    await waitFor(() => {
      expect(document.documentElement.dir).toBe('rtl')
    })
    expect(document.documentElement.lang).toBe('ar-XB')
  })

  it('restores en-XA from localStorage and keeps document dir ltr', async () => {
    window.localStorage.setItem(STORAGE_KEY, 'en-XA')

    const { result } = renderHook(() => useLocale())

    expect(result.current.locale).toBe('en-XA')
    await waitFor(() => {
      expect(document.documentElement.lang).toBe('en-XA')
    })
    expect(document.documentElement.dir).toBe('ltr')
  })
})
