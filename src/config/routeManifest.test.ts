import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PRIVATE_ROUTES, PUBLIC_ROUTES } from './navigation'

// This lightweight parser handles literal path properties in App's current router config,
// which has one root route with a single nested route level. It does not evaluate TypeScript.
const appSource = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8')
const appPaths = new Set(
  [...appSource.matchAll(/\bpath:\s*'([^']+)'/g)]
    .map(([, path]) => (path === '/' ? '/' : `/${path}`))
    .filter((path) => path !== '/*')
)
const devOnlyPaths = new Set(
  [...appSource.matchAll(/import\.meta\.env\.DEV[\s\S]{0,160}?\{\s*path:\s*'([^']+)'/g)].map(
    ([, path]) => `/${path}`
  )
)
const classifiedAppPaths = [...appPaths].filter((path) => !devOnlyPaths.has(path))
const publicPaths = new Set<string>(PUBLIC_ROUTES)
const privatePaths = new Set<string>(PRIVATE_ROUTES)

describe('route manifest', () => {
  it('classifies every non-wildcard, non-development App route exactly once', () => {
    for (const path of classifiedAppPaths) {
      expect(publicPaths.has(path) !== privatePaths.has(path), path).toBe(true)
    }
  })

  it('keeps every static navigation route in App', () => {
    for (const path of [...PUBLIC_ROUTES, ...PRIVATE_ROUTES]) {
      if (!path.includes(':')) {
        expect(appPaths, path).toContain(path)
      }
    }
  })
})
