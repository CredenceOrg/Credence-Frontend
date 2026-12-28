import '@testing-library/jest-dom'

const NativeRequest = globalThis.Request

class TestRequest extends NativeRequest {
  constructor(input: RequestInfo | URL, init: RequestInit = {}) {
    // React Router's jsdom AbortSignal is not accepted by Node's native Request.
    super(input, { ...init, signal: null })
  }
}

Object.defineProperty(globalThis, 'Request', {
  configurable: true,
  writable: true,
  value: TestRequest,
})
import { afterEach, vi } from 'vitest'
import './i18n/config'
import { resetApiRateLimiter, resetRateLimitNotice } from './api/client' // not re-exported from src/api/index.ts by design — tests reach into ./client directly

// Reset the process-wide apiFetch rate limiter between tests so a hot test
// does not starve subsequent tests of capacity or carry stale bucket state
// across files. Per-test isolation works because Vitest runs each test file
// in its own worker (pool: forks) so the singleton scope is per-file only.
afterEach(() => {
  resetApiRateLimiter()
  resetRateLimitNotice()
})

// Guard against Node-environment test files (e.g. useLocalStorage.node.test.ts)
// that run without a DOM — they use the same global setup file but don't have window.
if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })

  const createLocalStorage = (): Storage => {
    const store = new Map<string, string>()

    return {
      getItem(key: string) {
        return store.has(key) ? (store.get(key) ?? null) : null
      },
      setItem(key: string, value: string) {
        store.set(key, String(value))
      },
      removeItem(key: string) {
        store.delete(key)
      },
      clear() {
        store.clear()
      },
      key(index: number) {
        return Array.from(store.keys())[index] ?? null
      },
      get length() {
        return store.size
      },
    } as Storage
  }

  if (typeof window.localStorage === 'undefined') {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: createLocalStorage(),
    })
  }

  if (typeof globalThis.localStorage === 'undefined') {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: window.localStorage,
    })
  }

  // Polyfill ResizeObserver for components that use it (e.g. TooltipOnOverflow)
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class ResizeObserver {
      private callback: ResizeObserverCallback
      constructor(callback: ResizeObserverCallback) {
        this.callback = callback
      }
      observe() {
        // Fire callback asynchronously so overflow detection runs after render
        Promise.resolve().then(() => {
          this.callback([], this)
        })
      }
      unobserve() {}
      disconnect() {}
    }
  }
}
