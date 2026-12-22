import { describe, expect, it } from 'vitest'
import en from './locales/en.json'
import {
  isPseudoLocale,
  PSEUDO_LOCALE_OPTIONS,
  PSEUDO_LOCALES,
  pseudoLocalize,
} from './pseudoLocale'

describe('pseudoLocalize', () => {
  it('transforms nested string leaves and leaves non-string values alone', () => {
    const input = {
      title: 'Dashboard',
      nested: {
        description: 'Monitor activity',
        count: 3,
        enabled: true,
        nothing: null,
        list: ['Home', 1],
      },
    }

    const result = pseudoLocalize(input)

    expect(typeof result.title).toBe('string')
    expect(result.title).not.toBe(input.title)
    expect(typeof result.nested.description).toBe('string')
    expect(result.nested.description).not.toBe(input.nested.description)
    expect(result.nested.count).toBe(3)
    expect(result.nested.enabled).toBe(true)
    expect(result.nested.nothing).toBeNull()
    expect(result.nested.list[0]).not.toBe('Home')
    expect(result.nested.list[1]).toBe(1)
  })

  it('accents text, wraps it in brackets, and expands it by about 35%', () => {
    const source = 'Active bonds'
    const result = pseudoLocalize({ text: source })

    expect(result.text.startsWith('[')).toBe(true)
    expect(result.text.endsWith(']')).toBe(true)
    expect(result.text).toContain('Á')
    expect(result.text).not.toBe(source)
    expect(result.text.length).toBeGreaterThanOrEqual(Math.ceil(source.length * 1.35))
  })

  it('preserves {{interpolation}} placeholders verbatim', () => {
    const result = pseudoLocalize({
      simple: '{{count}} active bonds',
      formatted: 'Unlocks {{date, short}}',
      onlyPlaceholder: '{{count}}',
      multiple: '{{from}} to {{to}}',
    })

    expect(result.simple).toContain('{{count}}')
    expect(result.formatted).toContain('{{date, short}}')
    expect(result.onlyPlaceholder).toContain('{{count}}')
    expect(result.multiple).toContain('{{from}}')
    expect(result.multiple).toContain('{{to}}')
  })

  it('preserves <0>…</0> Trans tags while localizing their inner text', () => {
    const result = pseudoLocalize({
      line: 'Read the <0>documentation</0> before you continue',
    })

    expect(result.line).toContain('<0>')
    expect(result.line).toContain('</0>')
    expect(result.line).not.toContain('>documentation<')
  })

  it('does not mutate the input resources', () => {
    const input = { title: 'Settings', nested: { label: 'Language' } }
    const snapshot = JSON.parse(JSON.stringify(input))

    pseudoLocalize(input)

    expect(input).toEqual(snapshot)
  })

  it('adds RTL marks when rtl is true', () => {
    const ltr = pseudoLocalize({ title: 'Home' }, { expand: 0.35, rtl: false })
    const rtl = pseudoLocalize({ title: 'Home' }, { expand: 0.35, rtl: true })

    expect(ltr.title).not.toContain('\u200F')
    expect(rtl.title).toContain('\u200F')
    expect(rtl.title).not.toBe(ltr.title)
  })

  it('leaves whitespace-only strings unchanged', () => {
    expect(pseudoLocalize({ space: '   ' }).space).toBe('   ')
    expect(pseudoLocalize({ empty: '' }).empty).toBe('')
  })

  it('generates complete en-XA and ar-XB bundles', () => {
    const xa = pseudoLocalize(en, PSEUDO_LOCALE_OPTIONS['en-XA'])
    const xb = pseudoLocalize(en, PSEUDO_LOCALE_OPTIONS['ar-XB'])

    expect(xa.nav.home).not.toBe(en.nav.home)
    expect(xa.nav.home).toContain('[')
    expect(xb.nav.home).toContain('\u200F')
    expect(xb.dashboard.activeBondsCount).toContain('{{count}}')
  })
})

describe('pseudo-locale metadata', () => {
  it('exposes the en-XA and ar-XB pseudo codes', () => {
    expect(PSEUDO_LOCALES).toEqual(['en-XA', 'ar-XB'])
    expect(isPseudoLocale('en-XA')).toBe(true)
    expect(isPseudoLocale('ar-XB')).toBe(true)
    expect(isPseudoLocale('en')).toBe(false)
    expect(isPseudoLocale('es')).toBe(false)
  })
})
