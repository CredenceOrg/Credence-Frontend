import { tryParseAmount } from './amount'
import { ApiResponseShapeError, type ApiResponseShapeIssue } from './client'
import type {
  ActivityItem,
  ActivityList,
  Attestation,
  AttestationList,
  Bond,
  BondList,
  Transaction,
  TransactionList,
  TrustScore,
  TrustScoreHistory,
  TrustScoreHistoryPoint,
  TrustTier,
} from './types'

const TRUST_TIERS: ReadonlySet<string> = new Set<TrustTier>([
  'bronze',
  'silver',
  'gold',
  'platinum',
])

const TRANSACTION_TYPES: ReadonlySet<string> = new Set<Transaction['type']>([
  'bond',
  'withdraw',
  'attestation',
])

const TRANSACTION_STATUSES: ReadonlySet<string> = new Set<Transaction['status']>([
  'pending',
  'confirmed',
  'failed',
])

const BOND_STATUSES: ReadonlySet<string> = new Set<Bond['status']>([
  'active',
  'pending',
  'settled',
  'slashed',
  'cancelled',
])

const ATTESTATION_TYPES: ReadonlySet<string> = new Set<Attestation['type']>([
  'identity',
  'peer-vouch',
  'credential',
])

const ATTESTATION_STATUSES: ReadonlySet<string> = new Set<Attestation['status']>([
  'accepted',
  'needs-update',
  'in-review',
])

const ACTIVITY_TONES: ReadonlySet<string> = new Set(['success', 'warning', 'info'])

const ACTIVITY_STATUSES: ReadonlySet<string> = new Set([
  'accepted',
  'needs-update',
  'in-review',
])

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isIsoDateTimeString(value: unknown): value is string {
  return isNonEmptyString(value) && !Number.isNaN(Date.parse(value))
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function joinPath(prefix: string, field: string): string {
  return prefix ? `${prefix}.${field}` : field
}

function formatShapeError(schemaName: string, issues: readonly ApiResponseShapeIssue[]): string {
  const summary = issues
    .slice(0, 3)
    .map((issue) => (issue.path ? `${issue.path}: ${issue.message}` : issue.message))
    .join('; ')
  return `Invalid ${schemaName} response: ${summary}`
}

/**
 * Validates an untrusted API payload against the OpenAPI `TrustScore` schema.
 *
 * Required fields:
 * - `address`: non-empty string
 * - `score`: non-negative integer
 * - `tier`: one of `'bronze' | 'silver' | 'gold' | 'platinum'`
 * - `attestations`: non-negative integer
 * - `updatedAt`: valid ISO 8601 date-time string
 *
 * @throws {ApiResponseShapeError} when the payload does not match the schema.
 */
export function validateTrustScore(payload: unknown): TrustScore {
  if (!isPlainObject(payload)) {
    const issues: ApiResponseShapeIssue[] = [{ path: '', message: 'expected an object' }]
    throw new ApiResponseShapeError(formatShapeError('TrustScore', issues), issues, payload)
  }

  const issues: ApiResponseShapeIssue[] = []

  if (!isNonEmptyString(payload.address)) {
    issues.push({ path: 'address', message: 'expected a non-empty string' })
  }

  if (!isNonNegativeInteger(payload.score)) {
    issues.push({ path: 'score', message: 'expected a non-negative integer' })
  }

  if (typeof payload.tier !== 'string' || !TRUST_TIERS.has(payload.tier)) {
    issues.push({
      path: 'tier',
      message: 'expected one of bronze, silver, gold, platinum',
    })
  }

  if (!isNonNegativeInteger(payload.attestations)) {
    issues.push({ path: 'attestations', message: 'expected a non-negative integer' })
  }

  if (!isIsoDateTimeString(payload.updatedAt)) {
    issues.push({ path: 'updatedAt', message: 'expected a valid ISO 8601 date-time string' })
  }

  if (issues.length > 0) {
    throw new ApiResponseShapeError(formatShapeError('TrustScore', issues), issues, payload)
  }

  return {
    address: payload.address as string,
    score: payload.score as number,
    tier: payload.tier as TrustTier,
    attestations: payload.attestations as number,
    updatedAt: payload.updatedAt as string,
  }
}

function validateTransactionRecord(
  raw: unknown,
  pathPrefix: string,
  issues: ApiResponseShapeIssue[]
): Transaction | null {
  if (!isPlainObject(raw)) {
    issues.push({ path: pathPrefix, message: 'expected an object' })
    return null
  }

  const startCount = issues.length

  if (!isNonEmptyString(raw.id)) {
    issues.push({ path: `${pathPrefix}.id`, message: 'expected a non-empty string' })
  }

  if (typeof raw.type !== 'string' || !TRANSACTION_TYPES.has(raw.type)) {
    issues.push({
      path: `${pathPrefix}.type`,
      message: 'expected one of bond, withdraw, attestation',
    })
  }

  if (raw.amountUsdc !== undefined) {
    if (typeof raw.amountUsdc !== 'number') {
      issues.push({
        path: `${pathPrefix}.amountUsdc`,
        message: 'expected a finite non-negative number',
      })
    } else {
      const parsed = tryParseAmount(raw.amountUsdc)
      if (!parsed.ok) {
        issues.push({
          path: `${pathPrefix}.amountUsdc`,
          message: parsed.error.message,
        })
      }
    }
  }

  if (!isIsoDateTimeString(raw.timestamp)) {
    issues.push({
      path: `${pathPrefix}.timestamp`,
      message: 'expected a valid ISO 8601 date-time string',
    })
  }

  if (typeof raw.status !== 'string' || !TRANSACTION_STATUSES.has(raw.status)) {
    issues.push({
      path: `${pathPrefix}.status`,
      message: 'expected one of pending, confirmed, failed',
    })
  }

  if (!isNonEmptyString(raw.hash)) {
    issues.push({ path: `${pathPrefix}.hash`, message: 'expected a non-empty string' })
  }

  if (issues.length > startCount) {
    return null
  }

  const tx: Transaction = {
    id: raw.id as string,
    type: raw.type as Transaction['type'],
    timestamp: raw.timestamp as string,
    status: raw.status as Transaction['status'],
    hash: raw.hash as string,
  }

  if (raw.amountUsdc !== undefined) {
    tx.amountUsdc = raw.amountUsdc as number
  }

  return tx
}

/**
 * Validates an untrusted API payload against the OpenAPI `TransactionList` schema.
 *
 * Required fields:
 * - `items`: array of valid `Transaction` objects (`amountUsdc`, when present,
 *   must be a number satisfying the exact-decimal rules in `src/api/amount.ts`)
 * - `nextCursor`: optional non-empty string
 *
 * @throws {ApiResponseShapeError} when the payload does not match the schema.
 */
export function validateTransactionList(payload: unknown): TransactionList {
  if (!isPlainObject(payload)) {
    const issues: ApiResponseShapeIssue[] = [{ path: '', message: 'expected an object' }]
    throw new ApiResponseShapeError(formatShapeError('TransactionList', issues), issues, payload)
  }

  const issues: ApiResponseShapeIssue[] = []
  const items: Transaction[] = []

  if (!Array.isArray(payload.items)) {
    issues.push({ path: 'items', message: 'expected an array' })
  } else {
    for (let index = 0; index < payload.items.length; index += 1) {
      const validated = validateTransactionRecord(payload.items[index], `items[${index}]`, issues)
      if (validated) {
        items.push(validated)
      }
    }
  }

  if (payload.nextCursor !== undefined && !isNonEmptyString(payload.nextCursor)) {
    issues.push({ path: 'nextCursor', message: 'expected a non-empty string when present' })
  }

  if (issues.length > 0) {
    throw new ApiResponseShapeError(formatShapeError('TransactionList', issues), issues, payload)
  }

  const result: TransactionList = { items }
  if (payload.nextCursor !== undefined) {
    result.nextCursor = payload.nextCursor as string
  }
  return result
}

function validateListEnvelope<T>(
  payload: unknown,
  schemaName: string,
  validateRecord: (
    raw: unknown,
    pathPrefix: string,
    issues: ApiResponseShapeIssue[]
  ) => T | null
): { items: T[]; nextCursor?: string } {
  if (!isPlainObject(payload)) {
    const issues: ApiResponseShapeIssue[] = [{ path: '', message: 'expected an object' }]
    throw new ApiResponseShapeError(formatShapeError(schemaName, issues), issues, payload)
  }

  const issues: ApiResponseShapeIssue[] = []
  const items: T[] = []

  if (!Array.isArray(payload.items)) {
    issues.push({ path: 'items', message: 'expected an array' })
  } else {
    for (let index = 0; index < payload.items.length; index += 1) {
      const validated = validateRecord(payload.items[index], `items[${index}]`, issues)
      if (validated) items.push(validated)
    }
  }

  if (payload.nextCursor !== undefined && !isNonEmptyString(payload.nextCursor)) {
    issues.push({ path: 'nextCursor', message: 'expected a non-empty string when present' })
  }

  if (issues.length > 0) {
    throw new ApiResponseShapeError(formatShapeError(schemaName, issues), issues, payload)
  }

  const result: { items: T[]; nextCursor?: string } = { items }
  if (payload.nextCursor !== undefined) {
    result.nextCursor = payload.nextCursor as string
  }
  return result
}

function validateBondRecord(
  raw: unknown,
  pathPrefix: string,
  issues: ApiResponseShapeIssue[]
): Bond | null {
  if (!isPlainObject(raw)) {
    issues.push({ path: pathPrefix || '', message: 'expected an object' })
    return null
  }

  const startCount = issues.length

  if (!isNonEmptyString(raw.id)) {
    issues.push({ path: joinPath(pathPrefix, 'id'), message: 'expected a non-empty string' })
  }

  if (!isNonEmptyString(raw.borrower)) {
    issues.push({ path: joinPath(pathPrefix, 'borrower'), message: 'expected a non-empty string' })
  }

  if (typeof raw.amount !== 'string') {
    issues.push({
      path: joinPath(pathPrefix, 'amount'),
      message: 'expected a decimal string',
    })
  } else {
    const parsed = tryParseAmount(raw.amount)
    if (!parsed.ok) {
      issues.push({ path: joinPath(pathPrefix, 'amount'), message: parsed.error.message })
    }
  }

  if (!isNonEmptyString(raw.asset)) {
    issues.push({ path: joinPath(pathPrefix, 'asset'), message: 'expected a non-empty string' })
  }

  if (typeof raw.status !== 'string' || !BOND_STATUSES.has(raw.status)) {
    issues.push({
      path: joinPath(pathPrefix, 'status'),
      message: 'expected one of active, pending, settled, slashed, cancelled',
    })
  }

  if (!isIsoDateTimeString(raw.createdAt)) {
    issues.push({
      path: joinPath(pathPrefix, 'createdAt'),
      message: 'expected a valid ISO 8601 date-time string',
    })
  }

  if (raw.lender !== undefined && !isNonEmptyString(raw.lender)) {
    issues.push({ path: joinPath(pathPrefix, 'lender'), message: 'expected a non-empty string' })
  }

  if (raw.maturesAt !== undefined && !isIsoDateTimeString(raw.maturesAt)) {
    issues.push({
      path: joinPath(pathPrefix, 'maturesAt'),
      message: 'expected a valid ISO 8601 date-time string',
    })
  }

  if (issues.length > startCount) return null

  const bond: Bond = {
    id: raw.id as string,
    borrower: raw.borrower as string,
    amount: raw.amount as string,
    asset: raw.asset as string,
    status: raw.status as Bond['status'],
    createdAt: raw.createdAt as string,
  }
  if (raw.lender !== undefined) bond.lender = raw.lender as string
  if (raw.maturesAt !== undefined) bond.maturesAt = raw.maturesAt as string
  return bond
}

/**
 * Validates an untrusted API payload against the OpenAPI `Bond` schema.
 *
 * @throws {ApiResponseShapeError} when the payload does not match the schema.
 */
export function validateBond(payload: unknown): Bond {
  if (!isPlainObject(payload)) {
    const issues: ApiResponseShapeIssue[] = [{ path: '', message: 'expected an object' }]
    throw new ApiResponseShapeError(formatShapeError('Bond', issues), issues, payload)
  }

  const issues: ApiResponseShapeIssue[] = []
  const bond = validateBondRecord(payload, '', issues)
  if (!bond || issues.length > 0) {
    throw new ApiResponseShapeError(formatShapeError('Bond', issues), issues, payload)
  }
  return bond
}

/**
 * Validates an untrusted API payload against the OpenAPI `BondList` schema.
 *
 * @throws {ApiResponseShapeError} when the payload does not match the schema.
 */
export function validateBondList(payload: unknown): BondList {
  return validateListEnvelope(payload, 'BondList', validateBondRecord)
}

function validateHistoryPoint(
  raw: unknown,
  pathPrefix: string,
  issues: ApiResponseShapeIssue[]
): TrustScoreHistoryPoint | null {
  if (!isPlainObject(raw)) {
    issues.push({ path: pathPrefix, message: 'expected an object' })
    return null
  }

  const startCount = issues.length

  if (!isNonNegativeInteger(raw.score) || raw.score > 1000) {
    issues.push({
      path: joinPath(pathPrefix, 'score'),
      message: 'expected an integer between 0 and 1000',
    })
  }

  if (!isIsoDateTimeString(raw.recordedAt)) {
    issues.push({
      path: joinPath(pathPrefix, 'recordedAt'),
      message: 'expected a valid ISO 8601 date-time string',
    })
  }

  if (issues.length > startCount) return null

  return {
    score: raw.score as number,
    recordedAt: raw.recordedAt as string,
  }
}

/**
 * Validates an untrusted API payload against the OpenAPI `TrustScoreHistory` schema.
 *
 * @throws {ApiResponseShapeError} when the payload does not match the schema.
 */
export function validateTrustScoreHistory(payload: unknown): TrustScoreHistory {
  if (!isPlainObject(payload)) {
    const issues: ApiResponseShapeIssue[] = [{ path: '', message: 'expected an object' }]
    throw new ApiResponseShapeError(
      formatShapeError('TrustScoreHistory', issues),
      issues,
      payload
    )
  }

  const issues: ApiResponseShapeIssue[] = []
  const points: TrustScoreHistoryPoint[] = []

  if (!isNonEmptyString(payload.address)) {
    issues.push({ path: 'address', message: 'expected a non-empty string' })
  }

  if (!Array.isArray(payload.points)) {
    issues.push({ path: 'points', message: 'expected an array' })
  } else {
    for (let index = 0; index < payload.points.length; index += 1) {
      const validated = validateHistoryPoint(payload.points[index], `points[${index}]`, issues)
      if (validated) points.push(validated)
    }
  }

  if (issues.length > 0) {
    throw new ApiResponseShapeError(
      formatShapeError('TrustScoreHistory', issues),
      issues,
      payload
    )
  }

  return { address: payload.address as string, points }
}

function validateActivityEvidenceFile(
  raw: unknown,
  pathPrefix: string,
  issues: ApiResponseShapeIssue[]
): NonNullable<ActivityItem['evidenceFile']> | null {
  if (!isPlainObject(raw)) {
    issues.push({ path: pathPrefix, message: 'expected an object' })
    return null
  }

  const startCount = issues.length

  if (!isNonEmptyString(raw.name)) {
    issues.push({ path: joinPath(pathPrefix, 'name'), message: 'expected a non-empty string' })
  }
  if (!isNonNegativeInteger(raw.size)) {
    issues.push({ path: joinPath(pathPrefix, 'size'), message: 'expected a non-negative integer' })
  }
  if (!isNonEmptyString(raw.type)) {
    issues.push({ path: joinPath(pathPrefix, 'type'), message: 'expected a non-empty string' })
  }
  if (!isNonNegativeInteger(raw.lastModified)) {
    issues.push({
      path: joinPath(pathPrefix, 'lastModified'),
      message: 'expected a non-negative integer',
    })
  }

  if (issues.length > startCount) return null

  return {
    name: raw.name as string,
    size: raw.size as number,
    type: raw.type as string,
    lastModified: raw.lastModified as number,
  }
}

function validateActivityItemRecord(
  raw: unknown,
  pathPrefix: string,
  issues: ApiResponseShapeIssue[]
): ActivityItem | null {
  if (!isPlainObject(raw)) {
    issues.push({ path: pathPrefix, message: 'expected an object' })
    return null
  }

  const startCount = issues.length

  for (const field of ['id', 'timestamp', 'title', 'description', 'actor', 'statusLabel', 'meta'] as const) {
    if (!isNonEmptyString(raw[field])) {
      issues.push({ path: joinPath(pathPrefix, field), message: 'expected a non-empty string' })
    }
  }

  if (typeof raw.tone !== 'string' || !ACTIVITY_TONES.has(raw.tone)) {
    issues.push({
      path: joinPath(pathPrefix, 'tone'),
      message: 'expected one of success, warning, info',
    })
  }

  if (raw.status !== undefined) {
    if (typeof raw.status !== 'string' || !ACTIVITY_STATUSES.has(raw.status)) {
      issues.push({
        path: joinPath(pathPrefix, 'status'),
        message: 'expected one of accepted, needs-update, in-review',
      })
    }
  }

  for (const field of ['eventVersion', 'correlationId', 'evidenceHash'] as const) {
    if (raw[field] !== undefined && !isNonEmptyString(raw[field])) {
      issues.push({
        path: joinPath(pathPrefix, field),
        message: 'expected a non-empty string when present',
      })
    }
  }

  if (raw.amountUsdc !== undefined) {
    if (typeof raw.amountUsdc !== 'number') {
      issues.push({
        path: joinPath(pathPrefix, 'amountUsdc'),
        message: 'expected a finite non-negative number',
      })
    } else {
      const parsed = tryParseAmount(raw.amountUsdc)
      if (!parsed.ok) {
        issues.push({ path: joinPath(pathPrefix, 'amountUsdc'), message: parsed.error.message })
      }
    }
  }

  let evidenceFile: ActivityItem['evidenceFile']
  if (raw.evidenceFile !== undefined) {
    const validated = validateActivityEvidenceFile(
      raw.evidenceFile,
      joinPath(pathPrefix, 'evidenceFile'),
      issues
    )
    if (validated) evidenceFile = validated
  }

  if (issues.length > startCount) return null

  const item: ActivityItem = {
    id: raw.id as string,
    timestamp: raw.timestamp as string,
    title: raw.title as string,
    description: raw.description as string,
    actor: raw.actor as string,
    statusLabel: raw.statusLabel as string,
    tone: raw.tone as ActivityItem['tone'],
    meta: raw.meta as string,
  }
  if (raw.eventVersion !== undefined) item.eventVersion = raw.eventVersion as string
  if (raw.correlationId !== undefined) item.correlationId = raw.correlationId as string
  if (raw.status !== undefined) item.status = raw.status as ActivityItem['status']
  if (raw.amountUsdc !== undefined) item.amountUsdc = raw.amountUsdc as number
  if (raw.evidenceHash !== undefined) item.evidenceHash = raw.evidenceHash as string
  if (evidenceFile !== undefined) item.evidenceFile = evidenceFile
  return item
}

/**
 * Validates an untrusted API payload against the OpenAPI `ActivityList` schema.
 *
 * @throws {ApiResponseShapeError} when the payload does not match the schema.
 */
export function validateActivityList(payload: unknown): ActivityList {
  return validateListEnvelope(payload, 'ActivityList', validateActivityItemRecord)
}

function validateAttestationRecord(
  raw: unknown,
  pathPrefix: string,
  issues: ApiResponseShapeIssue[]
): Attestation | null {
  if (!isPlainObject(raw)) {
    issues.push({ path: pathPrefix, message: 'expected an object' })
    return null
  }

  const startCount = issues.length

  for (const field of ['id', 'subject', 'evidence', 'actor'] as const) {
    if (!isNonEmptyString(raw[field])) {
      issues.push({ path: joinPath(pathPrefix, field), message: 'expected a non-empty string' })
    }
  }

  if (typeof raw.type !== 'string' || !ATTESTATION_TYPES.has(raw.type)) {
    issues.push({
      path: joinPath(pathPrefix, 'type'),
      message: 'expected one of identity, peer-vouch, credential',
    })
  }

  if (typeof raw.status !== 'string' || !ATTESTATION_STATUSES.has(raw.status)) {
    issues.push({
      path: joinPath(pathPrefix, 'status'),
      message: 'expected one of accepted, needs-update, in-review',
    })
  }

  if (!isIsoDateTimeString(raw.createdAt)) {
    issues.push({
      path: joinPath(pathPrefix, 'createdAt'),
      message: 'expected an ISO 8601 date-time string',
    })
  }

  if (raw.meta !== undefined && typeof raw.meta !== 'string') {
    issues.push({ path: joinPath(pathPrefix, 'meta'), message: 'expected a string when present' })
  }

  if (issues.length > startCount) return null

  const attestation: Attestation = {
    id: raw.id as string,
    subject: raw.subject as string,
    type: raw.type as Attestation['type'],
    evidence: raw.evidence as string,
    actor: raw.actor as string,
    status: raw.status as Attestation['status'],
    createdAt: raw.createdAt as string,
  }
  if (raw.meta !== undefined) attestation.meta = raw.meta as string
  return attestation
}

/**
 * Validates an untrusted API payload against the OpenAPI `Attestation` schema.
 *
 * @throws {ApiResponseShapeError} when the payload does not match the schema.
 */
export function validateAttestation(payload: unknown): Attestation {
  const issues: ApiResponseShapeIssue[] = []
  const attestation = validateAttestationRecord(payload, '', issues)
  if (!attestation) {
    throw new ApiResponseShapeError(formatShapeError('Attestation', issues), issues, payload)
  }
  return attestation
}

/**
 * Validates an untrusted API payload against the OpenAPI `AttestationList` schema.
 *
 * @throws {ApiResponseShapeError} when the payload does not match the schema.
 */
export function validateAttestationList(payload: unknown): AttestationList {
  return validateListEnvelope(payload, 'AttestationList', validateAttestationRecord)
}
