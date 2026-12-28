import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ApiError } from '../api/client'
import { useApiQuery, type UseApiQueryOptions } from './useApiQuery'

export interface UseApiLookupOptions<T> {
  /** Builds the API path for a (trimmed, valid) lookup target. */
  buildPath: (target: string) => string
  /** Whether a trimmed target may be looked up. Invalid targets are ignored. */
  isValidTarget: (target: string) => boolean
  /** Cache identity scope (for example the network). Changing it resets the lookup. */
  identityKey?: string
  /** Optional typed operation wrapper for the looked-up target. */
  fetcher?: (
    target: string,
    options: { signal: AbortSignal; identityEpoch?: number }
  ) => Promise<T>
  validate?: UseApiQueryOptions<T>['validate']
  transform?: UseApiQueryOptions<T>['transform']
  mapError?: UseApiQueryOptions<T>['mapError']
}

export interface UseApiLookupResult<T> {
  /** Data for the looked-up target, or `null` before a lookup and after a failure. */
  data: T | null
  isLoading: boolean
  error: ApiError | null
  /** Looks up the current target. */
  refetch: () => void
}

/**
 * Lookup-driven query on top of the shared `useApiQuery` cache.
 *
 * Nothing is fetched until `refetch()` is called. The first `refetch()` for a
 * target reads through the cache, so returning to a page for the same target
 * within the stale time does not hit the network. Calling `refetch()` again for
 * the target already looked up forces a network request (the caller asked to
 * refresh). Superseded requests are aborted by `useApiQuery`, and data is
 * cleared when a lookup fails so a stale result is never shown with an error.
 */
export function useApiLookup<T>(
  target: string,
  options: UseApiLookupOptions<T>
): UseApiLookupResult<T> {
  const { buildPath, isValidTarget, identityKey } = options
  const [requested, setRequested] = useState<string | null>(null)
  const fetcher = options.fetcher

  const query = useApiQuery<T>(requested === null ? '' : buildPath(requested), {
    enabled: requested !== null,
    identityKey,
    fetcher:
      fetcher && requested !== null
        ? (clientOptions) => fetcher(requested, clientOptions)
        : undefined,
    validate: options.validate,
    transform: options.transform,
    mapError: options.mapError,
  })

  // Latest values for the stable `refetch` callback, synced after each commit.
  const targetRef = useRef(target)
  const requestedRef = useRef(requested)
  const queryRefetchRef = useRef(query.refetch)
  const isValidRef = useRef(isValidTarget)
  useLayoutEffect(() => {
    targetRef.current = target
    requestedRef.current = requested
    queryRefetchRef.current = query.refetch
    isValidRef.current = isValidTarget
  })

  // A new identity scope (e.g. network change) invalidates the current lookup;
  // the caller looks up again explicitly, as before the cache existed.
  const identityRef = useRef(identityKey)
  useEffect(() => {
    if (identityRef.current === identityKey) return
    identityRef.current = identityKey
    setRequested(null)
  }, [identityKey])

  const refetch = useCallback(() => {
    const next = targetRef.current.trim()
    if (!isValidRef.current(next)) return
    if (requestedRef.current === next) {
      void queryRefetchRef.current()
      return
    }
    requestedRef.current = next
    setRequested(next)
  }, [])

  return {
    data: query.error ? null : (query.data ?? null),
    isLoading: query.isLoading,
    error: query.error,
    refetch,
  }
}
