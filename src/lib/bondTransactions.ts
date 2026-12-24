/**
 * @file bondTransactions.ts
 * @description Shared helpers for bond create/withdraw mutation feedback.
 *
 * Maps typed `MutationResult` failure codes to user-facing messages and builds
 * the pending `Transaction` records registered after a successful submission.
 */

import type { Transaction } from '../api/types'
import type { MutationResult } from './mutationQueue'

type MutationFailure = Extract<MutationResult<unknown>, { ok: false }>

const FALLBACK_MESSAGES: Record<MutationFailure['code'], string> = {
  rejected: 'Request rejected in Freighter. Please try again.',
  validation: 'The bond request could not be validated. Check the details and try again.',
  conflict: 'The bond state changed. Refresh and try again.',
  network: 'Network error. Check your connection and try again.',
  cancelled: 'The transaction was cancelled.',
  unknown: 'Transaction failed. Please try again.',
}

/** Return a user-facing message for a failed bond mutation. */
export function bondMutationErrorMessage(result: MutationFailure): string {
  const message = typeof result.message === 'string' ? result.message.trim() : ''
  return message || FALLBACK_MESSAGES[result.code] || FALLBACK_MESSAGES.unknown
}

/** Build a pending transaction record for a newly submitted bond operation. */
export function createPendingBondTransaction(
  type: 'bond' | 'withdraw',
  hash: string,
  amountUsdc?: number
): Transaction {
  return {
    id: `${type}-${hash}`,
    type,
    ...(typeof amountUsdc === 'number' && Number.isFinite(amountUsdc) ? { amountUsdc } : {}),
    timestamp: new Date().toISOString(),
    status: 'pending',
    hash,
  }
}
