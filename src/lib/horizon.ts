/**
 * @file horizon.ts
 * @description Lightweight, SSR-safe wrapper around the Stellar Horizon REST API.
 *
 * Provides the subset of Horizon we need without pulling in the full
 * `@stellar/stellar-sdk`. Every export guards against a non-browser environment
 * so importing this module is safe in SSR/test contexts.
 *
 * @see {@link https://developers.stellar.org/docs/horizon-api/reference/accounts-single}
 */

import type { CredenceNetwork } from './networkLabels'

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const HORIZON_URLS: Record<CredenceNetwork, string> = {
  public: 'https://horizon.stellar.org',
  test: 'https://horizon-testnet.stellar.org',
}

/** Circle's USDC issuer on each Stellar network. */
const USDC_ISSUERS: Record<CredenceNetwork, string> = {
  public: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
  test: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
}

const USDC_ASSET_CODE = 'USDC'

export function getUsdcIssuer(network: CredenceNetwork): string {
  return USDC_ISSUERS[network]
}

// ---------------------------------------------------------------------------
// Transaction reconciliation (issue #1440)
// ---------------------------------------------------------------------------

/** Outcome of a pending-transaction lookup against Horizon. */
export type HorizonTransactionLookup =
  | { status: 'found'; successful: boolean }
  | { status: 'notFound' }
  | { status: 'failed' }

/**
 * Looks up a single transaction by hash on the given Horizon network.
 *
 * - `found` — the transaction has been included in a ledger; `successful`
 *   reports whether the envelope's result code was 0 (tx succeeded).
 * - `notFound` — Horizon returned 404 (still pending or unknown hash).
 * - `failed` — transport / HTTP failure; callers should retry with backoff.
 */
export async function getTransaction(
  hash: string,
  network: CredenceNetwork,
  signal?: AbortSignal
): Promise<HorizonTransactionLookup> {
  if (typeof window === 'undefined') return { status: 'notFound' }

  const url = `${HORIZON_URLS[network]}/transactions/${encodeURIComponent(hash)}`

  let response: Response
  try {
    response = await fetch(url, { signal })
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err
    return { status: 'failed' }
  }

  if (response.status === 404) return { status: 'notFound' }

  if (!response.ok) return { status: 'failed' }

  const tx = (await response.json()) as { successful?: boolean }
  return { status: 'found', successful: tx.successful === true }
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Shape of a single balance entry in the Horizon accounts response. */
interface HorizonBalance {
  asset_type: string
  asset_code?: string
  asset_issuer?: string
  balance: string
}

/** Shape of the Horizon accounts response (subset we consume). */
interface HorizonAccount {
  balances: HorizonBalance[]
}

export interface HorizonAccountSequence {
  sequence: string
}

export interface HorizonResultCodes {
  transaction?: string
  operations?: string[]
}

interface HorizonTransactionResponse {
  hash?: string
  detail?: string
  extras?: {
    result_codes?: HorizonResultCodes
  }
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export class HorizonError extends Error {
  readonly status: number
  readonly resultCodes?: HorizonResultCodes

  constructor(status: number, message: string, resultCodes?: HorizonResultCodes) {
    super(message)
    this.name = 'HorizonError'
    this.status = status
    this.resultCodes = resultCodes
  }
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  )
}

async function fetchHorizon(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init)
  } catch (error) {
    if (isAbortError(error)) throw error
    throw new HorizonError(
      0,
      error instanceof Error ? `Horizon request failed: ${error.message}` : 'Horizon request failed.'
    )
  }
}

// ---------------------------------------------------------------------------
// Fetch helpers
// ---------------------------------------------------------------------------

/**
 * Fetches the USDC balance for a Stellar account from Horizon.
 *
 * Returns `0` when the account has no USDC trustline (asset not found).
 * Throws `HorizonError` on network/HTTP failures.
 *
 * @param address - Stellar public key (G…).
 * @param network - Active Stellar network (`'public'` or `'test'`).
 * @param signal  - Optional `AbortSignal` for cancellation.
 * @returns The USDC balance as a number.
 */
export async function fetchUsdcBalance(
  address: string,
  network: CredenceNetwork,
  signal?: AbortSignal
): Promise<number> {
  if (typeof window === 'undefined') return 0

  const horizonUrl = HORIZON_URLS[network]
  const url = `${horizonUrl}/accounts/${encodeURIComponent(address)}`

  const response = await fetch(url, { signal })

  if (!response.ok) {
    // 404 means the account doesn't exist on this network — treat as zero balance.
    if (response.status === 404) return 0
    throw new HorizonError(response.status, `Horizon request failed (${response.status})`)
  }

  const account: HorizonAccount = await response.json()

  const usdcIssuer = USDC_ISSUERS[network]
  const match = account.balances.find(
    (b) =>
      b.asset_type !== 'native' && b.asset_code === USDC_ASSET_CODE && b.asset_issuer === usdcIssuer
  )

  return match ? Number(match.balance) : 0
}

/**
 * Loads the current source-account sequence from Horizon for transaction building.
 *
 * @param address - Stellar public key (G…).
 * @param network - Active Stellar network.
 * @param signal - Optional `AbortSignal`.
 */
export async function loadAccount(
  address: string,
  network: CredenceNetwork,
  signal?: AbortSignal
): Promise<HorizonAccountSequence> {
  if (typeof window === 'undefined') {
    throw new HorizonError(0, 'Horizon account loading is only available in a browser.')
  }

  const response = await fetchHorizon(
    `${HORIZON_URLS[network]}/accounts/${encodeURIComponent(address)}`,
    { signal }
  )

  if (!response.ok) {
    throw new HorizonError(response.status, `Horizon account request failed (${response.status})`)
  }

  const account = (await response.json()) as HorizonAccountSequence
  if (typeof account.sequence !== 'string' || !/^\d+$/.test(account.sequence)) {
    throw new HorizonError(response.status, 'Horizon returned an invalid account sequence.')
  }

  return { sequence: account.sequence }
}

/**
 * Submits one signed transaction to Horizon.
 *
 * The helper deliberately does not retry: a transport failure can leave the
 * submission outcome uncertain for a financial transaction.
 *
 * @param xdr - Signed Stellar transaction envelope XDR.
 * @param network - Active Stellar network.
 * @param signal - Optional `AbortSignal`.
 * @returns The hash supplied by Horizon for the submitted transaction.
 */
export async function submitTransaction(
  xdr: string,
  network: CredenceNetwork,
  signal?: AbortSignal
): Promise<string> {
  if (typeof window === 'undefined') {
    throw new HorizonError(0, 'Horizon transaction submission is only available in a browser.')
  }

  const response = await fetchHorizon(`${HORIZON_URLS[network]}/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ tx: xdr }),
    signal,
  })

  const payload = (await response.json().catch(() => ({}))) as HorizonTransactionResponse
  if (!response.ok) {
    throw new HorizonError(
      response.status,
      payload.detail || `Horizon transaction submission failed (${response.status})`,
      payload.extras?.result_codes
    )
  }

  if (typeof payload.hash !== 'string' || payload.hash.length === 0) {
    throw new HorizonError(response.status, 'Horizon response did not include a transaction hash.')
  }

  return payload.hash
}

// ---------------------------------------------------------------------------
// Transaction detail (issue #1628)
// ---------------------------------------------------------------------------

const MAX_HORIZON_DETAIL_BYTES = 512 * 1024
const MAX_HORIZON_OPERATIONS = 100

export interface HorizonTransactionOperation {
  id: string
  type: string
  typeI?: number
  sourceAccount?: string
  from?: string
  to?: string
  amount?: string
  assetType?: string
  assetCode?: string
  assetIssuer?: string
  startingBalance?: string
  transactionSuccessful?: boolean
  createdAt?: string
}

export type HorizonTransactionDetail =
  | {
      status: 'found'
      hash: string
      successful: boolean
      ledger: number
      createdAt: string
      feeCharged: string
      maxFee: string
      sourceAccount: string
      memoType: string
      memo?: string
      operationCount: number
      operations: HorizonTransactionOperation[]
    }
  | { status: 'notFound' }

async function readBoundedHorizonJson(response: Response): Promise<unknown> {
  const contentLength = response.headers.get('content-length')
  if (contentLength !== null) {
    const declaredBytes = Number(contentLength)
    if (Number.isFinite(declaredBytes) && declaredBytes > MAX_HORIZON_DETAIL_BYTES) {
      throw new HorizonError(
        response.status,
        'Horizon response exceeded maximum allowed size.'
      )
    }
  }

  const text = await response.text()
  if (text.length > MAX_HORIZON_DETAIL_BYTES) {
    throw new HorizonError(
      response.status,
      'Horizon response exceeded maximum allowed size.'
    )
  }

  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new HorizonError(response.status, 'Horizon returned malformed JSON.')
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseHorizonOperation(raw: unknown, status: number): HorizonTransactionOperation {
  if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.type !== 'string') {
    throw new HorizonError(status, 'Horizon returned a malformed operation record.')
  }

  return {
    id: raw.id,
    type: raw.type,
    typeI: typeof raw.type_i === 'number' ? raw.type_i : undefined,
    sourceAccount: typeof raw.source_account === 'string' ? raw.source_account : undefined,
    from: typeof raw.from === 'string' ? raw.from : undefined,
    to: typeof raw.to === 'string' ? raw.to : undefined,
    amount: typeof raw.amount === 'string' ? raw.amount : undefined,
    assetType: typeof raw.asset_type === 'string' ? raw.asset_type : undefined,
    assetCode: typeof raw.asset_code === 'string' ? raw.asset_code : undefined,
    assetIssuer: typeof raw.asset_issuer === 'string' ? raw.asset_issuer : undefined,
    startingBalance:
      typeof raw.starting_balance === 'string' ? raw.starting_balance : undefined,
    transactionSuccessful:
      typeof raw.transaction_successful === 'boolean' ? raw.transaction_successful : undefined,
    createdAt: typeof raw.created_at === 'string' ? raw.created_at : undefined,
  }
}

/**
 * Fetches full Horizon details and operations for a single transaction hash.
 *
 * Returns `{ status: 'notFound' }` on HTTP 404 (still pending or unknown).
 * Throws `HorizonError` on HTTP failures, oversized responses, or malformed JSON.
 */
export async function getTransactionDetail(
  hash: string,
  network: CredenceNetwork,
  signal?: AbortSignal
): Promise<HorizonTransactionDetail> {
  if (typeof window === 'undefined') return { status: 'notFound' }

  const trimmedHash = hash.trim()
  if (!trimmedHash) {
    throw new HorizonError(400, 'Transaction hash is required.')
  }

  const baseUrl = `${HORIZON_URLS[network]}/transactions/${encodeURIComponent(trimmedHash)}`
  const txResponse = await fetchHorizon(baseUrl, { signal })

  if (txResponse.status === 404) {
    return { status: 'notFound' }
  }

  if (!txResponse.ok) {
    throw new HorizonError(
      txResponse.status,
      `Horizon transaction lookup failed (${txResponse.status}).`
    )
  }

  const txPayload = await readBoundedHorizonJson(txResponse)
  if (
    !isRecord(txPayload) ||
    typeof txPayload.hash !== 'string' ||
    typeof txPayload.successful !== 'boolean' ||
    typeof txPayload.ledger !== 'number' ||
    typeof txPayload.created_at !== 'string' ||
    typeof txPayload.fee_charged !== 'string' ||
    typeof txPayload.source_account !== 'string' ||
    typeof txPayload.memo_type !== 'string' ||
    typeof txPayload.operation_count !== 'number'
  ) {
    throw new HorizonError(txResponse.status, 'Horizon returned an invalid transaction payload.')
  }

  const opsResponse = await fetchHorizon(
    `${baseUrl}/operations?limit=${MAX_HORIZON_OPERATIONS}`,
    { signal }
  )

  if (!opsResponse.ok) {
    throw new HorizonError(
      opsResponse.status,
      `Horizon operations lookup failed (${opsResponse.status}).`
    )
  }

  const opsPayload = await readBoundedHorizonJson(opsResponse)
  if (
    !isRecord(opsPayload) ||
    !isRecord(opsPayload._embedded) ||
    !Array.isArray(opsPayload._embedded.records)
  ) {
    throw new HorizonError(
      opsResponse.status,
      'Horizon returned an invalid operations payload.'
    )
  }

  const operations = opsPayload._embedded.records
    .slice(0, MAX_HORIZON_OPERATIONS)
    .map((record) => parseHorizonOperation(record, opsResponse.status))

  return {
    status: 'found',
    hash: txPayload.hash,
    successful: txPayload.successful,
    ledger: txPayload.ledger,
    createdAt: txPayload.created_at,
    feeCharged: txPayload.fee_charged,
    maxFee: typeof txPayload.max_fee === 'string' ? txPayload.max_fee : txPayload.fee_charged,
    sourceAccount: txPayload.source_account,
    memoType: txPayload.memo_type,
    memo: typeof txPayload.memo === 'string' ? txPayload.memo : undefined,
    operationCount: txPayload.operation_count,
    operations,
  }
}
