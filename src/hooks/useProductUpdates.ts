import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocalStorage } from './useLocalStorage'
import { PRODUCT_UPDATES, type ProductUpdate } from '../data/productUpdates'
import { CHANGELOG_FEED_URL, CHANGELOG_STORAGE_KEY } from '../config/changelog'

export { CHANGELOG_STORAGE_KEY as PRODUCT_UPDATES_STORAGE_KEY, CHANGELOG_FEED_URL }

const VALID_TAGS: ReadonlySet<string> = new Set(['feature', 'improvement', 'fix'])

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim().length === 0) return false
  if (!/^\d{4}-\d{2}-\d{2}(?:[T\s].*)?$/.test(value)) return false
  return !Number.isNaN(Date.parse(value))
}

/**
 * Validates, de-duplicates and sorts product updates from an untrusted feed.
 *
 * Accepts either a raw array or an object of the form `{ updates: [...] }`.
 * Invalid entries are dropped; the first entry for a duplicate `id` wins.
 * The result is ordered newest-first, preserving input order for equal dates.
 */
export function normalizeProductUpdates(raw: unknown): ProductUpdate[] {
  let entries: unknown[] = []
  if (Array.isArray(raw)) {
    entries = raw
  } else if (raw !== null && typeof raw === 'object') {
    const maybeUpdates = (raw as { updates?: unknown }).updates
    if (Array.isArray(maybeUpdates)) {
      entries = maybeUpdates
    }
  }

  const seenIds = new Set<string>()
  const candidates: Array<{ update: ProductUpdate; index: number; time: number }> = []

  entries.forEach((entry, index) => {
    if (entry === null || typeof entry !== 'object') return
    const record = entry as Record<string, unknown>
    const { id, date, title, description, tag } = record

    if (!isNonEmptyString(id) || !isNonEmptyString(title) || !isNonEmptyString(description)) {
      return
    }
    if (!isValidIsoDate(date)) return
    if (typeof tag !== 'string' || !VALID_TAGS.has(tag)) return
    if (seenIds.has(id)) return

    seenIds.add(id)
    candidates.push({
      update: {
        id,
        date,
        title,
        description,
        tag: tag as ProductUpdate['tag'],
      },
      index,
      time: Date.parse(date),
    })
  })

  candidates.sort((a, b) => b.time - a.time || a.index - b.index)

  return candidates.map((candidate) => candidate.update)
}

export interface UseProductUpdatesResult {
  updates: readonly ProductUpdate[]
  /** Number of updates the user has not yet seen. */
  unreadCount: number
  /** Whether the JSON feed is currently loading. */
  isLoading: boolean
  /** Error message if fetching the JSON feed failed, or null. */
  error: string | null
  /** Marks all current updates as seen and persists the state to localStorage. */
  markAllRead: () => void
  /** Refetches the JSON feed from CHANGELOG_FEED_URL. */
  refetch: () => Promise<void>
}

/**
 * Tracks which product updates the user has already seen, sourcing updates from
 * a JSON feed (`CHANGELOG_FEED_URL`) with fallback to static `PRODUCT_UPDATES`.
 *
 * The ID of the newest seen update is persisted in localStorage under
 * `CHANGELOG_STORAGE_KEY`. Updates are ordered newest-first, so the unread
 * count equals the index of the last-seen entry (or full list length for new visitors).
 */
export function useProductUpdates(): UseProductUpdatesResult {
  const [lastSeenId, setLastSeenId] = useLocalStorage<string | null>(CHANGELOG_STORAGE_KEY, null)
  const [updates, setUpdates] = useState<readonly ProductUpdate[]>(PRODUCT_UPDATES)
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)
  const controllerRef = useRef<AbortController | null>(null)

  const fetchUpdates = useCallback(async () => {
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller

    setIsLoading(true)
    setError(null)
    try {
      const response = await fetch(CHANGELOG_FEED_URL, { signal: controller.signal })
      if (!response.ok) {
        throw new Error(`HTTP error ${response.status}: ${response.statusText}`)
      }
      let data: unknown
      try {
        data = await response.json()
      } catch (parseError) {
        if (controller.signal.aborted) return
        throw new Error(
          parseError instanceof Error
            ? `Failed to parse changelog feed: ${parseError.message}`
            : 'Failed to parse changelog feed'
        )
      }
      if (controller.signal.aborted) return
      const normalized = normalizeProductUpdates(data)
      setUpdates(normalized.length > 0 ? normalized : PRODUCT_UPDATES)
    } catch (err) {
      if (controller.signal.aborted) return
      if (err instanceof Error && err.name === 'AbortError') return
      const message = err instanceof Error ? err.message : 'Failed to fetch changelog feed'
      setError(message)
      setUpdates(PRODUCT_UPDATES)
    } finally {
      if (!controller.signal.aborted) {
        setIsLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    fetchUpdates()
    return () => {
      controllerRef.current?.abort()
    }
  }, [fetchUpdates])

  const lastSeenIndex = lastSeenId !== null ? updates.findIndex((u) => u.id === lastSeenId) : -1

  const unreadCount = lastSeenIndex === -1 ? updates.length : lastSeenIndex

  const markAllRead = useCallback(() => {
    if (updates.length > 0) {
      setLastSeenId(updates[0].id)
    }
  }, [updates, setLastSeenId])

  return {
    updates,
    unreadCount,
    isLoading,
    error,
    markAllRead,
    refetch: fetchUpdates,
  }
}
