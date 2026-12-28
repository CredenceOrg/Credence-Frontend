import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import { DEFAULT_LOCALE_CONFIG, getDefaultLocale } from '../config/i18n'
import en from './locales/en.json'
import { handleLanguageChanged, setPreviousLng } from './localeBreadcrumb'

const defaultLocale = getDefaultLocale()

const STANDARD_LOCALES = ['en', 'es'] as const
export type StandardLocale = (typeof STANDARD_LOCALES)[number]
/** Development-only pseudo-locales: accented/expanded LTR and mirrored RTL. */
export const PSEUDO_LOCALES = import.meta.env.DEV ? (['en-XA', 'ar-XB'] as const) : ([] as const)
export type PseudoLocale = 'en-XA' | 'ar-XB'
export type SupportedLocale = StandardLocale | PseudoLocale

/**
 * Locale codes that ship with this app. Pseudo-locales are selectable in
 * development only and are absent from production builds.
 */
export const SUPPORTED_LOCALES: readonly SupportedLocale[] = import.meta.env.DEV
  ? [...STANDARD_LOCALES, ...PSEUDO_LOCALES]
  : STANDARD_LOCALES

/** True only for the development-only pseudo-locale codes. */
export function isPseudoLocale(value: unknown): value is PseudoLocale {
  return import.meta.env.DEV && (value === 'en-XA' || value === 'ar-XB')
}

/** Narrowing guard used by the settings schema and the hook. */
export function isSupportedLocale(value: unknown): value is SupportedLocale {
  return (SUPPORTED_LOCALES as readonly string[]).includes(value as string)
}

/**
 * Lazily loads a locale bundle and registers it with i18next.
 *
 * The function is idempotent: if the bundle is already loaded it resolves
 * immediately without issuing a second dynamic import. On any failure it
 * logs a warning and falls back silently — the app stays in its current
 * language rather than crashing.
 *
 * The `es` bundle is **not** included in the main chunk; Vite emits it as a
 * separate asset because the import path is dynamic.
 */
export async function loadLocale(locale: SupportedLocale): Promise<void> {
  if (locale === 'en') return // en is bundled synchronously at startup

  if (i18n.hasResourceBundle(locale, 'translation')) return

  try {
    // Pseudo-locales are generated from en.json in development builds only.
    if (import.meta.env.DEV && isPseudoLocale(locale)) {
      const { PSEUDO_LOCALE_OPTIONS, pseudoLocalize } = await import('./pseudoLocale')
      const bundle = pseudoLocalize(en, PSEUDO_LOCALE_OPTIONS[locale])
      i18n.addResourceBundle(locale, 'translation', bundle, true, false)
      return
    }
    const module = await import(`./locales/${locale}.json`)
    i18n.addResourceBundle(locale, 'translation', module.default ?? module, true, false)
  } catch (err) {
    console.warn(`[i18n] Failed to load locale "${locale}", staying on current language.`, err)
  }
}

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      en: { translation: en },
    },
    // Do not hard-pin to 'en' — let LanguageDetector pick up any persisted
    // preference from localStorage, then the useLocale hook will lazy-load
    // the bundle and call i18n.changeLanguage() after mount.
    fallbackLng: defaultLocale || DEFAULT_LOCALE_CONFIG.defaultLocale,
    supportedLngs: [...SUPPORTED_LOCALES],
    // Allow region-tagged variants (e.g. es-MX) to resolve to their base
    // locale (es) instead of falling through to the fallback immediately.
    nonExplicitSupportedLngs: true,
    interpolation: {
      escapeValue: false,
    },
    detection: {
      order: ['localStorage', 'navigator'],
      caches: ['localStorage'],
    },
  })

// If the detector picked a non-English locale that is explicitly supported,
// kick off the bundle load immediately so the translation is ready before
// React mounts. Only trigger for locales we know we can serve (isSupportedLocale)
// and skip 'en' which is already bundled synchronously.
const detectedLanguage = i18n.language
if (detectedLanguage && isSupportedLocale(detectedLanguage) && detectedLanguage !== 'en') {
  void loadLocale(detectedLanguage)
}
i18n.on('languageChanged', (lng) => {
  handleLanguageChanged(lng)
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lng
    document.documentElement.dir = i18n.dir(lng)
  }
})

const initialLanguage = i18n.language || 'en'
setPreviousLng(initialLanguage)
if (typeof document !== 'undefined') {
  document.documentElement.lang = initialLanguage
  document.documentElement.dir = i18n.dir(initialLanguage)
}

export default i18n
