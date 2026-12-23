import { describe, expect, it } from 'vitest'
import en from './locales/en.json'

const sourceFiles = import.meta.glob<string>(
  [
    '/src/**/*.{ts,tsx}',
    '!/src/**/*.test.{ts,tsx}',
    '!/src/**/*.spec.{ts,tsx}',
    '!/src/**/*.stories.{ts,tsx}',
  ],
  { eager: true, query: '?raw', import: 'default' }
)

function collectLeafKeys(value: unknown, prefix = ''): string[] {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return prefix ? [prefix] : []
  }

  return Object.entries(value).flatMap(([key, child]) =>
    collectLeafKeys(child, prefix ? `${prefix}.${key}` : key)
  )
}

function stripPluralSuffix(key: string): string {
  return key.replace(/_(zero|one|two|few|many|other)$/, '')
}

describe('translation keys used in source', () => {
  it('defines every literal t() key in en.json', () => {
    const englishKeys = new Set(collectLeafKeys(en).map(stripPluralSuffix))
    const usedKeys = new Set<string>()
    const translationCall = /\bt\(\s*(['"])([^'"\r\n]+)\1/g

    for (const source of Object.values(sourceFiles)) {
      for (const match of source.matchAll(translationCall)) {
        usedKeys.add(stripPluralSuffix(match[2]))
      }
    }

    const missingKeys = [...usedKeys].filter((key) => !englishKeys.has(key))

    expect(missingKeys, `en.json is missing used keys:\n${missingKeys.join('\n')}`).toEqual([])
  })
})
