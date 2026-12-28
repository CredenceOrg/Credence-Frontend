import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

export type InfiniteQueryPage<TItem, TCursor> = {
  items: TItem[]
  nextCursor: TCursor | null
}

export type InfiniteQueryFetchPageOptions = {
  signal: AbortSignal
}

type InfiniteQueryOptions<TItem, TCursor> = {
  queryKey: string
  /**
   * Loads a single page. Receives the cursor to request (`null` for the first
   * page) and an `AbortSignal` that is aborted as soon as the request is
   * superseded by a query-key change, a `refetch()`, or unmount. Callers that
   * ignore the second argument keep working.
   */
  fetchPage: (
    cursor: TCursor | null,
    options: InfiniteQueryFetchPageOptions
  ) => Promise<InfiniteQueryPage<TItem, TCursor>>
}

export type InfiniteQueryState<TItem> = {
  data: TItem[]
  status: 'idle' | 'loading' | 'success' | 'error'
  error: Error | null
  hasNextPage: boolean
  isFetchingNextPage: boolean
  fetchNextPage: () => Promise<void>
  refetch: () => Promise<void>
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  )
}

export function useInfiniteQuery<TItem, TCursor>({
  queryKey,
  fetchPage,
}: InfiniteQueryOptions<TItem, TCursor>): InfiniteQueryState<TItem> {
  const [items, setItems] = useState<TItem[]>([])
  const [cursor, setCursor] = useState<TCursor | null>(null)
  const [status, setStatus] = useState<InfiniteQueryState<TItem>['status']>('idle')
  const [error, setError] = useState<Error | null>(null)
  const [hasNextPage, setHasNextPage] = useState(true)
  const [isFetchingNextPage, setIsFetchingNextPage] = useState(false)
  const requestedCursorsRef = useRef<Set<string>>(new Set())

  // Every queryKey (and every refetch) starts a new generation. State updates
  // are only applied while the generation that issued them is still current.
  const generationRef = useRef(0)
  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  // Keep the fetcher fresh without letting its identity drive reloading, so
  // callers may pass an inline function literal.
  const fetchPageRef = useRef(fetchPage)
  useEffect(() => {
    fetchPageRef.current = fetchPage
  })

  const resetToNewGeneration = () => {
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    generationRef.current += 1
    requestedCursorsRef.current.clear()

    setItems([])
    setCursor(null)
    setHasNextPage(true)
    setError(null)
    setStatus('loading')
  }

  const loadPage = useCallback(
    async (nextCursor: TCursor | null, options?: { reset?: boolean }) => {
      if (options?.reset) {
        resetToNewGeneration()
      }

      const controller = controllerRef.current
      const generation = generationRef.current
      if (!controller) {
        return
      }

      const isCurrent = () => mountedRef.current && generation === generationRef.current

      const key = `${queryKey}:${String(nextCursor)}`
      if (requestedCursorsRef.current.has(key)) {
        return
      }

      requestedCursorsRef.current.add(key)
      setStatus('loading')
      setError(null)
      setIsFetchingNextPage(true)

      try {
        const page = await fetchPageRef.current(nextCursor, { signal: controller.signal })
        if (!isCurrent()) {
          return
        }

        setItems((current) => {
          if (nextCursor === null) {
            return page.items
          }

          return [...current, ...page.items]
        })
        setHasNextPage(page.nextCursor !== null)
        setCursor(page.nextCursor)
        setStatus('success')
      } catch (err) {
        if (!isCurrent() || isAbortError(err)) {
          return
        }

        requestedCursorsRef.current.delete(key)
        setError(err instanceof Error ? err : new Error('Failed to fetch page'))
        setStatus('error')
      } finally {
        if (isCurrent()) {
          setIsFetchingNextPage(false)
        }
      }
    },
    [queryKey]
  )

  // Only the queryKey reloads data: a new key aborts any in-flight page of the
  // previous key, discards its cursors and resets the visible state.
  useEffect(() => {
    void loadPage(null, { reset: true })

    return () => {
      controllerRef.current?.abort()
    }
  }, [loadPage, queryKey])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const fetchNextPage = useCallback(async () => {
    if (!hasNextPage || isFetchingNextPage) {
      return
    }

    await loadPage(cursor)
  }, [cursor, hasNextPage, isFetchingNextPage, loadPage])

  const refetch = useCallback(async () => {
    await loadPage(null, { reset: true })
  }, [loadPage])

  return useMemo(
    () => ({
      data: items,
      status,
      error,
      hasNextPage,
      isFetchingNextPage,
      fetchNextPage,
      refetch,
    }),
    [error, fetchNextPage, hasNextPage, isFetchingNextPage, items, refetch, status]
  )
}
