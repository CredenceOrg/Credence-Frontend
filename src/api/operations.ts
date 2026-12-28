/**
 * Typed operation wrappers for every endpoint declared in `/openapi.yaml`.
 *
 * Each function maps 1:1 to an OpenAPI `operationId`, builds and encodes the
 * path/query string from generated parameter types, and delegates transport,
 * rate-limiting, session-epoch checks, and runtime validation to `apiFetch`.
 *
 * When a new operation is added to `openapi.yaml`, add a matching wrapper here
 * and register it in `apiOperations` — `src/api/operations.test.ts` fails if
 * any spec operation is left unwrapped.
 */

import { apiFetch, type ApiFetchOptions } from './client'
import {
  validateActivityList,
  validateAttestation,
  validateAttestationList,
  validateBond,
  validateBondList,
  validateTransactionList,
  validateTrustScore,
  validateTrustScoreHistory,
} from './validators'
import type {
  ApiPathParams,
  ApiQueryParams,
  ApiRequestBody,
  ApiResponse,
  operations,
} from './types'

/** Per-request client options accepted by operation wrappers (method/body are owned by the wrapper). */
export type OperationOptions<T> = Omit<ApiFetchOptions<T>, 'method' | 'body'>

function buildQueryString(params?: Record<string, string | number | boolean | undefined>): string {
  if (!params) return ''
  const searchParams = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      searchParams.set(key, String(value))
    }
  }
  const query = searchParams.toString()
  return query ? `?${query}` : ''
}

/** `GET /trust-score/{address}` — Retrieve trust score for a Stellar address. */
export function getTrustScore(
  params: ApiPathParams<operations['getTrustScore']>,
  options?: OperationOptions<ApiResponse<operations['getTrustScore']>>
): Promise<ApiResponse<operations['getTrustScore']>> {
  return apiFetch<ApiResponse<operations['getTrustScore']>>(
    `/trust-score/${encodeURIComponent(params.address)}`,
    { ...options, validate: validateTrustScore }
  )
}

/** `GET /trust-score/{address}/history` — Retrieve trust score history for a Stellar address. */
export function getTrustScoreHistory(
  params: ApiPathParams<operations['getTrustScoreHistory']>,
  options?: OperationOptions<ApiResponse<operations['getTrustScoreHistory']>>
): Promise<ApiResponse<operations['getTrustScoreHistory']>> {
  return apiFetch<ApiResponse<operations['getTrustScoreHistory']>>(
    `/trust-score/${encodeURIComponent(params.address)}/history`,
    { ...options, validate: validateTrustScoreHistory }
  )
}

/** `GET /transactions` — List recent protocol transactions. */
export function listTransactions(
  params?: ApiQueryParams<operations['listTransactions']>,
  options?: OperationOptions<ApiResponse<operations['listTransactions']>>
): Promise<ApiResponse<operations['listTransactions']>> {
  return apiFetch<ApiResponse<operations['listTransactions']>>(
    `/transactions${buildQueryString(params)}`,
    { ...options, validate: validateTransactionList }
  )
}

/** `GET /bonds` — List bonds for the authenticated wallet. */
export function listBonds(
  params?: ApiQueryParams<operations['listBonds']>,
  options?: OperationOptions<ApiResponse<operations['listBonds']>>
): Promise<ApiResponse<operations['listBonds']>> {
  return apiFetch<ApiResponse<operations['listBonds']>>(
    `/bonds${buildQueryString(params)}`,
    { ...options, validate: validateBondList }
  )
}

/** `GET /bonds/{id}` — Retrieve a single bond by ID. */
export function getBond(
  params: ApiPathParams<operations['getBond']>,
  options?: OperationOptions<ApiResponse<operations['getBond']>>
): Promise<ApiResponse<operations['getBond']>> {
  return apiFetch<ApiResponse<operations['getBond']>>(
    `/bonds/${encodeURIComponent(params.id)}`,
    { ...options, validate: validateBond }
  )
}

/** `GET /activity/{address}` — Retrieve activity timeline for a Stellar address. */
export function getActivity(
  params: ApiPathParams<operations['getActivity']>,
  options?: OperationOptions<ApiResponse<operations['getActivity']>>
): Promise<ApiResponse<operations['getActivity']>> {
  return apiFetch<ApiResponse<operations['getActivity']>>(
    `/activity/${encodeURIComponent(params.address)}`,
    { ...options, validate: validateActivityList }
  )
}

/** `GET /attestations` — List attestations. */
export function listAttestations(
  params?: ApiQueryParams<operations['listAttestations']>,
  options?: OperationOptions<ApiResponse<operations['listAttestations']>>
): Promise<ApiResponse<operations['listAttestations']>> {
  return apiFetch<ApiResponse<operations['listAttestations']>>(
    `/attestations${buildQueryString(params)}`,
    { ...options, validate: validateAttestationList }
  )
}

/** `POST /attestations` — Submit a new attestation. */
export function submitAttestation(
  body: ApiRequestBody<operations['submitAttestation']>,
  options?: OperationOptions<ApiResponse<operations['submitAttestation']>>
): Promise<ApiResponse<operations['submitAttestation']>> {
  return apiFetch<ApiResponse<operations['submitAttestation']>>('/attestations', {
    ...options,
    method: 'POST',
    body: { ...body },
    validate: validateAttestation,
  })
}

/** `PATCH /settings` — Update authenticated wallet settings. */
export function updateSettings(
  body: ApiRequestBody<operations['updateSettings']>,
  options?: OperationOptions<void>
): Promise<void> {
  return apiFetch<void>('/settings', {
    ...options,
    method: 'PATCH',
    body: { ...body },
  })
}

/**
 * Registry of all wrapped operations, statically checked against `keyof operations`
 * and verified at test time against every `operationId` in `openapi.yaml`.
 */
export const apiOperations = {
  getTrustScore,
  getTrustScoreHistory,
  listTransactions,
  listBonds,
  getBond,
  listAttestations,
  submitAttestation,
  getActivity,
  updateSettings,
} as const satisfies Record<keyof operations, (...args: never[]) => Promise<unknown>>

/**
 * Runtime response validators for every response-bearing operation.
 * Statically checked against `keyof operations` (except `updateSettings`, which
 * returns 204 No Content) and verified at test time against `openapi.yaml`.
 */
export const apiOperationValidators = {
  getTrustScore: validateTrustScore,
  getTrustScoreHistory: validateTrustScoreHistory,
  listTransactions: validateTransactionList,
  listBonds: validateBondList,
  getBond: validateBond,
  listAttestations: validateAttestationList,
  submitAttestation: validateAttestation,
  getActivity: validateActivityList,
} as const satisfies Record<
  Exclude<keyof operations, 'updateSettings'>,
  (payload: unknown) => unknown
>
