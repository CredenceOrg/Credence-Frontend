import { useRef, useState, useCallback, useEffect } from 'react'
import { useWallet } from '../context/WalletContext'
import { useSettings } from '../context/SettingsContext'
import { useUsdcBalance } from '../hooks/useUsdcBalance'
import { formatUsdc } from '../lib/format'
import { setActiveNotificationWallet } from '../lib/notificationHistory'
import WalletConnect from './WalletConnect'
import ConnectWalletDialog from './ConnectWalletDialog'

/**
 * Container component that wires the real WalletContext and USDC balance
 * into WalletConnect's controlled-mode props.
 *
 * This replaces the bare uncontrolled <WalletConnect /> in Layout so that:
 * - Connect → opens the real Freighter dialog (via ConnectWalletDialog)
 * - Disconnect → calls WalletContext.disconnect(), ending the real session
 * - Balance → shows the actual USDC balance from Horizon, never a placeholder
 * - Network → uses the wallet-reported network for the explorer link, falling
 *   back to the app's selected network when the wallet reports none
 */
export default function HeaderWallet({ className }: { className?: string }) {
  const {
    address,
    isConnected,
    isConnecting,
    disconnect,
    network: walletNetwork,
  } = useWallet()
  const { network: settingsNetwork } = useSettings()
  const { balance, status: balanceStatus } = useUsdcBalance()

  const [connectOpen, setConnectOpen] = useState(false)

  useEffect(() => {
    setActiveNotificationWallet(isConnected && address ? address : null)
  }, [isConnected, address])

  // WalletConnect exposes its active trigger button so focus can return there
  // when the dialog closes.
  const connectButtonRef = useRef<HTMLButtonElement>(null)

  const handleConnect = useCallback(() => {
    setConnectOpen(true)
  }, [])

  const handleDialogClose = useCallback(() => {
    setConnectOpen(false)
  }, [])

  const handleDisconnect = useCallback(() => {
    disconnect()
  }, [disconnect])

  // Derive the controlled status from the real wallet state.
  const status = isConnecting ? 'connecting' : isConnected ? 'connected' : 'disconnected'

  // Only show a balance hint when Horizon has successfully returned a value.
  // Never fall back to a placeholder number — pass undefined while loading or on error
  // so WalletConnect renders no balance text at all.
  const balanceHint = balanceStatus === 'ready' ? formatUsdc(balance) : undefined

  // Prefer the network the wallet reports; fall back to the settings network,
  // then to 'public' when neither is available. WalletConnect only accepts
  // 'public' | 'test'.
  const linkNetwork = walletNetwork ?? settingsNetwork
  const walletConnectNetwork: 'public' | 'test' = linkNetwork === 'test' ? 'test' : 'public'

  return (
    <>
      <WalletConnect
        status={status}
        address={address}
        network={walletConnectNetwork}
        balanceHint={balanceHint}
        onConnect={handleConnect}
        onDisconnect={handleDisconnect}
        triggerRef={connectButtonRef}
        className={className}
      />
      <ConnectWalletDialog
        open={connectOpen}
        onClose={handleDialogClose}
        returnFocusRef={connectButtonRef}
      />
    </>
  )
}
