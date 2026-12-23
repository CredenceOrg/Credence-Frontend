import { ApiError } from '../api/client'
import type { TrustScore } from '../api/types'
import { validateTrustScore } from '../api/validators'
import { useSettings } from '../context/SettingsContext'
import { isValidStellarAddress } from '@/lib/stellar'
import { normalizeTrustScore } from '@/lib/trustScore'
import { useApiLookup } from './useApiLookup'

export interface UseTrustScoreResult {
  /** Trust score payload from `GET /trust-score/:address`, or null before/after a failed fetch. */
  data: TrustScore | null
  /** True while a validated lookup request is in flight. */
  isLoading: boolean
  /** Last fetch failure, excluding intentional AbortError cancellations. */
  error: ApiError | null
  /** Re-runs the lookup for the current address when it passes Stellar validation. */
  refetch: () => void
}

export function trustScorePath(address: string): string {
  return `/trust-score/${encodeURIComponent(address)}`
}

function toTrustScore(value: unknown): TrustScore {
  const normalized = normalizeTrustScore(value as TrustScore)
  if (!normalized) throw new ApiError(0, 'Malformed trust score response')
  return normalized
}

function toTrustScoreError(): ApiError {
  return new ApiError(0, 'Unexpected error while fetching trust score')
}

/**
 * Loads trust score data for a Stellar public key via the Credence API.
 *
 * Expects {@link TrustScore} from `src/api/types.ts`:
 * `{ address, score, tier, attestations, updatedAt }`.
 *
 * Does not fetch automatically — call {@link UseTrustScoreResult.refetch} after the
 * user submits a lookup (or when the address in the URL changes). Invalid or empty
 * addresses are ignored.
 *
 * Backed by the shared `useApiQuery` cache (keyed by path and network): the first
 * lookup of an address reuses a fresh cached result, so moving between Dashboard,
 * Trust Score and Trust Summary for the same address makes one request within the
 * stale time. Calling `refetch` again for the same address forces a new request.
 * Superseded and unmounted requests are aborted. Changing the network resets the
 * lookup.
 */
export function useTrustScore(address: string): UseTrustScoreResult {
  const { network } = useSettings()
  return useApiLookup<TrustScore>(address, {
    buildPath: trustScorePath,
    isValidTarget: isValidStellarAddress,
    identityKey: network,
    validate: validateTrustScore,
    transform: toTrustScore,
    mapError: toTrustScoreError,
  })
}
