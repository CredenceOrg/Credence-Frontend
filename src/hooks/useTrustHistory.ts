import { ApiError } from '../api/client'
import { getTrustScoreHistory } from '../api/operations'
import type { TrustScoreHistoryPoint } from '../api/types'
import { useSettings } from '../context/SettingsContext'
import { isValidStellarAddress } from '@/lib/stellar'
import { useApiQuery } from './useApiQuery'

export interface UseTrustHistoryResult {
  data: TrustScoreHistoryPoint[]
  isLoading: boolean
  error: ApiError | null
  refetch: () => void
}

const EMPTY: TrustScoreHistoryPoint[] = []

function toHistoryError(): ApiError {
  return new ApiError(0, 'Unexpected error while fetching trust score history')
}

/**
 * Loads the trust score history for a Stellar address through the shared
 * `useApiQuery` cache. Fetches automatically when `enabled` and the address is
 * valid; an invalid address or `enabled = false` yields an empty list.
 */
export function useTrustHistory(address: string, enabled = true): UseTrustHistoryResult {
  const { network } = useSettings()
  const target = address.trim()
  const active = enabled && isValidStellarAddress(target)
  const query = useApiQuery<TrustScoreHistoryPoint[]>(
    `/trust-score/${encodeURIComponent(target)}/history`,
    {
      enabled: active,
      identityKey: network,
      fetcher: async (clientOptions) => {
        const response = await getTrustScoreHistory({ address: target }, clientOptions)
        return response.points
      },
      mapError: toHistoryError,
    }
  )

  if (!active) {
    return { data: EMPTY, isLoading: false, error: null, refetch: () => {} }
  }
  return {
    data: query.error ? EMPTY : (query.data ?? EMPTY),
    isLoading: query.isLoading,
    error: query.error,
    refetch: () => void query.refetch(),
  }
}
