import type {
  ActivityItem,
  ActivityList,
  ApiMessageResponse,
  Attestation,
  AttestationList,
  Bond,
  BondList,
  Transaction,
  TransactionList,
  TrustScore,
  TrustScoreHistory,
  TrustScoreHistoryPoint,
} from '../../src/api/types'
import { MOCK_WALLET_ADDRESS } from '../mocks/freighter-api.mock'

export const DEFAULT_WALLET_ADDRESS = MOCK_WALLET_ADDRESS
export const DEFAULT_COUNTERPARTY_ADDRESS =
  'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF'
export const DEFAULT_RECIPIENT_ADDRESS =
  'GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB6T'
export const DEFAULT_TX_HASH =
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
export const DEFAULT_USDC_ISSUER =
  'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN'

export interface HorizonBalance {
  asset_type: string
  asset_code?: string
  asset_issuer?: string
  balance: string
}

export interface HorizonAccountResponse {
  sequence: string
  balances: HorizonBalance[]
}

export interface HorizonOperationRecord {
  id: string
  type: string
  type_i?: number
  source_account?: string
  from?: string
  to?: string
  amount?: string
  asset_type?: string
  asset_code?: string
  asset_issuer?: string
  starting_balance?: string
  transaction_successful?: boolean
  created_at?: string
}

export interface HorizonTransactionRecord {
  hash: string
  successful: boolean
  ledger: number
  created_at: string
  fee_charged: string
  max_fee?: string
  source_account: string
  memo_type: string
  memo?: string
  operation_count: number
}

export interface HorizonOperationsResponse {
  _embedded: {
    records: HorizonOperationRecord[]
  }
}

export function buildBond(overrides: Partial<Bond> = {}): Bond {
  return {
    id: 'bond-1',
    borrower: DEFAULT_WALLET_ADDRESS,
    amount: '1000.00',
    asset: 'USDC',
    status: 'active',
    createdAt: '2026-01-02T00:00:00.000Z',
    ...overrides,
  }
}

export function buildBondList(items: Bond[] = [], nextCursor?: string): BondList {
  return nextCursor !== undefined ? { items, nextCursor } : { items }
}

export function buildTrustScore(overrides: Partial<TrustScore> = {}): TrustScore {
  return {
    address: DEFAULT_WALLET_ADDRESS,
    score: 840,
    tier: 'gold',
    attestations: 12,
    updatedAt: '2026-06-29T10:00:00Z',
    ...overrides,
  }
}

export function buildTrustScoreHistoryPoint(
  overrides: Partial<TrustScoreHistoryPoint> = {}
): TrustScoreHistoryPoint {
  return {
    score: 720,
    recordedAt: '2026-06-01T10:00:00Z',
    ...overrides,
  }
}

export function buildTrustScoreHistory(
  overrides: Partial<TrustScoreHistory> = {}
): TrustScoreHistory {
  return {
    address: DEFAULT_WALLET_ADDRESS,
    points: [],
    ...overrides,
  }
}

export function buildTransaction(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 'tx-1',
    type: 'bond',
    amountUsdc: 250,
    status: 'confirmed',
    timestamp: '2026-01-15T12:00:00Z',
    hash: DEFAULT_TX_HASH,
    ...overrides,
  }
}

export function buildTransactionList(
  items: Transaction[] = [],
  nextCursor?: string
): TransactionList {
  return nextCursor !== undefined ? { items, nextCursor } : { items }
}

export function buildActivityItem(overrides: Partial<ActivityItem> = {}): ActivityItem {
  return {
    id: 'activity-1',
    timestamp: '2026-06-28T10:00:00Z',
    title: 'Identity attestation accepted',
    description: 'Verified Stellar identity attestation recorded on-chain.',
    actor: 'Validator One',
    statusLabel: 'Accepted',
    tone: 'success',
    meta: `Subject: ${DEFAULT_WALLET_ADDRESS.slice(0, 8)}`,
    status: 'accepted',
    ...overrides,
  }
}

export function buildActivityList(
  items: ActivityItem[] = [],
  nextCursor?: string
): ActivityList {
  return nextCursor !== undefined ? { items, nextCursor } : { items }
}

export function buildAttestation(overrides: Partial<Attestation> = {}): Attestation {
  return {
    id: 'attestation-1',
    subject: DEFAULT_WALLET_ADDRESS,
    type: 'identity',
    evidence: 'Verified identity attestation evidence.',
    actor: 'Validator One',
    status: 'accepted',
    createdAt: '2026-11-20T12:00:00.000Z',
    ...overrides,
  }
}

export function buildAttestationList(
  items: Attestation[] = [],
  nextCursor?: string
): AttestationList {
  return nextCursor !== undefined ? { items, nextCursor } : { items }
}

export function buildApiMessage(message = 'Request failed.'): ApiMessageResponse {
  return { message }
}

export function buildHorizonAccount(
  usdcBalance: string | null = '5000.0000000',
  issuer = DEFAULT_USDC_ISSUER
): HorizonAccountResponse {
  if (usdcBalance === null) {
    return { sequence: '1234567890', balances: [] }
  }
  return {
    sequence: '1234567890',
    balances: [
      {
        asset_type: 'credit_alphanum4',
        asset_code: 'USDC',
        asset_issuer: issuer,
        balance: usdcBalance,
      },
    ],
  }
}

export function buildHorizonTransaction(
  overrides: Partial<HorizonTransactionRecord> = {}
): HorizonTransactionRecord {
  return {
    hash: DEFAULT_TX_HASH,
    successful: true,
    ledger: 5123456,
    created_at: '2026-12-20T12:00:00Z',
    fee_charged: '100',
    max_fee: '1000',
    source_account: DEFAULT_COUNTERPARTY_ADDRESS,
    memo_type: 'text',
    memo: 'bond-deposit',
    operation_count: 1,
    ...overrides,
  }
}

export function buildHorizonOperation(
  overrides: Partial<HorizonOperationRecord> = {}
): HorizonOperationRecord {
  return {
    id: '1001',
    type: 'payment',
    from: DEFAULT_COUNTERPARTY_ADDRESS,
    to: DEFAULT_RECIPIENT_ADDRESS,
    amount: '250.0000000',
    asset_code: 'USDC',
    ...overrides,
  }
}

export function buildHorizonOperationsResponse(
  records: HorizonOperationRecord[] = []
): HorizonOperationsResponse {
  return {
    _embedded: { records },
  }
}
