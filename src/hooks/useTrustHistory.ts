import { ApiError } from '../api/client'
import type { TrustScoreHistory, TrustScoreHistoryPoint } from '../api/types'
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

export function normalizeHistory(input: unknown): TrustScoreHistoryPoint[] | null {
  if (!input || typeof input !== 'object') return null
  const candidate = input as Partial<TrustScoreHistory>
  if (!Array.isArray(candidate.points)) return null

  const points: TrustScoreHistoryPoint[] = []
  for (const point of candidate.points) {
    if (
      !point ||
      typeof point !== 'object' ||
      typeof point.score !== 'number' ||
      !Number.isFinite(point.score) ||
      typeof point.recordedAt !== 'string'
    ) {
      return null
    }
    points.push({
      score: Math.min(1000, Math.max(0, point.score)),
      recordedAt: point.recordedAt,
    })
  }
  return points.sort((left, right) =>
    new Date(left.recordedAt).getTime() - new Date(right.recordedAt).getTime()
  )
}

function toHistory(value: unknown): TrustScoreHistoryPoint[] {
  const normalized = normalizeHistory(value)
  if (!normalized) throw new ApiError(0, 'Malformed trust score history response')
  return normalized
}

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
      transform: toHistory,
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
