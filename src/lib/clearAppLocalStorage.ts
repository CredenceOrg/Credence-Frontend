import { purgeSessionStorage } from './storageRegistry'

/**
 * @deprecated Use `purgeSessionStorage()` from `./storageRegistry`.
 *
 * Kept for callers outside the session teardown. It no longer wipes all of
 * localStorage: it removes only `session`-scoped keys, so device preferences
 * (theme, locale, onboarding) and wallet-namespaced data survive.
 */
export function clearAppLocalStorage(): void {
  purgeSessionStorage()
}
