import { beforeEach, describe, expect, it } from 'vitest'
import {
  STATUS_SNAPSHOT_MAX_ENTRIES,
  STATUS_SNAPSHOT_SCHEMA_VERSION,
  buildStatusSnapshot,
  clearStatusSnapshot,
  diffSnapshots,
  emptyStatusSnapshot,
  getStatusSnapshotStorageKey,
  loadStatusSnapshot,
  sanitizeStatusSnapshot,
  saveStatusSnapshot,
} from './statusSnapshot'

const WALLET_A = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF'
const WALLET_B = 'GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB'

describe('statusSnapshot', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('scopes the storage key by wallet and network', () => {
    expect(getStatusSnapshotStorageKey(WALLET_A, 'test')).toBe(
      `credence:status-snapshot:v1:${WALLET_A}:test`
    )
    expect(getStatusSnapshotStorageKey(WALLET_A, 'PUBLIC')).not.toBe(
      getStatusSnapshotStorageKey(WALLET_A, 'test')
    )
    expect(getStatusSnapshotStorageKey(WALLET_B, 'test')).not.toBe(
      getStatusSnapshotStorageKey(WALLET_A, 'test')
    )
  })

  it('returns null for an unknown wallet so the first visit can seed', () => {
    expect(loadStatusSnapshot(WALLET_A, 'test')).toBeNull()
  })

  it('round-trips a saved snapshot', () => {
    const snapshot = buildStatusSnapshot({
      bonds: [{ id: 'b1', status: 'active', maturesAt: '2999-01-01T00:00:00.000Z' }],
      transactions: [{ id: 't1', status: 'pending' }],
      attestations: [{ id: 'a1', status: 'in-review' }],
      now: Date.parse('2026-01-01T00:00:00.000Z'),
    })
    saveStatusSnapshot(snapshot, WALLET_A, 'test')
    expect(loadStatusSnapshot(WALLET_A, 'test')).toEqual(snapshot)
  })

  it('does not leak data across wallets or networks', () => {
    saveStatusSnapshot(
      buildStatusSnapshot({ transactions: [{ id: 't1', status: 'pending' }] }),
      WALLET_A,
      'test'
    )
    expect(loadStatusSnapshot(WALLET_B, 'test')).toBeNull()
    expect(loadStatusSnapshot(WALLET_A, 'public')).toBeNull()
  })

  it('sanitizes malformed payloads on read', () => {
    window.localStorage.setItem(
      getStatusSnapshotStorageKey(WALLET_A, 'test'),
      JSON.stringify({
        schemaVersion: STATUS_SNAPSHOT_SCHEMA_VERSION,
        wallet: WALLET_A,
        network: 'test',
        savedAt: 1,
        snapshot: {
          bonds: { b1: { status: 'nonsense', matured: 'yes' }, b2: { status: 'active' } },
          transactions: { t1: 42, t2: 'confirmed' },
          attestations: 'nope',
        },
      })
    )

    expect(loadStatusSnapshot(WALLET_A, 'test')).toEqual({
      bonds: { b2: { status: 'active', maturesAt: null, matured: false } },
      transactions: { t2: 'confirmed' },
      attestations: {},
    })
  })

  it('treats invalid JSON and stale schema versions as no snapshot', () => {
    window.localStorage.setItem(getStatusSnapshotStorageKey(WALLET_A, 'test'), '{oops')
    expect(loadStatusSnapshot(WALLET_A, 'test')).toBeNull()

    window.localStorage.setItem(
      getStatusSnapshotStorageKey(WALLET_A, 'test'),
      JSON.stringify({ schemaVersion: 99, snapshot: {} })
    )
    expect(loadStatusSnapshot(WALLET_A, 'test')).toBeNull()
    expect(sanitizeStatusSnapshot(null)).toEqual(emptyStatusSnapshot())
  })

  it('caps each collection', () => {
    const bonds = Array.from({ length: STATUS_SNAPSHOT_MAX_ENTRIES + 25 }, (_, i) => ({
      id: `b${i}`,
      status: 'active',
    }))
    const snapshot = buildStatusSnapshot({ bonds })
    expect(Object.keys(snapshot.bonds)).toHaveLength(STATUS_SNAPSHOT_MAX_ENTRIES)
  })

  it('reports a matured bond when its maturity passed since the last visit', () => {
    const previous = buildStatusSnapshot({
      bonds: [{ id: 'b1', status: 'active', maturesAt: '2026-06-01T00:00:00.000Z' }],
      now: Date.parse('2026-01-01T00:00:00.000Z'),
    })
    const next = buildStatusSnapshot({
      bonds: [{ id: 'b1', status: 'settled', maturesAt: '2026-06-01T00:00:00.000Z' }],
      now: Date.parse('2026-07-01T00:00:00.000Z'),
    })

    expect(diffSnapshots(previous, next)).toEqual([
      { kind: 'bond-matured', id: 'b1', from: 'active', to: 'settled' },
      { kind: 'bond-status', id: 'b1', from: 'active', to: 'settled' },
    ])
  })

  it('reports changed transaction and attestation statuses', () => {
    const previous = buildStatusSnapshot({
      transactions: [{ id: 't1', status: 'pending' }],
      attestations: [{ id: 'a1', status: 'in-review' }],
    })
    const next = buildStatusSnapshot({
      transactions: [{ id: 't1', status: 'confirmed' }],
      attestations: [{ id: 'a1', status: 'accepted' }],
    })

    expect(diffSnapshots(previous, next)).toEqual([
      { kind: 'transaction-status', id: 't1', from: 'pending', to: 'confirmed' },
      { kind: 'attestation-status', id: 'a1', from: 'in-review', to: 'accepted' },
    ])
  })

  it('ignores unchanged values and items seen for the first time', () => {
    const previous = buildStatusSnapshot({ transactions: [{ id: 't1', status: 'pending' }] })
    const next = buildStatusSnapshot({
      transactions: [
        { id: 't1', status: 'pending' },
        { id: 't2', status: 'failed' },
      ],
    })

    expect(diffSnapshots(previous, next)).toEqual([])
  })

  it('clears only the scoped snapshot', () => {
    saveStatusSnapshot(emptyStatusSnapshot(), WALLET_A, 'test')
    saveStatusSnapshot(emptyStatusSnapshot(), WALLET_A, 'public')
    clearStatusSnapshot(WALLET_A, 'test')
    expect(loadStatusSnapshot(WALLET_A, 'test')).toBeNull()
    expect(loadStatusSnapshot(WALLET_A, 'public')).not.toBeNull()
  })
})
