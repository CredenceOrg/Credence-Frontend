import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type Ref,
} from 'react'
import { useTranslation } from 'react-i18next'
import Button from './Button'
import useCopyToClipboard from '../hooks/useCopyToClipboard'
import { setRef } from '../hooks/useForwardRef'
import { formatAddressForDisplay } from '../lib/stellar'
import './WalletConnect.css'

/** Spec-only demo address — no Freighter / SDK calls (issue #832 UI/UX scope). */
export const WALLET_CONNECT_DEMO_ADDRESS =
  'GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H'

export type WalletConnectStatus = 'disconnected' | 'connecting' | 'connected'

export interface WalletConnectProps {
  /** Controlled status. When omitted, the component owns a local demo state machine. */
  status?: WalletConnectStatus
  /** Full Stellar public key when connected. */
  address?: string
  /** Optional balance hint shown in the connected pill (desktop). */
  balanceHint?: string
  /** Network used for the explorer link (`public` | `test`). Defaults to `public`. */
  network?: 'public' | 'test'
  /** Called when the user activates Connect (disconnected → connecting). */
  onConnect?: () => void
  /** Called when the user chooses Disconnect. */
  onDisconnect?: () => void
  /** Optional ref merged onto the active connect/menu trigger button. */
  triggerRef?: Ref<HTMLButtonElement>
  className?: string
}

function explorerAccountUrl(network: 'public' | 'test', address: string): string {
  const path = network === 'test' ? 'testnet' : 'public'
  return `https://stellar.expert/explorer/${path}/account/${encodeURIComponent(address)}`
}

/** Deterministic pastel hue from an address — jazzicon stand-in without new deps. */
function avatarHue(address: string): number {
  let hash = 0
  for (let i = 0; i < address.length; i++) {
    hash = (hash * 31 + address.charCodeAt(i)) >>> 0
  }
  return hash % 360
}

/**
 * Header wallet entry point — disconnected / connecting / connected UI.
 *
 * UI/UX spec only: does not call Freighter. Local demo state simulates a
 * connect round-trip so designers and QA can exercise every state.
 *
 * @see docs/wallet-connect-header.md
 */
export default function WalletConnect({
  status: controlledStatus,
  address: controlledAddress,
  balanceHint,
  network = 'public',
  onConnect,
  onDisconnect,
  triggerRef: externalTriggerRef,
  className = '',
}: WalletConnectProps) {
  const { t } = useTranslation()
  const isControlled = controlledStatus !== undefined

  // Guard: uncontrolled mode is for Storybook / local demos only.
  // In production renders, always pass an explicit `status` prop so the
  // component is driven by real wallet state rather than the internal
  // demo state machine. This fires in dev/test but never in production.
  if (
    !isControlled &&
    typeof process !== 'undefined' &&
    process.env.NODE_ENV !== 'production' &&
    typeof window !== 'undefined' &&
    !(window as unknown as Record<string, unknown>).__STORYBOOK_ADDONS_CHANNEL__
  ) {
    console.warn(
      '[WalletConnect] Rendered without a `status` prop outside Storybook. ' +
        'This activates the internal demo state machine and must not be used in ' +
        'production. Use <HeaderWallet /> in Layout instead.'
    )
  }
  const [internalStatus, setInternalStatus] = useState<WalletConnectStatus>('disconnected')
  const [internalAddress, setInternalAddress] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [liveMessage, setLiveMessage] = useState('')

  const status = isControlled ? controlledStatus! : internalStatus
  const address = isControlled ? (controlledAddress ?? '') : internalAddress

  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const setTriggerRef = useCallback(
    (node: HTMLButtonElement | null) => {
      triggerRef.current = node
      setRef(externalTriggerRef, node)
    },
    [externalTriggerRef]
  )
  const menuRef = useRef<HTMLDivElement>(null)
  const menuId = useId()
  const { copy, copied } = useCopyToClipboard({ timeoutMs: 2000 })

  const truncated = formatAddressForDisplay(address, 'friendly')
  const hue = address ? avatarHue(address) : 200

  const closeMenu = useCallback(() => {
    setMenuOpen(false)
  }, [])

  const handleConnect = useCallback(() => {
    onConnect?.()
    if (isControlled) return

    setInternalStatus('connecting')
    setLiveMessage(t('walletConnect.liveConnecting'))
    window.setTimeout(() => {
      setInternalAddress(WALLET_CONNECT_DEMO_ADDRESS)
      setInternalStatus('connected')
      setLiveMessage(t('walletConnect.liveConnected'))
    }, 900)
  }, [isControlled, onConnect])

  const handleDisconnect = useCallback(() => {
    onDisconnect?.()
    closeMenu()
    if (!isControlled) {
      setInternalAddress('')
      setInternalStatus('disconnected')
    }
    setLiveMessage(t('walletConnect.liveDisconnected'))
    queueMicrotask(() => triggerRef.current?.focus())
  }, [closeMenu, isControlled, onDisconnect])

  const handleCopy = useCallback(async () => {
    if (!address) return
    const ok = await copy(address)
    setLiveMessage(ok ? t('walletConnect.liveCopied') : t('walletConnect.liveCopyFailed'))
  }, [address, copy])

  // Outside click
  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        closeMenu()
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [menuOpen, closeMenu])

  // Escape closes menu and returns focus to the trigger
  useEffect(() => {
    if (!menuOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeMenu()
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [menuOpen, closeMenu])

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]')
    if (!items || items.length === 0) return
    const list = Array.from(items)
    const index = list.indexOf(document.activeElement as HTMLElement)

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      const next = list[(index + 1 + list.length) % list.length]
      next.focus()
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      const prev = list[(index - 1 + list.length) % list.length]
      prev.focus()
    } else if (event.key === 'Home') {
      event.preventDefault()
      list[0].focus()
    } else if (event.key === 'End') {
      event.preventDefault()
      list[list.length - 1].focus()
    }
  }

  if (status === 'disconnected' || status === 'connecting') {
    return (
      <div className={`walletConnect ${className}`.trim()} data-state={status}>
        <Button
          ref={setTriggerRef}
          variant="primary"
          size="sm"
          isLoading={status === 'connecting'}
          loadingText={t('walletConnect.connectingButton')}
          onClick={handleConnect}
          aria-label={
            status === 'connecting' ? t('walletConnect.connectAriaConnecting') : t('walletConnect.connectAriaDisconnected')
          }
          className="walletConnect__connectBtn"
          data-testid="wallet-connect-btn"
        >
          {t('walletConnect.connectButton')}
        </Button>
        <span className="sr-only" aria-live="polite" aria-atomic="true">
          {liveMessage}
        </span>
      </div>
    )
  }

  return (
    <div
      ref={rootRef}
      className={`walletConnect walletConnect--connected ${className}`.trim()}
      data-state="connected"
    >
      <button
        ref={setTriggerRef}
        type="button"
        className="walletConnect__pill"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-controls={menuId}
        onClick={() => setMenuOpen((open) => !open)}
        data-testid="wallet-connected-trigger"
      >
        {/* Let the button derive its name from the visible address and balance.
            A separate aria-label can drift from those values and fail WCAG 2.5.3. */}
        <span className="sr-only">{t('walletConnect.menuSrPrefix')}</span>
        <span
          className="walletConnect__avatar"
          aria-hidden="true"
          style={{
            background: `linear-gradient(135deg, hsl(${hue} 62% 46%), hsl(${(hue + 40) % 360} 55% 62%))`,
          }}
        />
        <span className="walletConnect__meta">
          <span className="walletConnect__address" title={address}>
            {truncated}
          </span>
          {balanceHint ? (
            <span className="walletConnect__balance">{balanceHint}</span>
          ) : null}
        </span>
        <span className="walletConnect__chevron" aria-hidden="true">
          ▾
        </span>
      </button>

      {menuOpen ? (
        <div
          ref={menuRef}
          id={menuId}
          className="walletConnect__menu"
          role="menu" tabIndex={0}
          aria-label={t('walletConnect.menuAriaLabel')}
          onKeyDown={onMenuKeyDown}
        >
          <div className="walletConnect__menuHeader" role="presentation">
            <span className="walletConnect__menuLabel">{t('walletConnect.menuConnected')}</span>
            <code className="walletConnect__menuAddress" title={address}>
              {truncated}
            </code>
          </div>

          <button
            type="button"
            role="menuitem"
            className="walletConnect__menuItem"
            onClick={() => {
              void handleCopy()
            }}
          >
            {copied ? t('walletConnect.menuCopied') : t('walletConnect.menuCopyAddress')}
          </button>

          <a
            role="menuitem"
            className="walletConnect__menuItem"
            href={explorerAccountUrl(network, address)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={closeMenu}
          >
            {t('walletConnect.menuViewExplorer')}
          </a>

          <button
            type="button"
            role="menuitem"
            className="walletConnect__menuItem walletConnect__menuItem--danger"
            onClick={handleDisconnect}
          >
            {t('walletConnect.menuDisconnect')}
          </button>
        </div>
      ) : null}

      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {liveMessage}
      </span>
    </div>
  )
}
