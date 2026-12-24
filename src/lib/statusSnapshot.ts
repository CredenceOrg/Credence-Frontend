import { safeReadJson, safeRemoveItem, safeWriteJson } from './storageJson'
import { normalizeWalletScope } from './notificationHistory'

/**
 * Per-wallet, per-network snapshot of the statuses the user last saw.
 *
 * The notification feed diffs the fresh API data against this snapshot so a
 * user who returns to the app learns what changed while they were away. First
 * visit seeds the snapshot and raises no notifications.
 */

export const STATUS_SNAPSHOT_SCHEMA_VERSION = 1 as const
export const STATUS_SNAPSHOT_PREFIX = 'credence:status-snapshot:v1'

/** Upper bound per collection so a hostile or corrupt payload cannot fill storage. */
export const STATUS_SNAPSHOT_MAX_ENTRIES = 500

export const BOND_STATUSES: ReadonlySet<string> = new Set([
  'active',
  'pending',
  'settled',
  'slashed',
  'cancelled',
])

export const TRANSACTION_STATUSES: ReadonlySet<string> = new Set([
  'pending',
  'confirmed',
  'failed',
])

export const ATTESTATION_STATUS_VALUES: ReadonlySet<string> = new Set([
  'accepted',
  'needs-update',
  'in-review',
])

export interface BondSnapshotEntry {
  status: string
  maturesAt: string | null
  /** True once the maturity time has passed at snapshot time. */
  matured: boolean
}

export interface StatusSnapshot {
  bonds: Record<string, BondSnapshotEntry>
  transactions: Record<string, string>
  attestations: Record<string, string>
}

export interface StatusSnapshotPayload {
  schemaVersion: typeof STATUS_SNAPSHOT_SCHEMA_VERSION
  wallet: string
  network: string
  savedAt: number
  snapshot: StatusSnapshot
}

export type StatusChange =
  | { kind: 'bond-matured'; id: string; from: string; to: string }
  | { kind: 'bond-status'; id: string; from: string; to: string }
  | { kind: 'transaction-status'; id: string; from: string; to: string }
  | { kind: 'attestation-status'; id: string; from: string; to: string }

export interface BuildSnapshotInput {
  bonds?: ReadonlyArray<{ id: string; status: string; maturesAt?: string | null }>
  transactions?: ReadonlyArray<{ id: string; status: string }>
  attestations?: ReadonlyArray<{ id: string; status: string }>
  /** Injected clock so tests stay deterministic. */
  now?: number
}

export function emptyStatusSnapshot(): StatusSnapshot {
  return { bonds: {}, transactions: {}, attestations: {} }
}

export function normalizeSnapshotNetwork(network?: string | null): string {
  if (typeof network !== 'string') return 'unknown'
  const trimmed = network.trim().toLowerCase()
  return trimmed.length > 0 ? trimmed : 'unknown'
}

export function getStatusSnapshotStorageKey(
  walletAddress?: string | null,
  network?: string | null
): string {
  return `${STATUS_SNAPSHOT_PREFIX}:${normalizeWalletScope(walletAddress)}:${normalizeSnapshotNetwork(network)}`
}

function isMatured(maturesAt: string | null, now: number): boolean {
  if (!maturesAt) return false
  const time = Date.parse(maturesAt)
  if (!Number.isFinite(time)) return false
  return time <= now
}

/** Build a fresh snapshot from already-validated API data. */
export function buildStatusSnapshot(input: BuildSnapshotInput): StatusSnapshot {
  const now = typeof input.now === 'number' && Number.isFinite(input.now) ? input.now : Date.now()
  const snapshot = emptyStatusSnapshot()

  for (const bond of input.bonds ?? []) {
    if (!bond || typeof bond.id !== 'string' || !BOND_STATUSES.has(bond.status)) continue
    if (Object.keys(snapshot.bonds).length >= STATUS_SNAPSHOT_MAX_ENTRIES) break
    const maturesAt = typeof bond.maturesAt === 'string' && bond.maturesAt.trim() !== ''
      ? bond.maturesAt
      : null
    snapshot.bonds[bond.id] = {
      status: bond.status,
      maturesAt,
      matured: isMatured(maturesAt, now),
    }
  }

  for (const tx of input.transactions ?? []) {
    if (!tx || typeof tx.id !== 'string' || !TRANSACTION_STATUSES.has(tx.status)) continue
    if (Object.keys(snapshot.transactions).length >= STATUS_SNAPSHOT_MAX_ENTRIES) break
    snapshot.transactions[tx.id] = tx.status
  }

  for (const attestation of input.attestations ?? []) {
    if (
      !attestation ||
      typeof attestation.id !== 'string' ||
      !ATTESTATION_STATUS_VALUES.has(attestation.status)
    ) {
      continue
    }
    if (Object.keys(snapshot.attestations).length >= STATUS_SNAPSHOT_MAX_ENTRIES) break
    snapshot.attestations[attestation.id] = attestation.status
  }

  return snapshot
}

/** Drop unknown fields and cap each collection. Never throws. */
export function sanitizeStatusSnapshot(raw: unknown): StatusSnapshot {
  const snapshot = emptyStatusSnapshot()
  if (!raw || typeof raw !== 'object') return snapshot
  const candidate = raw as Record<string, unknown>

  const bonds = candidate.bonds
  if (bonds && typeof bonds === 'object' && !Array.isArray(bonds)) {
    for (const [id, value] of Object.entries(bonds as Record<string, unknown>)) {
      if (Object.keys(snapshot.bonds).length >= STATUS_SNAPSHOT_MAX_ENTRIES) break
      if (!value || typeof value !== 'object' || id.trim() === '') continue
      const entry = value as Record<string, unknown>
      if (typeof entry.status !== 'string' || !BOND_STATUSES.has(entry.status)) continue
      const maturesAt =
        typeof entry.maturesAt === 'string' && entry.maturesAt.trim() !== ''
          ? entry.maturesAt
          : null
      snapshot.bonds[id] = {
        status: entry.status,
        maturesAt,
        matured: entry.matured === true,
      }
    }
  }

  const transactions = candidate.transactions
  if (transactions && typeof transactions === 'object' && !Array.isArray(transactions)) {
    for (const [id, value] of Object.entries(transactions as Record<string, unknown>)) {
      if (Object.keys(snapshot.transactions).length >= STATUS_SNAPSHOT_MAX_ENTRIES) break
      if (typeof value !== 'string' || !TRANSACTION_STATUSES.has(value) || id.trim() === '') {
        continue
      }
      snapshot.transactions[id] = value
    }
  }

  const attestations = candidate.attestations
  if (attestations && typeof attestations === 'object' && !Array.isArray(attestations)) {
    for (const [id, value] of Object.entries(attestations as Record<string, unknown>)) {
      if (Object.keys(snapshot.attestations).length >= STATUS_SNAPSHOT_MAX_ENTRIES) break
      if (
        typeof value !== 'string' ||
        !ATTESTATION_STATUS_VALUES.has(value) ||
        id.trim() === ''
      ) {
        continue
      }
      snapshot.attestations[id] = value
    }
  }

  return snapshot
}

/**
 * Read the stored snapshot. Returns `null` when there is no usable snapshot,
 * which callers treat as a first visit and seed without notifying. A malformed
 * payload also returns `null` rather than throwing.
 */
export function loadStatusSnapshot(
  walletAddress?: string | null,
  network?: string | null
): StatusSnapshot | null {
  const res = safeReadJson<StatusSnapshotPayload>(
    getStatusSnapshotStorageKey(walletAddress, network)
  )
  if (!res.ok || !res.value) return null
  if (res.value.schemaVersion !== STATUS_SNAPSHOT_SCHEMA_VERSION) return null
  return sanitizeStatusSnapshot(res.value.snapshot)
}

export function saveStatusSnapshot(
  snapshot: StatusSnapshot,
  walletAddress?: string | null,
  network?: string | null
): void {
  const wallet = normalizeWalletScope(walletAddress)
  const scopeNetwork = normalizeSnapshotNetwork(network)
  const payload: StatusSnapshotPayload = {
    schemaVersion: STATUS_SNAPSHOT_SCHEMA_VERSION,
    wallet,
    network: scopeNetwork,
    savedAt: Date.now(),
    snapshot: sanitizeStatusSnapshot(snapshot),
  }
  safeWriteJson(getStatusSnapshotStorageKey(walletAddress, network), payload)
}

export function clearStatusSnapshot(
  walletAddress?: string | null,
  network?: string | null
): void {
  safeRemoveItem(getStatusSnapshotStorageKey(walletAddress, network))
}

/**
 * Compare two snapshots and return only the changes for items the user had
 * already seen. Items that appear for the first time are ignored: they were
 * not a "change" the user missed.
 */
export function diffSnapshots(prev: StatusSnapshot, next: StatusSnapshot): StatusChange[] {
  const changes: StatusChange[] = []

  for (const [id, nextBond] of Object.entries(next.bonds)) {
    const prevBond = prev.bonds[id]
    if (!prevBond) continue
    if (!prevBond.matured && nextBond.matured) {
      changes.push({ kind: 'bond-matured', id, from: prevBond.status, to: nextBond.status })
    }
    if (prevBond.status !== nextBond.status) {
      changes.push({ kind: 'bond-status', id, from: prevBond.status, to: nextBond.status })
    }
  }

  for (const [id, nextStatus] of Object.entries(next.transactions)) {
    const prevStatus = prev.transactions[id]
    if (prevStatus === undefined || prevStatus === nextStatus) continue
    changes.push({ kind: 'transaction-status', id, from: prevStatus, to: nextStatus })
  }

  for (const [id, nextStatus] of Object.entries(next.attestations)) {
    const prevStatus = prev.attestations[id]
    if (prevStatus === undefined || prevStatus === nextStatus) continue
    changes.push({ kind: 'attestation-status', id, from: prevStatus, to: nextStatus })
  }

  return changes
}
