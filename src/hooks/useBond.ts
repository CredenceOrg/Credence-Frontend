import { ApiError } from '../api/client'
import { getBond } from '../api/operations'
import type { Bond } from '../api/types'
import { useSettings } from '../context/SettingsContext'
import { useApiQuery } from './useApiQuery'

export interface UseBondResult {
  /** Bond payload from `GET /bonds/:id`, or null before/after a failed fetch. */
  data: Bond | null
  /** True while a bond lookup request is in flight. */
  isLoading: boolean
  /** Last fetch failure, excluding intentional AbortError cancellations. */
  error: ApiError | null
  /** Re-runs the lookup for the current bond ID (bypassing the cache). */
  refetch: () => void
}

function toBondError(error: unknown): ApiError {
  return new ApiError(
    0,
    error instanceof Error ? error.message : 'Unexpected error while fetching bond'
  )
}

/**
 * Loads a single bond by ID via `GET /bonds/:id` through the shared
 * `useApiQuery` cache (identity scoped by network).
 *
 * Fetches automatically when `id` is provided; the request is aborted when `id`
 * changes, `refetch` supersedes it, or the component unmounts.
 */
export function useBond(id: string | undefined): UseBondResult {
  const { network } = useSettings()
  const trimmedId = id?.trim() ?? ''
  const query = useApiQuery<Bond>(`/bonds/${encodeURIComponent(trimmedId)}`, {
    enabled: trimmedId !== '',
    identityKey: network,
    fetcher: (clientOptions) => getBond({ id: trimmedId }, clientOptions),
    mapError: toBondError,
  })

  if (!trimmedId) {
    return { data: null, isLoading: false, error: null, refetch: () => {} }
  }
  return {
    data: query.error ? null : (query.data ?? null),
    isLoading: query.isLoading,
    error: query.error,
    refetch: () => void query.refetch(),
  }
}
