import { useCallback, useEffect, useState } from 'react'
import type { RecentLookupItem } from '../lib/recentLookupsStorage'
import {
  RECENT_LOOKUPS_LEGACY_KEY,
  RECENT_LOOKUPS_V1_KEY,
  readRecentLookups,
  removeRecentLookup,
  sanitizeRecentLookups,
  writeRecentLookups,
} from '../lib/recentLookupsStorage'
import { subscribeStorageKey } from '../lib/crossTabStore'

/**
 * React wrapper around the versioned recent-lookups storage.
 *
 * This replaces direct `useLocalStorage('credence:recent-lookups', ...)` usage so:
 * - legacy arrays are migrated forward deterministically
 * - writes are dual-written for rollback compatibility
 * - cross-tab writes are picked up via the native storage event
 */
export function useRecentLookups(): [
  RecentLookupItem[],
  (next: RecentLookupItem[]) => void,
  (address: string) => void,
] {
  const [items, setItems] = useState<RecentLookupItem[]>(() => readRecentLookups())

  const setAndPersist = useCallback((next: RecentLookupItem[]) => {
    setItems(next)
    writeRecentLookups(next)
  }, [])

  const removeItem = useCallback(
    (address: string) => {
      const next = removeRecentLookup(items, address)
      setItems(next)
      writeRecentLookups(next)
    },
    [items]
  )

  // Sync from other tabs. We watch both the v1 key (primary) and the legacy key
  // (dual-written for rollback). When either changes in another tab, re-read
  // through the versioned reader so migration and sanitization are always applied.
  useEffect(() => {
    const coerce = (raw: string | null): RecentLookupItem[] | null => {
      if (raw === null) return []
      try {
        const parsed = JSON.parse(raw) as unknown
        // v1 envelope: { schemaVersion: 1, items: [...] }
        if (
          parsed &&
          typeof parsed === 'object' &&
          !Array.isArray(parsed) &&
          (parsed as { schemaVersion?: unknown }).schemaVersion === 1
        ) {
          return sanitizeRecentLookups((parsed as { items?: unknown }).items)
        }
        // Legacy: plain array
        if (Array.isArray(parsed)) {
          return sanitizeRecentLookups(parsed)
        }
        return null
      } catch {
        return null
      }
    }

    const handleChange = () => {
      setItems(readRecentLookups())
    }

    const unsubV1 = subscribeStorageKey<RecentLookupItem[]>({
      key: RECENT_LOOKUPS_V1_KEY,
      coerce,
      onChange: handleChange,
    })

    const unsubLegacy = subscribeStorageKey<RecentLookupItem[]>({
      key: RECENT_LOOKUPS_LEGACY_KEY,
      coerce,
      onChange: handleChange,
    })

    return () => {
      unsubV1()
      unsubLegacy()
    }
  }, [])

  return [items, setAndPersist, removeItem]
}
