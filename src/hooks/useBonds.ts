import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, ApiSessionConflictError, getIdentityEpoch } from '../api/client'
import { listBonds } from '../api/operations'
import type { Bond } from '../api/types'
import { useSettings } from '../context/SettingsContext'
import { useWallet } from '../context/WalletContext'

/**
 * Fixed page size for every request: the maximum allowed by `LimitParam` in
 * `openapi.yaml`. It must remain stable across cursor requests.
 */
export const PAGE_SIZE = 100

/**
 * Hard ceiling on the number of pages fetched for one list.
 *
 * Guarantees termination when a server never stops returning a `nextCursor`
 * (a cursor loop): once reached, the hook reports end-of-stream.
 */
export const MAX_PAGES = 100

/**
 * Lower ceiling for `fetchAll`, which walks pages back to back. The client-side
 * limiter (`DEFAULT_API_RATE_LIMIT`) allows 20 requests per 5 seconds for the
 * whole app, so a background walk may use at most half of that budget.
 */
export const MAX_AUTO_PAGES = 10

const NO_BONDS: Bond[] = []

interface LoadedPages {
  /** Wallet + network the pages belong to; never shown for another identity. */
  key: string
  bonds: Bond[]
  droppedCount: number
  pageCount: number
  nextCursor?: string
}

interface RequestState {
  key: string
  phase: 'idle' | 'initial' | 'more'
  error: ApiError | null
  loadMoreError: ApiError | null
}

export interface UseBondsResult {
  /** Valid bonds from every page loaded so far, in server order. */
  data: Bond[]
  /** True while the first page is loading. */
  isLoading: boolean
  /** Failure of the first page. Later pages report `loadMoreError` instead. */
  error: ApiError | null
  refetch: () => Promise<void>
  /** True when another page exists and the `MAX_PAGES` guard was not reached. */
  hasMore: boolean
  /** Append the next page. No-op while a request is running or at end-of-stream. */
  loadMore: () => Promise<void>
  isLoadingMore: boolean
  /** Failure of a later page. Bonds already loaded stay in `data`. */
  loadMoreError: ApiError | null
  /** Number of malformed rows left out of `data`. */
  droppedCount: number
}

export interface UseBondsOptions {
  /**
   * Set `false` to skip fetching entirely (e.g. a background feature that is
   * switched off). Defaults to `true`; a connected wallet is still required.
   */
  enabled?: boolean
  /** Load pages automatically (bounded by `MAX_AUTO_PAGES`) instead of waiting for `loadMore`. */
  fetchAll?: boolean
}

/** The payload is untrusted: check the fields the UI cannot render without. */
function isValidBond(bond: Bond | null | undefined): bond is Bond {
  if (!bond || typeof bond.id !== 'string' || bond.id === '') return false
  if (typeof bond.status !== 'string') return false
  if (typeof bond.amount !== 'string' || bond.amount.trim() === '') return false
  const amount = Number(bond.amount)
  return Number.isFinite(amount) && amount >= 0
}

function canLoadMore(pages: LoadedPages): boolean {
  return pages.nextCursor !== undefined && pages.pageCount < MAX_PAGES
}

async function fetchNextPage(pages: LoadedPages, signal: AbortSignal): Promise<LoadedPages> {
  const response = await listBonds(
    { limit: PAGE_SIZE, cursor: pages.nextCursor },
    { signal, identityEpoch: getIdentityEpoch() }
  )
  if (!Array.isArray(response?.items)) {
    throw new ApiError(502, 'Invalid bond list response')
  }

  const valid = response.items.filter(isValidBond)
  // Pages can overlap when bonds are created between requests (or the server
  // repeats a cursor), so keep one row per id.
  const byId = new Map(pages.bonds.map((bond) => [bond.id, bond]))
  for (const bond of valid) {
    if (!byId.has(bond.id)) byId.set(bond.id, bond)
  }

  return {
    key: pages.key,
    bonds: [...byId.values()],
    droppedCount: pages.droppedCount + response.items.length - valid.length,
    pageCount: pages.pageCount + 1,
    nextCursor: response.nextCursor || undefined,
  }
}

/** Cursor-paginated bonds of the connected wallet. */
export function useBonds(options: UseBondsOptions = {}): UseBondsResult {
  const { enabled = true, fetchAll = false } = options
  const { address, network: walletNetwork } = useWallet()
  const { network: settingsNetwork } = useSettings()
  const identityKey = `${walletNetwork || settingsNetwork}:${address}`
  const active = enabled && Boolean(address)

  const [pages, setPages] = useState<LoadedPages | null>(null)
  const [request, setRequest] = useState<RequestState | null>(null)
  const pagesRef = useRef<LoadedPages | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const load = useCallback(
    async (start: LoadedPages): Promise<void> => {
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller

      const update = (patch: Partial<RequestState>) =>
        setRequest({
          key: start.key,
          phase: 'idle',
          error: null,
          loadMoreError: null,
          ...patch,
        })

      let current = start
      try {
        do {
          update({ phase: current.pageCount === 0 ? 'initial' : 'more' })
          const next = await fetchNextPage(current, controller.signal)
          if (controller.signal.aborted) return
          current = next
          pagesRef.current = next
          setPages(next)
        } while (fetchAll && canLoadMore(current) && current.pageCount < MAX_AUTO_PAGES)
        update({})
      } catch (err) {
        if (controller.signal.aborted) return
        // The identity changed mid-request; the new identity loads its own list.
        if (err instanceof ApiSessionConflictError) {
          update({})
          return
        }
        const error =
          err instanceof ApiError ? err : new ApiError(0, 'Unexpected error loading bonds')
        update(current.pageCount === 0 ? { error } : { loadMoreError: error })
      } finally {
        if (abortRef.current === controller) abortRef.current = null
      }
    },
    [fetchAll]
  )

  const refetch = useCallback(
    () => load({ key: identityKey, bonds: [], droppedCount: 0, pageCount: 0 }),
    [load, identityKey]
  )

  const loadMore = useCallback(async () => {
    const loaded = pagesRef.current
    if (abortRef.current || loaded?.key !== identityKey || !canLoadMore(loaded)) return
    await load(loaded)
  }, [load, identityKey])

  useEffect(() => {
    if (!active) return
    void refetch()
    return () => {
      abortRef.current?.abort()
      abortRef.current = null
    }
  }, [active, refetch])

  // State from a previous identity is ignored during render, so it is never
  // visible in the frame before the effect above starts the new request.
  const visiblePages = active && pages?.key === identityKey ? pages : null
  const visibleRequest = active && request?.key === identityKey ? request : null

  return {
    data: visiblePages?.bonds ?? NO_BONDS,
    isLoading: active && (visibleRequest === null || visibleRequest.phase === 'initial'),
    error: visibleRequest?.error ?? null,
    refetch,
    hasMore: visiblePages !== null && canLoadMore(visiblePages),
    loadMore,
    isLoadingMore: visibleRequest?.phase === 'more',
    loadMoreError: visibleRequest?.loadMoreError ?? null,
    droppedCount: visiblePages?.droppedCount ?? 0,
  }
}
