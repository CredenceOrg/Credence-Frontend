import { afterEach, describe, expect, it } from 'vitest'
import i18n, {
  isPseudoLocale,
  isSupportedLocale,
  loadLocale,
  PSEUDO_LOCALES,
  SUPPORTED_LOCALES,
} from './config'

afterEach(async () => {
  await i18n.changeLanguage('en')
  i18n.removeResourceBundle('en-XA', 'translation')
  i18n.removeResourceBundle('ar-XB', 'translation')
})

describe('development pseudo-locales', () => {
  it('exposes pseudo codes in SUPPORTED_LOCALES during development', () => {
    // Vitest runs with import.meta.env.DEV === true.
    expect(SUPPORTED_LOCALES).toContain('en')
    expect(SUPPORTED_LOCALES).toContain('es')
    expect(SUPPORTED_LOCALES).toContain('en-XA')
    expect(SUPPORTED_LOCALES).toContain('ar-XB')
    expect(PSEUDO_LOCALES).toEqual(['en-XA', 'ar-XB'])
    expect(isSupportedLocale('en-XA')).toBe(true)
    expect(isSupportedLocale('ar-XB')).toBe(true)
    expect(isPseudoLocale('en-XA')).toBe(true)
    expect(isPseudoLocale('es')).toBe(false)
  })

  it('registers generated bundles in loadLocale', async () => {
    await loadLocale('en-XA')
    await loadLocale('ar-XB')

    expect(i18n.hasResourceBundle('en-XA', 'translation')).toBe(true)
    expect(i18n.hasResourceBundle('ar-XB', 'translation')).toBe(true)
    expect(i18n.getResource('en-XA', 'translation', 'nav.home')).not.toBe('Home')
  })

  it('sets document dir to ltr for en-XA and rtl for ar-XB', async () => {
    await loadLocale('en-XA')
    await i18n.changeLanguage('en-XA')
    expect(document.documentElement.lang).toBe('en-XA')
    expect(document.documentElement.dir).toBe('ltr')

    await loadLocale('ar-XB')
    await i18n.changeLanguage('ar-XB')
    expect(document.documentElement.lang).toBe('ar-XB')
    expect(document.documentElement.dir).toBe('rtl')

    await i18n.changeLanguage('en')
    expect(document.documentElement.dir).toBe('ltr')
  })
})
