import { useCallback, useEffect, useRef, useState } from 'react'
import {
  apiFetch,
  ApiError,
  ApiSessionConflictError,
  getIdentityEpoch,
  type ApiFetchOptions,
} from '../api/client'
import { QUERY_CACHE_TTLS } from '../config/queryCache'
import { scrubPII } from '../lib/piiScrub'

// ── Cache ───────────────────────────────────────────────────────────────────

interface CacheEntry<T> {
  data: T
  lastUpdated: number
  ttlMs: number
  gcTimer: ReturnType<typeof setTimeout>
}

// Map iteration order doubles as the LRU order: an entry is re-inserted on
// every write and every cache hit, so the first key is the least recently used.
const cache = new Map<string, CacheEntry<unknown>>()
let maxEntries: number = QUERY_CACHE_TTLS.MAX_ENTRIES

/** Minimum interval between visibility-triggered revalidations per hook. */
const FOCUS_REFETCH_THROTTLE_MS = 5_000

function getCacheEntry<T>(key: string): CacheEntry<T> | undefined {
  return cache.get(key) as CacheEntry<T> | undefined
}

/** Marks an entry as most recently used. */
function touchCacheEntry(key: string): void {
  const entry = cache.get(key)
  if (!entry) return
  cache.delete(key)
  cache.set(key, entry)
}

function evictLeastRecentlyUsed(): void {
  while (cache.size > maxEntries) {
    const oldestKey = cache.keys().next().value as string
    const oldest = cache.get(oldestKey)
    if (oldest) clearTimeout(oldest.gcTimer)
    cache.delete(oldestKey)
  }
}

/**
 * Overrides the cache bound (defaults to `QUERY_CACHE_TTLS.MAX_ENTRIES`).
 * Shrinking it evicts least recently used entries immediately. Intended for
 * tests and for tuning at app start.
 */
export function setApiQueryCacheMaxEntries(limit: number): void {
  maxEntries = Math.max(1, Math.floor(limit))
  evictLeastRecentlyUsed()
}

/** Number of entries currently cached. */
export function getApiQueryCacheSize(): number {
  return cache.size
}

/** Whether `path` (with optional identity scope) is cached. Does not touch LRU order. */
export function hasApiQueryCacheEntry(path: string, identityKey?: string): boolean {
  return cache.has(makeCacheKey(path, identityKey))
}

function isAbortLikeError(err: unknown): boolean {
  return (
    (typeof DOMException !== 'undefined' && err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  )
}

function setCacheEntry<T>(
  key: string,
  data: T,
  ttlMs: number,
  gcTimeMs: number
): void {
  const previous = getCacheEntry<T>(key)
  if (previous) {
    clearTimeout(previous.gcTimer)
  }

  const gcTimer = setTimeout(() => {
    cache.delete(key)
  }, gcTimeMs)
  cache.delete(key)
  cache.set(key, { data, lastUpdated: Date.now(), ttlMs, gcTimer })
  evictLeastRecentlyUsed()
}

function isCacheFresh(key: string, staleTimeMs: number): boolean {
  const entry = getCacheEntry(key)
  if (!entry) return false
  return Date.now() - entry.lastUpdated < staleTimeMs
}

function isCacheExpired(key: string): boolean {
  const entry = getCacheEntry(key)
  if (!entry) return true
  return Date.now() - entry.lastUpdated >= entry.ttlMs
}

function evictIfExpired<T>(key: string): CacheEntry<T> | undefined {
  const entry = getCacheEntry<T>(key)
  if (entry && isCacheExpired(key)) {
    clearTimeout(entry.gcTimer)
    cache.delete(key)
    return undefined
  }
  return entry
}

function makeCacheKey(path: string, identityKey?: string): string {
  return identityKey === undefined ? path : `${path}\u0000${identityKey}`
}

// ── Public API ──────────────────────────────────────────────────────────────

export interface UseApiQueryOptions<T = unknown> {
  /** Set `false` to skip the initial fetch. Default `true`. */
  enabled?: boolean
  /** Response validator passed through to `apiFetch` (see `ApiFetchOptions.validate`). */
  validate?: ApiFetchOptions<T>['validate']
  /**
   * Optional request function for typed operation wrappers. When provided it
   * replaces the raw `apiFetch(path, …)` call while the `path` argument is
   * still used as the cache key.
   */
  fetcher?: (options: {
    signal: AbortSignal
    identityEpoch?: number
  }) => Promise<T>
  /**
   * Maps the (validated, PII-scrubbed) response to the cached value. Throwing
   * surfaces the error (an `ApiError` is kept as is) and nothing is cached.
   */
  transform?: (value: unknown) => T
  /** Converts a non-`ApiError` failure into the `ApiError` exposed as `error`. */
  mapError?: (error: unknown) => ApiError
  /** Revalidate stale data when the browser reconnects. Default `true`. */
  refetchOnReconnect?: boolean
  /** Revalidate stale data when the tab becomes visible. Default `true`. */
  refetchOnWindowFocus?: boolean
  /** Time in ms before cached data is considered stale. */
  staleTimeMs?: number
  /** Time in ms before stale cached data is no longer served. */
  ttlMs?: number
  /** Time in ms before an unused cache entry is garbage-collected. */
  gcTimeMs?: number
  /** Additional identity scope for cached data, such as wallet and network. */
  identityKey?: string
}

export interface UseApiQueryResult<T> {
  data: T | undefined
  isLoading: boolean
  error: ApiError | null
  /** Whether the current data is stale-while-revalidating or expired. */
  isStale: boolean
  /** Force a re-fetch, bypassing stale-time checks. */
  refetch: () => Promise<void>
}

/**
 * Type-safe, cache-aware wrapper around `apiFetch` for GET requests.
 *
 * Automatically manages loading/error states, caches responses keyed by the
 * API path (and optional identity scope), and serves cached data within the
 * configured `staleTimeMs`. An in-flight request is aborted when the component
 * unmounts, becomes disabled, or a new fetch supersedes it.
 *
 * @param path    API path passed to `apiFetch` (e.g. `'/trust-score/GABC…'`).
 * @param options `{ enabled, staleTimeMs, ttlMs, gcTimeMs, identityKey }`.
 *
 * @example
 * ```tsx
 * const { data, isLoading, error } = useApiQuery<TrustScore>(
 *   `/trust-score/${address}`,
 * )
 * ```
 */
export function useApiQuery<T>(
  path: string,
  options: UseApiQueryOptions<T> = {}
): UseApiQueryResult<T> {
  const {
    enabled = true,
    refetchOnReconnect = true,
    refetchOnWindowFocus = true,
    staleTimeMs = QUERY_CACHE_TTLS.STALE_TIME_MS,
    ttlMs = QUERY_CACHE_TTLS.DEFAULT_TTL_MS,
    gcTimeMs = QUERY_CACHE_TTLS.GC_TIME_MS,
    identityKey,
  } = options
  // Callbacks are read through a ref so inline functions do not re-trigger fetches.
  const callbacksRef = useRef({
    validate: options.validate,
    transform: options.transform,
    mapError: options.mapError,
    fetcher: options.fetcher,
  })
  callbacksRef.current = {
    validate: options.validate,
    transform: options.transform,
    mapError: options.mapError,
    fetcher: options.fetcher,
  }
  const queryKey = makeCacheKey(path, identityKey)

  const [dataState, setDataState] = useState<{ key: string; value: T } | undefined>(() => {
    const cached = evictIfExpired<T>(queryKey)
    return cached ? { key: queryKey, value: cached.data } : undefined
  })
  const [errorState, setErrorState] = useState<{ key: string; value: ApiError } | undefined>()
  const [loadingState, setLoadingState] = useState({ key: queryKey, value: enabled })
  const [staleState, setStaleState] = useState(() => {
    const cached = evictIfExpired<T>(queryKey)
    return { key: queryKey, value: cached !== undefined && !isCacheFresh(queryKey, staleTimeMs) }
  })

  const mountedRef = useRef(true)
  const runIdRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)
  const lastFocusRefetchRef = useRef<number | null>(null)
  const pathRef = useRef(path)
  pathRef.current = path
  const identityKeyRef = useRef(identityKey)
  identityKeyRef.current = identityKey

  // Cleanup: mark unmounted, abort any in-flight request
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      abortRef.current?.abort('unmounted')
      abortRef.current = null
    }
  }, [])

  const fetch = useCallback(
    async (bypassCache = false): Promise<void> => {
      const currentPath = pathRef.current
      const currentQueryKey = makeCacheKey(currentPath, identityKeyRef.current)
      let serveStaleInBackground = false

      // Serve from cache unless bypassed
      if (!bypassCache) {
        const cached = evictIfExpired<T>(currentQueryKey)
        if (cached && isCacheFresh(currentQueryKey, staleTimeMs)) {
          touchCacheEntry(currentQueryKey)
          setDataState({ key: currentQueryKey, value: cached.data })
          setStaleState({ key: currentQueryKey, value: false })
          setErrorState(undefined)
          setLoadingState({ key: currentQueryKey, value: false })
          return
        }
        if (cached) {
          setDataState({ key: currentQueryKey, value: cached.data })
          setStaleState({ key: currentQueryKey, value: true })
          setLoadingState({ key: currentQueryKey, value: false })
          serveStaleInBackground = true
        }
      } else {
        evictIfExpired<T>(currentQueryKey)
      }

      // Offline guard
      if (typeof window !== 'undefined' && !window.navigator.onLine) {
        setLoadingState({ key: currentQueryKey, value: false })
        return
      }

      // Abort any previous in-flight request for this hook
      abortRef.current?.abort('superseded')
      const controller = new AbortController()
      abortRef.current = controller

      const currentRunId = ++runIdRef.current
      if (!serveStaleInBackground) {
        setLoadingState({ key: currentQueryKey, value: true })
        setErrorState(undefined)
      }
      const identityEpoch =
        identityKeyRef.current === undefined ? undefined : getIdentityEpoch()

      const { validate, transform, mapError, fetcher } = callbacksRef.current
      try {
        const result = fetcher
          ? await fetcher({
              signal: controller.signal,
              ...(identityEpoch === undefined ? {} : { identityEpoch }),
            })
          : await apiFetch<T>(currentPath, {
              signal: controller.signal,
              ...(identityEpoch === undefined ? {} : { identityEpoch }),
              ...(validate === undefined ? {} : { validate }),
            })
        if (controller.signal.aborted) return
        // Keep the cache as a safe boundary: callers receive the same
        // sanitized value that is stored, so PII cannot leak through the
        // query hook before it reaches the cache.
        const scrubbed = scrubPII(result)
        const sanitized = (transform ? transform(scrubbed) : scrubbed) as T

        if (mountedRef.current && currentRunId === runIdRef.current) {
          setDataState({ key: currentQueryKey, value: sanitized })
          setCacheEntry(currentQueryKey, sanitized, ttlMs, gcTimeMs)
          setStaleState({ key: currentQueryKey, value: false })
          setErrorState(undefined)
        }
      } catch (err) {
        if (controller.signal.aborted || isAbortLikeError(err)) return
        if (identityKeyRef.current !== undefined && err instanceof ApiSessionConflictError) return

        if (mountedRef.current && currentRunId === runIdRef.current) {
          setErrorState({
            key: currentQueryKey,
            value:
              err instanceof ApiError
                ? err
                : mapError
                  ? mapError(err)
                  : new ApiError(0, String(err)),
          })
        }
      } finally {
        if (mountedRef.current && currentRunId === runIdRef.current) {
          setLoadingState({ key: currentQueryKey, value: false })
        }
      }
    },
    [staleTimeMs, ttlMs, gcTimeMs]
  )

  // Initial fetch
  useEffect(() => {
    if (enabled) {
      void fetch(false)
    } else {
      abortRef.current?.abort('disabled')
      runIdRef.current += 1
      setLoadingState({ key: queryKey, value: false })
    }
  }, [enabled, fetch, queryKey])

  // Revalidate stale cache entries after reconnecting or returning to the tab.
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return

    const refetchIfStale = () => {
      if (isCacheFresh(queryKey, staleTimeMs)) return
      void fetch(false)
    }
    const handleOnline = () => refetchIfStale()
    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return
      if (isCacheFresh(queryKey, staleTimeMs)) return

      const now = Date.now()
      if (
        lastFocusRefetchRef.current !== null &&
        now - lastFocusRefetchRef.current < FOCUS_REFETCH_THROTTLE_MS
      ) {
        return
      }
      lastFocusRefetchRef.current = now
      void fetch(false)
    }

    if (refetchOnReconnect) window.addEventListener('online', handleOnline)
    if (refetchOnWindowFocus) {
      document.addEventListener('visibilitychange', handleVisibilityChange)
    }

    return () => {
      if (refetchOnReconnect) window.removeEventListener('online', handleOnline)
      if (refetchOnWindowFocus) {
        document.removeEventListener('visibilitychange', handleVisibilityChange)
      }
    }
  }, [enabled, fetch, queryKey, refetchOnReconnect, refetchOnWindowFocus, staleTimeMs])

  const data = dataState?.key === queryKey ? dataState.value : undefined
  const error = errorState?.key === queryKey ? errorState.value : null
  const isLoading = enabled && (loadingState.key !== queryKey || loadingState.value)
  const isStale =
    staleState.key === queryKey
      ? staleState.value
      : evictIfExpired<T>(queryKey) !== undefined &&
        !isCacheFresh(queryKey, staleTimeMs)

  return { data, isLoading, error, isStale, refetch: () => fetch(true) }
}

/**
 * Invalidate a single cached entry so the next mount or refetch re-fetches.
 *
 * @example
 * ```ts
 * invalidateApiQuery('/trust-score/GABC…')
 * ```
 */
export function invalidateApiQuery(path: string, identityKey?: string): void {
  const key = makeCacheKey(path, identityKey)
  const entry = cache.get(key)
  if (entry) clearTimeout(entry.gcTimer)
  cache.delete(key)
}

/**
 * Clear the entire API query cache. Useful in tests.
 */
export function clearApiQueryCache(): void {
  for (const entry of cache.values()) {
    clearTimeout(entry.gcTimer)
  }
  cache.clear()
}
