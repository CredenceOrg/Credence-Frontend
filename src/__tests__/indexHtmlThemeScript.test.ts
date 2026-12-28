/**
 * First-paint theme script contract (index.html).
 *
 * The inline script must resolve the theme before React mounts, in the same
 * order as resolveTheme() in ThemeToggle.tsx:
 *   1. credence:settings.themeMode (light | dark | system)
 *   2. legacy `theme` key (light | dark only)
 *   3. prefers-color-scheme
 *
 * It must always set data-theme and must never throw, even when storage is
 * corrupt or unavailable.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const indexHtml = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8')
const indexCss = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8')

const SETTINGS_KEY = 'credence:settings'
const LEGACY_THEME_KEY = 'theme'

function extractFirstPaintScript(): string {
  const match = indexHtml.match(/<script>([\s\S]*?)<\/script>/)
  if (!match?.[1]) {
    throw new Error('Inline first-paint theme script not found in index.html')
  }
  return match[1]
}

const firstPaintScript = extractFirstPaintScript()

function stubOsPreference(prefersDark: boolean) {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: prefersDark && query === '(prefers-color-scheme: dark)',
        media: query,
      }) as MediaQueryList
  )
}

function runFirstPaintScript(prefersDark = false) {
  stubOsPreference(prefersDark)
  new Function(firstPaintScript)()
}

function getCssBlock(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = indexCss.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`))
  return match?.[1] ?? ''
}

beforeEach(() => {
  window.localStorage.clear()
  document.documentElement.removeAttribute('data-theme')
})

afterEach(() => {
  vi.restoreAllMocks()
  window.localStorage.clear()
  document.documentElement.removeAttribute('data-theme')
})

describe('first-paint theme script', () => {
  describe('with no persisted preference', () => {
    it('follows a dark OS preference before React mounts', () => {
      runFirstPaintScript(true)

      expect(document.documentElement.dataset.theme).toBe('dark')
    })

    it('defaults to light when the OS preference is light', () => {
      runFirstPaintScript(false)

      expect(document.documentElement.dataset.theme).toBe('light')
    })
  })

  describe('with a legacy theme key only', () => {
    it('uses a valid legacy dark value even when the OS prefers light', () => {
      window.localStorage.setItem(LEGACY_THEME_KEY, 'dark')

      runFirstPaintScript(false)

      expect(document.documentElement.dataset.theme).toBe('dark')
    })

    it('ignores invalid legacy values and falls back to the OS preference', () => {
      window.localStorage.setItem(LEGACY_THEME_KEY, 'sepia')

      runFirstPaintScript(true)

      expect(document.documentElement.dataset.theme).toBe('dark')
    })
  })

  describe('with a credence:settings record', () => {
    it('honours an explicit dark themeMode over a light OS preference', () => {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify({ themeMode: 'dark' }))

      runFirstPaintScript(false)

      expect(document.documentElement.dataset.theme).toBe('dark')
    })

    it('honours an explicit light themeMode over a dark OS preference', () => {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify({ themeMode: 'light' }))

      runFirstPaintScript(true)

      expect(document.documentElement.dataset.theme).toBe('light')
    })

    it('resolves themeMode "system" from the OS preference', () => {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify({ themeMode: 'system' }))

      runFirstPaintScript(true)
      expect(document.documentElement.dataset.theme).toBe('dark')

      document.documentElement.removeAttribute('data-theme')
      runFirstPaintScript(false)
      expect(document.documentElement.dataset.theme).toBe('light')
    })

    it('prefers the settings record over the legacy theme key', () => {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify({ themeMode: 'light' }))
      window.localStorage.setItem(LEGACY_THEME_KEY, 'dark')

      runFirstPaintScript(true)

      expect(document.documentElement.dataset.theme).toBe('light')
    })

    it('falls back to the legacy key when themeMode is invalid', () => {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify({ themeMode: 'sepia' }))
      window.localStorage.setItem(LEGACY_THEME_KEY, 'dark')

      runFirstPaintScript(false)

      expect(document.documentElement.dataset.theme).toBe('dark')
    })
  })

  describe('with corrupt or unavailable storage', () => {
    it('does not throw on corrupt JSON and falls back to the OS preference', () => {
      window.localStorage.setItem(SETTINGS_KEY, '{not valid json')

      expect(() => runFirstPaintScript(true)).not.toThrow()
      expect(document.documentElement.dataset.theme).toBe('dark')
    })

    it('falls back to the legacy key when settings JSON is corrupt', () => {
      window.localStorage.setItem(SETTINGS_KEY, '{not valid json')
      window.localStorage.setItem(LEGACY_THEME_KEY, 'dark')

      expect(() => runFirstPaintScript(false)).not.toThrow()
      expect(document.documentElement.dataset.theme).toBe('dark')
    })

    it('does not throw when storage access is denied and falls back to the OS preference', () => {
      vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => {
        throw new Error('SecurityError')
      })

      expect(() => runFirstPaintScript(true)).not.toThrow()
      expect(document.documentElement.dataset.theme).toBe('dark')
    })

    it('falls back to light when matchMedia is unavailable', () => {
      vi.spyOn(window, 'matchMedia').mockImplementation(() => {
        throw new TypeError('window.matchMedia is not a function')
      })

      expect(() => new Function(firstPaintScript)()).not.toThrow()
      expect(document.documentElement.dataset.theme).toBe('light')
    })
  })
})

describe('native control color-scheme declarations', () => {
  it('declares color-scheme in the document head', () => {
    expect(indexHtml).toMatch(/<meta\s+name="color-scheme"\s+content="light dark"\s*\/?>/)
  })

  it('declares a light color-scheme for the default theme', () => {
    expect(getCssBlock(':root')).toMatch(/color-scheme\s*:\s*light\s*;/)
  })

  it('declares a dark color-scheme for the dark theme', () => {
    expect(getCssBlock("[data-theme='dark']")).toMatch(/color-scheme\s*:\s*dark\s*;/)
  })
})
