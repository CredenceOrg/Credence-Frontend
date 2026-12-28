import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  PURGE_API_CACHE_MESSAGE,
  classifyStorageKey,
  listRegisteredKeys,
  purgeSessionStorage,
  registerStorageKey,
  requestServiceWorkerApiCachePurge,
} from './storageRegistry'
import { getAddressBookStorageKey, getAddressBookLegacyKey } from './addressBookStorage'
import {
  NOTIFICATION_HISTORY_V1_PREFIX,
  NOTIFICATION_HISTORY_LEGACY_PREFIX,
} from './notificationHistory'
import {
  PENDING_TXS_LEGACY_KEY,
  PENDING_TXS_V1_KEY,
  PENDING_TXS_V2_PREFIX,
} from './pendingTransactionsStorage'
import { RECENT_LOOKUPS_LEGACY_KEY, RECENT_LOOKUPS_V1_KEY } from './recentLookupsStorage'
import { OFFLINE_OUTBOX_STORAGE_KEY } from './offlineOutbox'
import { MUTATION_STORAGE_V2_KEY, MUTATION_STORAGE_V1_KEY } from './mutationStorage'
import { BOND_ACTIONS_V1_KEY } from './bondActionStorage'
import {
  ONBOARDING_COMPLETION_STORAGE_KEY,
  ONBOARDING_STEP_STORAGE_KEY,
} from '../config/onboarding'
import { CHANGELOG_STORAGE_KEY } from '../config/changelog'
import { PINNED_WIDGETS_STORAGE_KEY } from '../config/pinnedWidgets'
import { LOCAL_STORAGE_KEYS } from '../config/constants'
import { ACTION_LAUNCHER_RECENT_ACTIONS_KEY } from '../config/navigation'

const WALLET_A = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
const WALLET_B = 'GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB'

describe('storage registry classification', () => {
  it('classifies device preferences as device', () => {
    for (const key of [
      'credence:settings',
      'theme',
      'credence:locale',
      'i18nextLng',
      ONBOARDING_COMPLETION_STORAGE_KEY,
      ONBOARDING_STEP_STORAGE_KEY,
      CHANGELOG_STORAGE_KEY,
      PINNED_WIDGETS_STORAGE_KEY,
      LOCAL_STORAGE_KEYS.DEV_BREAKPOINTS,
      ACTION_LAUNCHER_RECENT_ACTIONS_KEY,
    ]) {
      expect(classifyStorageKey(key), key).toBe('device')
    }
  })

  it('classifies wallet-namespaced keys as wallet-scoped', () => {
    for (const key of [
      getAddressBookStorageKey(WALLET_A, 'public'),
      getAddressBookLegacyKey(WALLET_A, 'public'),
      `${NOTIFICATION_HISTORY_V1_PREFIX}:public:${WALLET_A}`,
      `${NOTIFICATION_HISTORY_LEGACY_PREFIX}:${WALLET_A}`,
      `${PENDING_TXS_V2_PREFIX}::public::${WALLET_A}`,
    ]) {
      expect(classifyStorageKey(key), key).toBe('wallet-scoped')
    }
  })

  it('classifies session and unscoped identity data as session', () => {
    for (const key of [
      'credence:wallet-session',
      OFFLINE_OUTBOX_STORAGE_KEY,
      'credence:idempotent-operation:bond:create:abc',
      'credence:unlock-reminders:notified',
      RECENT_LOOKUPS_LEGACY_KEY,
      RECENT_LOOKUPS_V1_KEY,
      PENDING_TXS_LEGACY_KEY,
      PENDING_TXS_V1_KEY,
      MUTATION_STORAGE_V2_KEY,
      MUTATION_STORAGE_V1_KEY,
      BOND_ACTIONS_V1_KEY,
      'credence:trust-actions:v1',
      'credence.bond.audit.v1',
    ]) {
      expect(classifyStorageKey(key), key).toBe('session')
    }
  })

  it('prefers an exact key over a prefix, and the longest prefix', () => {
    // exact legacy key is session; the scoped v2 prefix is wallet-scoped
    expect(classifyStorageKey('credence:pendingTransactions')).toBe('session')
    expect(classifyStorageKey('credence:pendingTransactions:v2::test::G1')).toBe('wallet-scoped')
  })

  it('returns null for keys the app does not own', () => {
    expect(classifyStorageKey('some-other-app')).toBeNull()
  })

  it('rejects re-registering a key with a different scope', () => {
    expect(() => registerStorageKey({ key: 'credence:settings', scope: 'session' })).toThrow(
      /already registered as device/
    )
    expect(() => registerStorageKey({ key: 'credence:settings', scope: 'device' })).not.toThrow()
  })

  it('lists every registration with a scope', () => {
    const all = listRegisteredKeys()
    expect(all.length).toBeGreaterThan(20)
    for (const r of all) expect(['device', 'wallet-scoped', 'session']).toContain(r.scope)
  })
})

describe('purgeSessionStorage', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.restoreAllMocks())

  it('keeps theme, locale and onboarding; removes session keys; ignores foreign keys', () => {
    localStorage.setItem('credence:settings', '{"theme":"dark"}')
    localStorage.setItem('theme', 'dark')
    localStorage.setItem('credence:locale', 'fr')
    localStorage.setItem(ONBOARDING_COMPLETION_STORAGE_KEY, '2026-01-01')
    localStorage.setItem(CHANGELOG_STORAGE_KEY, 'u-9')
    localStorage.setItem('credence:wallet-session', '{}')
    localStorage.setItem(OFFLINE_OUTBOX_STORAGE_KEY, '[]')
    localStorage.setItem('credence:idempotent-operation:x:y', '{}')
    localStorage.setItem(RECENT_LOOKUPS_V1_KEY, '{}')
    localStorage.setItem('other-app', 'keep')

    const removed = purgeSessionStorage()

    expect(removed.sort()).toEqual(
      [
        'credence:wallet-session',
        OFFLINE_OUTBOX_STORAGE_KEY,
        'credence:idempotent-operation:x:y',
        RECENT_LOOKUPS_V1_KEY,
      ].sort()
    )
    expect(localStorage.getItem('credence:settings')).toBe('{"theme":"dark"}')
    expect(localStorage.getItem('theme')).toBe('dark')
    expect(localStorage.getItem('credence:locale')).toBe('fr')
    expect(localStorage.getItem(ONBOARDING_COMPLETION_STORAGE_KEY)).toBe('2026-01-01')
    expect(localStorage.getItem(CHANGELOG_STORAGE_KEY)).toBe('u-9')
    expect(localStorage.getItem('other-app')).toBe('keep')
  })

  it("keeps wallet A's address book and history out of wallet B's keys, and back for A", () => {
    const bookA = getAddressBookStorageKey(WALLET_A, 'public')
    const historyA = `${NOTIFICATION_HISTORY_V1_PREFIX}:public:${WALLET_A}`
    localStorage.setItem(bookA, '{"entries":["alice"]}')
    localStorage.setItem(historyA, '{"items":[1]}')

    // Teardown when A disconnects; B connects.
    purgeSessionStorage()
    const bookB = getAddressBookStorageKey(WALLET_B, 'public')
    expect(bookB).not.toBe(bookA)
    expect(localStorage.getItem(bookB)).toBeNull()
    expect(localStorage.getItem(`${NOTIFICATION_HISTORY_V1_PREFIX}:public:${WALLET_B}`)).toBeNull()

    // B disconnects; A reconnects and finds its data.
    purgeSessionStorage()
    expect(localStorage.getItem(bookA)).toBe('{"entries":["alice"]}')
    expect(localStorage.getItem(historyA)).toBe('{"items":[1]}')
  })

  it('never throws when storage is unavailable or a removal fails', () => {
    expect(purgeSessionStorage(null)).toEqual([])
    localStorage.setItem('credence:wallet-session', '{}')
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('blocked')
    })
    expect(() => purgeSessionStorage()).not.toThrow()
  })
})

describe('requestServiceWorkerApiCachePurge', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('posts PURGE_API_CACHE to the controlling service worker', () => {
    const postMessage = vi.fn()
    vi.stubGlobal('navigator', { serviceWorker: { controller: { postMessage } } })
    expect(requestServiceWorkerApiCachePurge()).toBe(true)
    expect(postMessage).toHaveBeenCalledWith(PURGE_API_CACHE_MESSAGE)
    expect(PURGE_API_CACHE_MESSAGE).toEqual({ type: 'PURGE_API_CACHE' })
  })

  it('is a no-op without a controlling service worker', () => {
    vi.stubGlobal('navigator', { serviceWorker: { controller: null } })
    expect(requestServiceWorkerApiCachePurge()).toBe(false)
    vi.stubGlobal('navigator', {})
    expect(requestServiceWorkerApiCachePurge()).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// Guard: every `credence:` / `credence.` / `credence_` literal in the source is
// either a registered storage key or a known non-storage identifier.
// ---------------------------------------------------------------------------

/** Literals that look like keys but are not localStorage keys. */
const NON_STORAGE_IDENTIFIERS = new Set([
  'credence:address-book-updated', // DOM CustomEvent name (useAddressBook)
  'credence:install-prompt-handled', // sessionStorage (per tab, not persisted)
  'credence_chunk_reload_attempted', // sessionStorage (lazyWithRetry)
])

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) {
      if (name === '__tests__' || name === 'node_modules') continue
      out.push(...sourceFiles(full))
    } else if (/\.(ts|tsx)$/.test(name) && !/\.(test|spec|stories)\.(ts|tsx)$/.test(name)) {
      out.push(full)
    }
  }
  return out
}

describe('unregistered storage keys', () => {
  it('every credence key literal in src is registered (or listed as non-storage)', () => {
    const srcDir = join(__dirname, '..')
    const literal = /['"`](credence[:._][A-Za-z0-9:._-]*)/g
    const unregistered: string[] = []
    for (const file of sourceFiles(srcDir)) {
      const text = readFileSync(file, 'utf8')
      for (const match of text.matchAll(literal)) {
        const key = match[1]
        if (NON_STORAGE_IDENTIFIERS.has(key)) continue
        if (classifyStorageKey(key) === null) {
          unregistered.push(`${relative(srcDir, file)}: ${key}`)
        }
      }
    }
    expect(unregistered, 'register these keys in src/lib/storageRegistry.ts').toEqual([])
  })

  it('the guard fails on a new unregistered key', () => {
    expect(classifyStorageKey('credence:brand-new-feature')).toBeNull()
  })
})
