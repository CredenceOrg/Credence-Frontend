import { ApiError } from '../api/client'
import type { ActivityItem } from '../components/ActivityTimeline'
import { useSettings } from '../context/SettingsContext'
import { useApiLookup } from './useApiLookup'

/**
 * Concurrency contract for `useActivity`.
 *
 * The hook is backed by the shared `useApiQuery` cache, which owns request
 * bookkeeping:
 *
 * - **Serialization:** every request carries a run id; a superseded response is
 *   discarded (last writer wins).
 * - **Abort:** a new request aborts the previous one, and unmounting aborts the
 *   in-flight request. `AbortError` never surfaces as user-visible error state.
 * - **Failure:** a rejected or failed request clears data to the empty default
 *   and surfaces the error.
 * - **Retry:** `refetch()` for the address already looked up forces a new
 *   request and clears the error first.
 * - **Cache:** the first lookup of an address reuses a fresh cached result
 *   (key `/activity/{address}`, identity `network:address`).
 */

export interface UseActivityResult {
  data: ActivityItem[]
  isLoading: boolean
  error: ApiError | null
  refetch: () => void
}

const EMPTY: ActivityItem[] = []

function toActivityItems(value: unknown): ActivityItem[] {
  const items = (value as { items?: unknown } | null)?.items
  if (!Array.isArray(items)) throw new ApiError(0, 'Malformed activity response')
  return items as ActivityItem[]
}

function toActivityError(): ApiError {
  return new ApiError(0, 'Unexpected error loading activity')
}

/**
 * Fetches activity timeline items for a given Stellar address.
 *
 * Does **not** fetch automatically on mount — call `refetch()` after the
 * user submits a lookup. An empty address is a no-op.
 */
export function useActivity(address: string): UseActivityResult {
  const { network } = useSettings()
  const trimmed = address.trim()
  const result = useApiLookup<ActivityItem[]>(address, {
    buildPath: (target) => `/activity/${encodeURIComponent(target)}`,
    isValidTarget: (target) => target.length > 0,
    identityKey: `${network}:${trimmed}`,
    transform: toActivityItems,
    mapError: toActivityError,
  })
  return { ...result, data: result.data ?? EMPTY }
}
