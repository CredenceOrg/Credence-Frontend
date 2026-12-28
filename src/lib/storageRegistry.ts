/**
 * Central registry of every key the app writes to `localStorage`, classified
 * by what must happen to it at a session boundary (disconnect, idle lock,
 * network change, or a remote cross-tab teardown).
 *
 * - `device`: preferences of this browser, independent of who is signed in
 *   (theme, locale, onboarding, changelog marker, pinned widgets). Kept.
 * - `wallet-scoped`: per-identity data already namespaced by network and wallet
 *   address (address book, notification history, scoped pending
 *   transactions). Kept, because another identity can never read it under its
 *   own key, and it comes back when the same wallet reconnects.
 * - `session`: data tied to the current session or not namespaced by identity
 *   (wallet session, offline outbox, idempotency commits, mutation records,
 *   recent lookups, unscoped legacy keys). Purged at teardown.
 *
 * Keys are matched exactly first, then by the longest registered prefix, so a
 * scoped prefix such as `credence:pendingTransactions:v2` can coexist with the
 * unscoped legacy key `credence:pendingTransactions`.
 *
 * Adding a new persisted key? Register it here. `storageRegistry.test.ts`
 * scans the source for string literals that start with "credence" followed by
 * a colon, dot or underscore, and fails on any that is neither registered nor
 * listed as a non-storage name.
 */

export type StorageScope = 'device' | 'wallet-scoped' | 'session'

export type StorageKeyRegistration =
  | { key: string; prefix?: never; scope: StorageScope; owner?: string }
  | { prefix: string; key?: never; scope: StorageScope; owner?: string }

const exactKeys = new Map<string, StorageKeyRegistration>()
const prefixes = new Map<string, StorageKeyRegistration>()

/** Registers one key or key prefix. Re-registering the same key with a different scope throws. */
export function registerStorageKey(registration: StorageKeyRegistration): void {
  const isPrefix = registration.prefix !== undefined
  const name = isPrefix ? registration.prefix : registration.key
  if (!name) throw new Error('registerStorageKey: key or prefix is required')
  const table = isPrefix ? prefixes : exactKeys
  const existing = table.get(name)
  if (existing && existing.scope !== registration.scope) {
    throw new Error(
      `registerStorageKey: ${isPrefix ? 'prefix' : 'key'} "${name}" is already registered as ${existing.scope}`
    )
  }
  table.set(name, registration)
}

/** Every registration, exact keys first, in registration order. */
export function listRegisteredKeys(): StorageKeyRegistration[] {
  return [...exactKeys.values(), ...prefixes.values()]
}

/** Scope of a concrete storage key, or `null` when it is not registered. */
export function classifyStorageKey(key: string): StorageScope | null {
  const exact = exactKeys.get(key)
  if (exact) return exact.scope
  let best: StorageKeyRegistration | null = null
  for (const [prefix, registration] of prefixes) {
    if (key.startsWith(prefix) && (!best || prefix.length > (best.prefix as string).length)) {
      best = registration
    }
  }
  return best ? best.scope : null
}

function getLocalStorage(): Storage | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage ?? null
  } catch {
    return null
  }
}

/**
 * Removes every `session`-scoped key from localStorage and returns the removed
 * keys. `device` and `wallet-scoped` keys, and keys the app does not own
 * (unregistered), are left untouched. Storage failures are swallowed: teardown
 * must never throw.
 */
export function purgeSessionStorage(storage: Storage | null = getLocalStorage()): string[] {
  if (!storage) return []
  const removed: string[] = []
  try {
    const keys: string[] = []
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i)
      if (key !== null) keys.push(key)
    }
    for (const key of keys) {
      if (classifyStorageKey(key) === 'session') {
        try {
          storage.removeItem(key)
          removed.push(key)
        } catch {
          // ignore a single failed removal; keep purging the rest
        }
      }
    }
  } catch {
    // storage unavailable (private browsing, blocked cookies, …)
  }
  return removed
}

/** Message the active service worker handles by deleting its `api-cache`. */
export const PURGE_API_CACHE_MESSAGE = { type: 'PURGE_API_CACHE' } as const

/** Asks the controlling service worker, if any, to drop cached API responses. */
export function requestServiceWorkerApiCachePurge(): boolean {
  try {
    const controller =
      typeof navigator !== 'undefined' ? navigator.serviceWorker?.controller : undefined
    if (!controller) return false
    controller.postMessage(PURGE_API_CACHE_MESSAGE)
    return true
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// Registrations. Keep in sync with the owning modules (the registry test checks
// the exported constants of each owner against these values).
// ---------------------------------------------------------------------------

const DEFAULT_REGISTRATIONS: StorageKeyRegistration[] = [
  // device — preferences of this browser
  { key: 'credence:settings', scope: 'device', owner: 'context/SettingsContext' },
  {
    key: 'theme',
    scope: 'device',
    owner: 'components/ThemeToggle (legacy, migrated by SettingsContext)',
  },
  { key: 'credence:locale', scope: 'device', owner: 'hooks/useLocale' },
  { key: 'i18nextLng', scope: 'device', owner: 'i18n/config (i18next language detector cache)' },
  { key: 'credence:onboarding:onboardedAt', scope: 'device', owner: 'config/onboarding' },
  { key: 'credence:onboarding:step', scope: 'device', owner: 'config/onboarding' },
  { key: 'credence:last-seen-update-id', scope: 'device', owner: 'config/changelog' },
  { key: 'credence:pinned_widgets', scope: 'device', owner: 'config/pinnedWidgets' },
  { key: 'credence:dev:breakpoints', scope: 'device', owner: 'config/constants' },
  { key: 'credence:recent-actions', scope: 'device', owner: 'config/navigation (action launcher)' },
  {
    key: 'credence:wallet-adapter',
    scope: 'device',
    owner: 'hooks/useWallet (last chosen wallet extension)',
  },

  // wallet-scoped — namespaced by network and wallet address
  // Drafts live in sessionStorage and are cleared explicitly on disconnect.
  {
    prefix: 'credence:bond-draft:v1:',
    scope: 'wallet-scoped',
    owner: 'components/createBondDraft',
  },
  {
    prefix: 'credence:address-book:',
    scope: 'wallet-scoped',
    owner: 'lib/addressBookStorage (v1 and legacy)',
  },
  {
    prefix: 'credence:notification-history',
    scope: 'wallet-scoped',
    owner: 'lib/notificationHistory (v1 and legacy)',
  },
  {
    prefix: 'credence:pendingTransactions:v2',
    scope: 'wallet-scoped',
    owner: 'lib/pendingTransactionsStorage',
  },

  // session — purged at teardown
  { key: 'credence:wallet-session', scope: 'session', owner: 'hooks/useWallet' },
  { key: 'credence:wallet', scope: 'session', owner: 'hooks/useWallet (legacy)' },
  { key: 'wallet', scope: 'session', owner: 'hooks/useWallet (legacy)' },
  { key: 'wallet:address', scope: 'session', owner: 'hooks/useWallet (legacy)' },
  { key: 'wallet:network', scope: 'session', owner: 'hooks/useWallet (legacy)' },
  {
    key: 'credence:wallet-session:event',
    scope: 'session',
    owner: 'lib/crossTab (transient message)',
  },
  { key: 'credence-offline-outbox', scope: 'session', owner: 'lib/offlineOutbox' },
  { prefix: 'credence:idempotent-operation:', scope: 'session', owner: 'lib/idempotentOperation' },
  { key: 'credence:unlock-reminders:notified', scope: 'session', owner: 'lib/unlockReminders' },
  { key: 'credence:recent-lookups', scope: 'session', owner: 'lib/recentLookupsStorage (legacy)' },
  { key: 'credence:recent-lookups:v1', scope: 'session', owner: 'lib/recentLookupsStorage' },
  {
    key: 'credence:pendingTransactions',
    scope: 'session',
    owner: 'lib/pendingTransactionsStorage (unscoped legacy)',
  },
  {
    key: 'credence:pendingTransactions:v1',
    scope: 'session',
    owner: 'lib/pendingTransactionsStorage (unscoped)',
  },
  { key: 'credence:mutations:v2', scope: 'session', owner: 'lib/mutationStorage' },
  {
    key: 'credence:bond-actions:v1',
    scope: 'session',
    owner: 'lib/bondActionStorage, lib/mutationStorage',
  },
  { key: 'credence:trust-actions:v1', scope: 'session', owner: 'lib/mutationStorage (legacy)' },
  { key: 'credence.bond.audit.v1', scope: 'session', owner: 'components/CreateBondFlow' },
]

for (const registration of DEFAULT_REGISTRATIONS) {
  registerStorageKey(registration)
}
