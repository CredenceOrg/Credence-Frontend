import { useCallback, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useSettings } from '../context/SettingsContext'
import { useWallet } from '../context/WalletContext'
import { useBonds } from './useBonds'
import { useTransactions } from './useTransactions'
import { useAttestations } from './useAttestations'
import { appendNotification } from '../lib/notificationHistory'
import { isQuietHoursActive } from '../lib/quietHours'
import {
  buildStatusSnapshot,
  diffSnapshots,
  loadStatusSnapshot,
  saveStatusSnapshot,
  type StatusChange,
  type StatusSnapshot,
} from '../lib/statusSnapshot'

/**
 * Above this many changes in one diff the feed writes a single summary entry
 * instead of one notification per item.
 */
export const STATUS_CHANGE_BATCH_THRESHOLD = 3

function getNotificationApi(): typeof Notification | null {
  if (typeof window === 'undefined') return null
  if (typeof window.Notification !== 'function') return null
  return window.Notification
}

interface FeedContext {
  address: string
  network: string
  quietActive: boolean
  translate: (key: string, options?: Record<string, unknown>) => string
  bondLinks: Map<string, string>
  transactionLinks: Map<string, string>
}

function changeMessage(change: StatusChange, ctx: FeedContext): string {
  switch (change.kind) {
    case 'bond-matured':
      return ctx.translate('notifications.statusChange.bondMatured', { bondId: change.id })
    case 'bond-status':
      return ctx.translate('notifications.statusChange.bondStatus', {
        bondId: change.id,
        status: change.to,
      })
    case 'transaction-status':
      return ctx.translate('notifications.statusChange.transactionStatus', {
        transactionId: change.id.slice(0, 12),
        status: change.to,
      })
    case 'attestation-status':
      return ctx.translate('notifications.statusChange.attestationStatus', {
        status: change.to,
      })
  }
}

function changeLink(change: StatusChange, ctx: FeedContext): string | undefined {
  switch (change.kind) {
    case 'bond-matured':
    case 'bond-status':
      return ctx.bondLinks.get(change.id)
    case 'transaction-status':
      return ctx.transactionLinks.get(change.id)
    case 'attestation-status':
      return '/attestations'
  }
}

function changeType(change: StatusChange): 'info' | 'success' | 'warning' {
  if (change.kind === 'bond-matured') return 'success'
  if (change.kind === 'transaction-status') {
    return change.to === 'failed' ? 'warning' : change.to === 'confirmed' ? 'success' : 'info'
  }
  if (change.kind === 'attestation-status') {
    return change.to === 'accepted'
      ? 'success'
      : change.to === 'needs-update'
        ? 'warning'
        : 'info'
  }
  return change.to === 'settled' ? 'success' : change.to === 'slashed' ? 'warning' : 'info'
}

function recordChanges(changes: StatusChange[], ctx: FeedContext): void {
  const NotificationApi = ctx.quietActive ? null : getNotificationApi()

  const notifySystem = (title: string, body: string, tag: string) => {
    if (!NotificationApi || NotificationApi.permission !== 'granted') return
    try {
      new NotificationApi(title, { body, tag })
    } catch {
      // Permission can be revoked mid-session; the in-app entry still stands.
    }
  }

  if (changes.length > STATUS_CHANGE_BATCH_THRESHOLD) {
    const message = ctx.translate('notifications.statusChange.summary', {
      count: changes.length,
    })
    appendNotification(
      {
        type: 'info',
        message,
        read: false,
        ...(ctx.quietActive ? { suppressed: true } : {}),
      },
      ctx.address
    )
    notifySystem(ctx.translate('notifications.title'), message, `status-summary:${ctx.network}`)
    return
  }

  for (const change of changes) {
    const link = changeLink(change, ctx)
    appendNotification(
      {
        type: changeType(change),
        message: changeMessage(change, ctx),
        read: false,
        ...(ctx.quietActive ? { suppressed: true } : {}),
        ...(link ? { link } : {}),
      },
      ctx.address
    )
    notifySystem(
      ctx.translate('notifications.title'),
      changeMessage(change, ctx),
      `status:${change.kind}:${change.id}`
    )
  }
}

/**
 * Turn status changes that happened between visits into notification history
 * entries. Mounted once from `Layout`.
 *
 * Inert unless the wallet is connected and notifications are enabled. The
 * first visit seeds the snapshot and raises nothing. Quiet hours suppress OS
 * notifications but keep the in-app entry.
 */
export function useStatusChangeFeed(): void {
  const { t } = useTranslation()
  const { toastsEnabled, quietHoursEnabled, quietHoursStart, quietHoursEnd } = useSettings()
  const { address, isConnected, network } = useWallet()
  const enabled = isConnected && typeof address === 'string' && address.length > 0 && toastsEnabled

  const { data: bonds, refetch: refetchBonds } = useBonds({ enabled })
  const { data: transactions, refetch: refetchTransactions } = useTransactions()
  const { items: attestationItems, refetch: refetchAttestations } = useAttestations()

  const translateRef = useRef(t)
  translateRef.current = t

  const settingsRef = useRef({ quietHoursEnabled, quietHoursStart, quietHoursEnd })
  settingsRef.current = { quietHoursEnabled, quietHoursStart, quietHoursEnd }

  const refetchRef = useRef({ refetchBonds, refetchTransactions, refetchAttestations })
  refetchRef.current = { refetchBonds, refetchTransactions, refetchAttestations }

  // Refresh the underlying data when the user returns to the tab so the diff
  // sees changes that happened while the tab was hidden.
  useEffect(() => {
    if (!enabled) return
    if (typeof window === 'undefined') return

    const handleFocus = () => {
      void refetchRef.current.refetchBonds()
      void refetchRef.current.refetchTransactions()
      void refetchRef.current.refetchAttestations()
    }

    window.addEventListener('focus', handleFocus)
    return () => window.removeEventListener('focus', handleFocus)
  }, [enabled])

  const evaluate = useCallback(
    (wallet: string, scopeNetwork: string, next: StatusSnapshot) => {
      const previous = loadStatusSnapshot(wallet, scopeNetwork)
      // First visit (or unreadable snapshot): seed only.
      if (!previous) {
        saveStatusSnapshot(next, wallet, scopeNetwork)
        return
      }

      const changes = diffSnapshots(previous, next)
      saveStatusSnapshot(next, wallet, scopeNetwork)
      if (changes.length === 0) return

      const maturedBondIds = new Set(
        changes.filter((change) => change.kind === 'bond-matured').map((change) => change.id)
      )
      // One bond should not produce two entries for the same transition.
      const deduped = changes.filter(
        (change) => !(change.kind === 'bond-status' && maturedBondIds.has(change.id))
      )

      const { quietHoursEnabled: qEnabled, quietHoursStart: qStart, quietHoursEnd: qEnd } =
        settingsRef.current

      recordChanges(deduped, {
        address: wallet,
        network: scopeNetwork,
        quietActive: isQuietHoursActive({ enabled: qEnabled, start: qStart, end: qEnd }),
        translate: translateRef.current,
        bondLinks: new Map(bonds.map((bond) => [bond.id, `/bond/${bond.id}`])),
        transactionLinks: new Map(
          transactions.map((tx) => [tx.id, `/transactions/${tx.hash}`])
        ),
      })
    },
    [bonds, transactions]
  )

  useEffect(() => {
    if (!enabled || !address) return

    const scopeNetwork = network || 'unknown'
    const next = buildStatusSnapshot({
      bonds: bonds.map((bond) => ({
        id: bond.id,
        status: bond.status,
        maturesAt: bond.maturesAt ?? null,
      })),
      transactions: transactions.map((tx) => ({ id: tx.id, status: tx.status })),
      attestations: attestationItems
        .filter((item) => typeof item.status === 'string')
        .map((item) => ({ id: item.id, status: item.status as string })),
    })

    evaluate(address, scopeNetwork, next)
  }, [enabled, address, network, bonds, transactions, attestationItems, evaluate])
}
