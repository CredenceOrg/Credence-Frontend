/**
 * Development-only pseudo-localization helpers.
 *
 * Generates two synthetic locales from the English resource bundle:
 *  - `en-XA`: accented and expanded (~35% longer), wrapped in brackets so
 *    untranslated or truncated copy is easy to spot.
 *  - `ar-XB`: the same text with RTL marks for right-to-left layout checks.
 *
 * Interpolations (`{{count}}`, `{{date, ...}}`) and Trans component tags
 * (`<0>...</0>`, `<strong>...</strong>`) are preserved verbatim. Only the
 * literal text around them is transformed.
 */

export const PSEUDO_LOCALES = ['en-XA', 'ar-XB'] as const
export type PseudoLocale = (typeof PSEUDO_LOCALES)[number]

export interface PseudoLocalizeOptions {
  /** Fractional length increase applied to each string (0.35 ≈ 35%). */
  expand?: number
  /** Wrap strings with RTL marks so the pseudo-locale renders right-to-left. */
  rtl?: boolean
}

export const PSEUDO_LOCALE_OPTIONS: Record<PseudoLocale, Required<PseudoLocalizeOptions>> = {
  'en-XA': { expand: 0.35, rtl: false },
  'ar-XB': { expand: 0.35, rtl: true },
}

export function isPseudoLocale(value: unknown): value is PseudoLocale {
  return (PSEUDO_LOCALES as readonly string[]).includes(value as string)
}

/** Map ASCII letters to accented look-alikes so garbled copy is obvious. */
const ACCENT_MAP: Record<string, string> = {
  a: 'á',
  b: 'ƀ',
  c: 'ç',
  d: 'ď',
  e: 'é',
  f: 'ƒ',
  g: 'ğ',
  h: 'ĥ',
  i: 'í',
  j: 'ĵ',
  k: 'ķ',
  l: 'ĺ',
  m: 'ɱ',
  n: 'ñ',
  o: 'ó',
  p: 'þ',
  q: 'ǫ',
  r: 'ŕ',
  s: 'š',
  t: 'ť',
  u: 'ú',
  v: 'ṽ',
  w: 'ŵ',
  x: 'ẋ',
  y: 'ý',
  z: 'ž',
  A: 'Á',
  B: 'Ɓ',
  C: 'Ç',
  D: 'Ď',
  E: 'É',
  F: 'Ƒ',
  G: 'Ğ',
  H: 'Ĥ',
  I: 'Í',
  J: 'Ĵ',
  K: 'Ķ',
  L: 'Ĺ',
  M: 'Ṁ',
  N: 'Ñ',
  O: 'Ó',
  P: 'Þ',
  Q: 'Ǫ',
  R: 'Ŕ',
  S: 'Š',
  T: 'Ť',
  U: 'Ú',
  V: 'Ṽ',
  W: 'Ŵ',
  X: 'Ẋ',
  Y: 'Ý',
  Z: 'Ž',
}

/** Matches `{{interpolation}}` blocks and any `<tag>` / `</tag>` Trans markup. */
const PROTECTED_TOKEN = /(\{\{[\s\S]*?\}\}|<\/?[^>]+>)/g

const EXPANSION_FILLER = '·'
const RTL_MARK = '\u200F'

function accentText(text: string): string {
  return Array.from(text, (char) => ACCENT_MAP[char] ?? char).join('')
}

function localizeString(input: string, expand: number, rtl: boolean): string {
  if (input.trim() === '') return input

  // Odd indices are protected tokens; even indices are literal text.
  const parts = input.split(PROTECTED_TOKEN)
  const localizedParts = parts.map((part, index) => {
    if (index % 2 === 1) return part
    return accentText(part)
  })

  const literalLength = parts.reduce((total, part, index) => {
    if (index % 2 === 1) return total
    return total + part.length
  }, 0)
  const extraCount = Math.max(0, Math.ceil(literalLength * expand))
  const expanded = localizedParts.join('') + EXPANSION_FILLER.repeat(extraCount)
  const wrapped = `[${expanded}]`

  return rtl ? `${RTL_MARK}${wrapped}${RTL_MARK}` : wrapped
}

function walk(value: unknown, expand: number, rtl: boolean): unknown {
  if (typeof value === 'string') return localizeString(value, expand, rtl)
  if (Array.isArray(value)) return value.map((entry) => walk(entry, expand, rtl))
  if (value !== null && typeof value === 'object') {
    const result: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      result[key] = walk(entry, expand, rtl)
    }
    return result
  }
  return value
}

/**
 * Recursively transform every string leaf in a translation resource object.
 * The input is never mutated.
 */
export function pseudoLocalize<T>(resources: T, options: PseudoLocalizeOptions = {}): T {
  const expand = options.expand ?? PSEUDO_LOCALE_OPTIONS['en-XA'].expand
  const rtl = options.rtl ?? false
  return walk(resources, expand, rtl) as T
}
