import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { advanceIdentityEpoch } from '../api'
import { useSettings } from './SettingsContext'
import { useWallet as useWalletState, type UseWalletState } from '../hooks/useWallet'
import { useIdleTimeout } from '../hooks/useIdleTimeout'
import { useToast } from '../components/ToastProvider'
import SessionTimeoutDialog from '../components/SessionTimeoutDialog'
import ReauthPrompt, { type ReauthReason } from '../components/ReauthPrompt'
import { emitWalletSessionEvent, generateCorrelationId } from '../lib/walletAudit'
import { clearDraft } from '../components/createBondDraft'
import { purgeSessionStorage, requestServiceWorkerApiCachePurge } from '../lib/storageRegistry'
import { clearApiQueryCache } from '../hooks/useApiQuery'
import { getWalletAdapter } from '../lib/wallet/registry'
import { createCrossTabBus, type CrossTabMessage, type CrossTabMessageType } from '../lib/crossTab'
import {} from '../lib/freighterClient'

export type WalletStateValue = Pick<
  UseWalletState,
  | 'address'
  | 'isConnected'
  | 'isConnecting'
  | 'isRestoring'
  | 'error'
  | 'network'
  | 'adapterId'
  | 'availableAdapters'
> & {
  connected: boolean
  lastReauthTime: number | null
}

export type WalletActionsValue = Pick<
  UseWalletState,
  'connect' | 'disconnect' | 'selectAdapter' | 'signTransaction'
> & {
  reauth: () => Promise<boolean>
  requestReauth: (reason?: ReauthReason) => Promise<boolean>
  isReauthRequired: () => boolean
}

export type WalletContextValue = WalletStateValue & WalletActionsValue

const defaultWalletState: WalletStateValue = {
  address: '',
  isConnected: false,
  connected: false,
  isConnecting: false,
  isRestoring: false,
  error: null,
  network: null,
  adapterId: undefined,
  availableAdapters: undefined,
  lastReauthTime: null,
}

const defaultWalletActions: WalletActionsValue = {
  connect: async () => {},
  disconnect: () => {},
  selectAdapter: undefined,
  signTransaction: undefined,
  reauth: async () => false,
  requestReauth: async () => false,
  isReauthRequired: () => false,
}

const WalletStateContext = createContext<WalletStateValue>(defaultWalletState)
const WalletActionsContext = createContext<WalletActionsValue>(defaultWalletActions)

/**
 * Read shared wallet state only (`address`, `isConnected`, `connected`,
 * `isConnecting`, `isRestoring`, `error`, `network`, `adapterId`,
 * `availableAdapters`, `lastReauthTime`).
 * Must be used within `WalletProvider`.
 */
export function useWalletStateContext(): WalletStateValue {
  return useContext(WalletStateContext)
}

/**
 * Read stable wallet action callbacks (`connect`, `disconnect`, `selectAdapter`,
 * `signTransaction`, `reauth`, `requestReauth`, `isReauthRequired`) without
 * subscribing to wallet state updates.
 * Must be used within `WalletProvider`.
 */
export function useWalletActions(): WalletActionsValue {
  return useContext(WalletActionsContext)
}

/**
 * Read combined wallet connection state and actions.
 * Compatible facade over `useWalletStateContext()` and `useWalletActions()`.
 * Prefer `useWalletActions()` in dispatch-only components to avoid re-renders
 * when wallet state changes. Must be used within `WalletProvider`.
 */
export function useWalletContext(): WalletContextValue {
  const state = useContext(WalletStateContext)
  const actions = useContext(WalletActionsContext)
  return useMemo(() => ({ ...state, ...actions }), [state, actions])
}

/**
 * Read shared wallet connection state and actions with the legacy `connected` alias.
 * Compatible facade over `WalletStateContext` and `WalletActionsContext`.
 * Prefer `useWalletActions()` for dispatch-only consumers.
 */
export function useWallet(): WalletContextValue {
  return useWalletContext()
}

/** Minutes after the last re-auth before sensitive actions require it again. */
const REAUTH_THRESHOLD_MINUTES = 15

const IDLE_TIMEOUT_MS = 15 * 60 * 1000
const WARNING_THRESHOLD_MS = 60 * 1000

interface WalletDialogsProps {
  isConnected: boolean
  onLogout: () => void
  onReauthConfirm: () => Promise<void>
  onReauthCancel: () => void
  reauthReason: ReauthReason | undefined
  registerControls: (controls: {
    dismissWarning: () => void
    setReauthPromptOpen: (open: boolean) => void
  }) => void
}

/**
 * Isolates idle-timeout warning and re-auth dialog local state from
 * `WalletProvider` so opening/closing dialogs or countdown ticks never
 * re-render `WalletProvider` or invalidate its memoized contexts.
 */
function WalletSessionDialogs({
  isConnected,
  onLogout,
  onReauthConfirm,
  onReauthCancel,
  reauthReason,
  registerControls,
}: WalletDialogsProps) {
  const [showWarning, setShowWarning] = useState(false)
  const [showReauthPrompt, setShowReauthPrompt] = useState(false)
  const [warningExpiresAt, setWarningExpiresAt] = useState<number>(0)

  useEffect(() => {
    registerControls({
      dismissWarning: () => setShowWarning(false),
      setReauthPromptOpen: setShowReauthPrompt,
    })
  }, [registerControls])

  const handleStayLoggedIn = useCallback(() => {
    setShowWarning(false)
  }, [])

  useIdleTimeout({
    timeoutMs: isConnected ? IDLE_TIMEOUT_MS - WARNING_THRESHOLD_MS : 0,
    onIdle: () => {
      if (isConnected) {
        setShowWarning(true)
        setWarningExpiresAt(Date.now() + WARNING_THRESHOLD_MS)
      }
    },
    onActivity: () => {
      if (showWarning) {
        setShowWarning(false)
      }
    },
  })

  // Final logout timer when warning is shown
  useIdleTimeout({
    timeoutMs: showWarning ? WARNING_THRESHOLD_MS : 0,
    onIdle: onLogout,
  })

  return (
    <>
      <SessionTimeoutDialog
        open={showWarning}
        expiresAt={warningExpiresAt}
        onStayLoggedIn={handleStayLoggedIn}
        onLogout={onLogout}
      />
      <ReauthPrompt
        open={showReauthPrompt}
        onConfirm={onReauthConfirm}
        onCancel={onReauthCancel}
        reason={reauthReason}
      />
    </>
  )
}

/**
 * Provides memoized wallet state (`WalletStateContext`) and stable wallet
 * action callbacks (`WalletActionsContext`) to the component tree.
 *
 * Hooks:
 * - `useWallet()` / `useWalletContext()` — combined state + actions facade
 * - `useWalletStateContext()` — wallet state only
 * - `useWalletActions()` — stable action callbacks only (no re-render on state changes)
 */
export function WalletProvider({ children }: { children: React.ReactNode }) {
  const { network } = useSettings()
  const reauthThresholdMinutes = REAUTH_THRESHOLD_MINUTES
  const wallet = useWalletState(network)
  const { addToast } = useToast()
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [lastReauthTime, setLastReauthTime] = useState<number | null>(null)
  const logoutGenRef = useRef(0)
  const latestWalletRef = useRef(wallet)
  // eslint-disable-next-line react-hooks/refs -- keep ref synced so stable callbacks read latest wallet state
  latestWalletRef.current = wallet
  const lastReauthTimeRef = useRef(lastReauthTime)
  // eslint-disable-next-line react-hooks/refs -- keep ref synced so stable callbacks read latest reauth timestamp
  lastReauthTimeRef.current = lastReauthTime
  const dialogControlsRef = useRef<{
    dismissWarning: () => void
    setReauthPromptOpen: (open: boolean) => void
  }>({
    dismissWarning: () => {},
    setReauthPromptOpen: () => {},
  })
  const registerDialogControls = useCallback(
    (controls: { dismissWarning: () => void; setReauthPromptOpen: (open: boolean) => void }) => {
      dialogControlsRef.current = controls
    },
    []
  )
  const crossTabBusRef = useRef<ReturnType<typeof createCrossTabBus> | null>(null)
  const previousNetworkRef = useRef(network)
  const pendingReauthRef = useRef<{
    promise: Promise<boolean>
    resolve: (success: boolean) => void
  } | null>(null)
  const pendingReauthReasonRef = useRef<ReauthReason | undefined>(undefined)
  const [reauthReason, setReauthReason] = useState<ReauthReason | undefined>(undefined)

  const finishReauthPrompt = useCallback((success: boolean) => {
    dialogControlsRef.current.setReauthPromptOpen(false)
    const pending = pendingReauthRef.current
    pendingReauthRef.current = null
    if (pendingReauthReasonRef.current !== undefined) {
      pendingReauthReasonRef.current = undefined
      setReauthReason(undefined)
    }
    pending?.resolve(success)
  }, [])

  // Atomic reauth-time tracking: derive directly from wallet address rather
  // than scheduling separate state updates after connect/reauth calls. This
  // prevents lastReauthTime from being set after a concurrent disconnect.
  useEffect(() => {
    if (wallet.isConnected && lastReauthTime === null) {
      setLastReauthTime(Date.now())
    }
    if (!wallet.isConnected) {
      setLastReauthTime(null)
    }
  }, [wallet.isConnected, lastReauthTime])

  const teardownSession = useCallback(
    (options: {
      reason: CrossTabMessageType
      correlationId: string
      remote?: boolean
      sourceTabId?: string
    }) => {
      logoutGenRef.current += 1
      finishReauthPrompt(false)
      const currentWallet = latestWalletRef.current
      const prevAddress = currentWallet.address
      const prevNetwork = currentWallet.network
      // An explicit disconnect discards drafts even when the wizard is unmounted.
      // Idle re-authentication and switching networks retain their scoped draft.
      if (options.reason === 'disconnect' && prevAddress && prevNetwork) {
        clearDraft(prevAddress, prevNetwork)
      }
      advanceIdentityEpoch()
      currentWallet.disconnect()
      // Session boundary in every tab: purge only session-scoped storage (device
      // preferences and wallet-namespaced data survive, see storageRegistry),
      // drop the in-memory API query cache, and ask the service worker to drop
      // its cached API responses.
      purgeSessionStorage()
      clearApiQueryCache()
      requestServiceWorkerApiCachePurge()
      dialogControlsRef.current.dismissWarning()

      const expired = options.reason === 'idle-lock'
      emitWalletSessionEvent(expired ? 'session_expired' : 'session_disconnected', {
        address: null,
        network: null,
        correlationId: options.correlationId,
        metadata: {
          previousAddress: prevAddress || null,
          previousNetwork: prevNetwork || null,
          reason:
            options.reason === 'idle-lock'
              ? 'inactivity'
              : options.reason === 'network-change'
                ? 'network-change'
                : 'manual-disconnect',
          remoteTriggered: Boolean(options.remote),
          sourceTabId: options.sourceTabId ?? null,
        },
      })

      navigate('/signin')
      if (options.remote) {
        addToast('warning', t('session.toasts.endedInAnotherTab'))
      } else if (expired) {
        addToast('warning', t('session.toasts.loggedOutInactivity'))
      }
    },
    [navigate, addToast, finishReauthPrompt, t]
  )

  const handleLogout = useCallback(() => {
    const correlationId = generateCorrelationId('session-idle-expiry')
    crossTabBusRef.current?.publish('idle-lock', { correlationId })
    teardownSession({ reason: 'idle-lock', correlationId })
  }, [teardownSession])

  const disconnect = useCallback(() => {
    const correlationId = generateCorrelationId('wallet-disconnect')
    crossTabBusRef.current?.publish('disconnect', { correlationId })
    teardownSession({ reason: 'disconnect', correlationId })
  }, [teardownSession])

  useEffect(() => {
    const bus = createCrossTabBus((message: CrossTabMessage) => {
      // Remote messages are handled locally and deliberately never republished.
      teardownSession({
        reason: message.type,
        correlationId: message.correlationId,
        remote: true,
        sourceTabId: message.tabId,
      })
    })
    crossTabBusRef.current = bus
    return () => {
      bus.close()
      crossTabBusRef.current = null
    }
  }, [teardownSession])

  useEffect(() => {
    if (previousNetworkRef.current === network) return
    previousNetworkRef.current = network
    const correlationId = generateCorrelationId('network-change')
    crossTabBusRef.current?.publish('network-change', { correlationId, network })
    teardownSession({ reason: 'network-change', correlationId })
  }, [network, teardownSession])

  const isReauthRequired = useCallback(() => {
    const currentLastReauth = lastReauthTimeRef.current
    if (!latestWalletRef.current.isConnected || currentLastReauth === null) {
      return true
    }
    const elapsedMs = Date.now() - currentLastReauth
    const thresholdMs = reauthThresholdMinutes * 60 * 1000
    return elapsedMs >= thresholdMs
  }, [reauthThresholdMinutes])

  const reauth = useCallback(async () => {
    const gen = logoutGenRef.current
    const session = latestWalletRef.current

    try {
      if (!session.isConnected || !session.address) {
        await session.connect()
        const connectedWallet = latestWalletRef.current
        if (
          logoutGenRef.current !== gen ||
          !connectedWallet.isConnected ||
          !connectedWallet.address
        ) {
          return false
        }
        setLastReauthTime(Date.now())
        return true
      }

      const adapter = getWalletAdapter(session.adapterId)
      const access = await adapter.connect()
      if (!access.ok) return false
      if (logoutGenRef.current !== gen) return false
      if (access.address !== session.address) {
        disconnect()
        return false
      }

      const activeAddress = await adapter.getAddress()
      if (logoutGenRef.current !== gen) return false

      if (!activeAddress || activeAddress !== session.address) {
        if (activeAddress && activeAddress !== session.address) disconnect()
        return false
      }

      const latestWallet = latestWalletRef.current
      if (
        !latestWallet.isConnected ||
        latestWallet.address !== session.address ||
        logoutGenRef.current !== gen
      ) {
        return false
      }

      setLastReauthTime(Date.now())
      return true
    } catch {
      addToast('danger', t('session.toasts.unableToVerify'))
      return false
    }
  }, [addToast, disconnect, t])

  const requestReauth = useCallback(
    (reason?: ReauthReason) => {
      if (!isReauthRequired()) return Promise.resolve(true)
      if (pendingReauthRef.current) return pendingReauthRef.current.promise

      let resolve!: (success: boolean) => void
      const promise = new Promise<boolean>((yes) => {
        resolve = yes
      })
      pendingReauthRef.current = { promise, resolve }
      pendingReauthReasonRef.current = reason
      setReauthReason(reason)
      dialogControlsRef.current.setReauthPromptOpen(true)
      return promise
    },
    [isReauthRequired]
  )

  const handleReauthConfirm = useCallback(async () => {
    const success = await reauth()
    finishReauthPrompt(success)
  }, [finishReauthPrompt, reauth])

  const handleReauthCancel = useCallback(() => {
    finishReauthPrompt(false)
  }, [finishReauthPrompt])

  const stateValue = useMemo<WalletStateValue>(
    () => ({
      address: wallet.address,
      isConnected: wallet.isConnected,
      connected: wallet.isConnected,
      isConnecting: wallet.isConnecting,
      isRestoring: wallet.isRestoring,
      error: wallet.error,
      network: wallet.network,
      adapterId: wallet.adapterId,
      availableAdapters: wallet.availableAdapters,
      lastReauthTime,
    }),
    [
      wallet.address,
      wallet.isConnected,
      wallet.isConnecting,
      wallet.isRestoring,
      wallet.error,
      wallet.network,
      wallet.adapterId,
      wallet.availableAdapters,
      lastReauthTime,
    ]
  )

  const actionsValue = useMemo<WalletActionsValue>(
    () => ({
      connect: wallet.connect,
      disconnect,
      selectAdapter: wallet.selectAdapter,
      signTransaction: wallet.signTransaction,
      reauth,
      requestReauth,
      isReauthRequired,
    }),
    [
      wallet.connect,
      disconnect,
      wallet.selectAdapter,
      wallet.signTransaction,
      reauth,
      requestReauth,
      isReauthRequired,
    ]
  )

  return (
    <WalletActionsContext.Provider value={actionsValue}>
      <WalletStateContext.Provider value={stateValue}>
        {children}
        <WalletSessionDialogs
          isConnected={wallet.isConnected}
          onLogout={handleLogout}
          onReauthConfirm={handleReauthConfirm}
          onReauthCancel={handleReauthCancel}
          reauthReason={reauthReason}
          registerControls={registerDialogControls}
        />
      </WalletStateContext.Provider>
    </WalletActionsContext.Provider>
  )
}
