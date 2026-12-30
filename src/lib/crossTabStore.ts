/**
 * Cross-tab storage subscription layer.
 *
 * The native `storage` event fires in every tab that shares the same origin
 * *except* the tab that made the write. This module wraps that event into a
 * typed, debounced, sanitized subscription that each store module can attach
 * to without duplicating boilerplate.
 *
 * Design decisions:
 * - **Same-tab events are ignored.** Only cross-tab writes (the ones the
 *   native `storage` event is designed to deliver) trigger `onChange`. Writes
 *   in the same tab are handled by each module's own state update path.
 * - **Burst debouncing.** When a tab writes several keys in quick succession
 *   (e.g. migration followed by the canonical write), we coalesce them into
 *   one callback per key per debounce window (default 50 ms) so consumers do
 *   not thrash React state.
 * - **Validation is the caller's responsibility.** `subscribeStorageKey`
 *   delivers the raw `newValue` string; the caller supplies a `coerce`
 *   function that parses and sanitizes it, returning `null` to signal that the
 *   payload should be ignored (corrupt data, unknown schema version, etc.).
 * - **Prefix subscriptions.** Some stores use a dynamic scoped key (e.g.
 *   `credence:address-book:v1:<network>:<wallet>`). Pass `matchPrefix: true`
 *   to subscribe to all keys that start with the given string.
 */

export interface SubscribeStorageKeyOptions<T> {
  /**
   * The localStorage key (or key prefix when `matchPrefix: true`) to watch.
   */
  key: string
  /**
   * When `true`, any key that *starts with* `key` triggers `onChange`.
   * Useful for wallet-scoped stores where the full key includes dynamic segments.
   * Defaults to `false` (exact-match only).
   */
  matchPrefix?: boolean
  /**
   * Parse and sanitize the raw `newValue` string from the storage event.
   * Return `null` to drop the event (corrupt JSON, schema mismatch, etc.).
   * The parsed value is passed to `onChange`.
   */
  coerce: (raw: string | null) => T | null
  /**
   * Called with the sanitized value whenever the key is written in another tab.
   * Also called with `null` when the key is removed in another tab.
   */
  onChange: (value: T | null, key: string) => void
  /**
   * Milliseconds to wait before forwarding the last event in a burst.
   * Defaults to 50 ms. Pass 0 to disable debouncing.
   */
  debounceMs?: number
  /**
   * Optional event target for testability. Defaults to `window`.
   */
  eventTarget?: Pick<Window, 'addEventListener' | 'removeEventListener'>
}

/**
 * Subscribe to cross-tab writes for a localStorage key (or key prefix).
 *
 * Returns an unsubscribe function; call it in a `useEffect` cleanup or
 * whenever the subscription is no longer needed.
 *
 * ```ts
 * useEffect(() => {
 *   return subscribeStorageKey({
 *     key: PINNED_WIDGETS_STORAGE_KEY,
 *     coerce: (raw) => { ... },
 *     onChange: (value) => setPinned(value ?? []),
 *   })
 * }, [])
 * ```
 */
export function subscribeStorageKey<T>({
  key,
  matchPrefix = false,
  coerce,
  onChange,
  debounceMs = 50,
  eventTarget,
}: SubscribeStorageKeyOptions<T>): () => void {
  if (typeof window === 'undefined') return () => {}

  const target = eventTarget ?? window
  // Per-key timer handles — multiple events for the same key collapse into one.
  const timers = new Map<string, ReturnType<typeof setTimeout>>()

  const handleStorage = (event: StorageEvent) => {
    if (event.key === null) return // storage.clear() — not a targeted write
    const matched = matchPrefix
      ? event.key.startsWith(key)
      : event.key === key
    if (!matched) return

    const eventKey = event.key

    // Debounce: cancel an existing timer for this key before scheduling a new one.
    const existing = timers.get(eventKey)
    if (existing !== undefined) clearTimeout(existing)

    if (debounceMs <= 0) {
      const coerced = event.newValue !== null ? coerce(event.newValue) : null
      onChange(coerced, eventKey)
      return
    }

    timers.set(
      eventKey,
      setTimeout(() => {
        timers.delete(eventKey)
        const coerced = event.newValue !== null ? coerce(event.newValue) : null
        onChange(coerced, eventKey)
      }, debounceMs)
    )
  }

  target.addEventListener('storage', handleStorage as EventListener)

  return () => {
    target.removeEventListener('storage', handleStorage as EventListener)
    for (const timer of timers.values()) clearTimeout(timer)
    timers.clear()
  }
}
