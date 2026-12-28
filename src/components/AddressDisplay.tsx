import { useState } from 'react'
import useCopyToClipboard from '../hooks/useCopyToClipboard'
import { useToast } from './ToastProvider'
import { truncateAddress, formatAddressForDisplay, type AddressDisplayMode } from '../lib/stellar'
import TooltipOnOverflow from './TooltipOnOverflow'
import { useAddressLabel } from '../hooks/useAddressLabel'
import { useSettings } from '../context/SettingsContext'
import './AddressDisplay.css'

export interface AddressDisplayProps {
  address?: string | null
  className?: string
  showCopyButton?: boolean
  isLoading?: boolean
  error?: Error | string | null
  onRetry?: () => void
  isStale?: boolean
  hasPermission?: boolean
  showLabel?: boolean
}

export default function AddressDisplay({
  address,
  className = '',
  showCopyButton = true,
  isLoading = false,
  error = null,
  onRetry,
  isStale = false,
  hasPermission = true,
  showLabel = true,
}: AddressDisplayProps) {
  const { copy, copied } = useCopyToClipboard()
  const { addToast } = useToast()
  const { addressDisplay } = useSettings()
  const label = useAddressLabel(address)
  const [isHovered, setIsHovered] = useState(false)
  const [isFocused, setIsFocused] = useState(false)

  if (error) {
    const errorMessage = typeof error === 'string' ? error : error.message
    return (
      <div className={`address-display address-display--error ${className}`}>
        <span className="address-display__error-msg">Error: {errorMessage}</span>
        {onRetry && (
          <button type="button" className="address-display__retry-btn" onClick={onRetry}>
            Retry
          </button>
        )}
      </div>
    )
  }

  if (isLoading) {
    return (
      <div className={`address-display address-display--loading ${className}`} aria-busy="true">
        <span className="address-display__address">Loading...</span>
      </div>
    )
  }

  if (!hasPermission) {
    return (
      <div className={`address-display address-display--no-permission ${className}`}>
        <span className="address-display__address" title="Address hidden">
          ••••••••••••••••••••••••••••••••••••••••
        </span>
      </div>
    )
  }

  const safeAddress = address || ''
  const shouldShowLabel = showLabel && label

  const handleCopy = async () => {
    if (!safeAddress) return
    const success = await copy(safeAddress)
    if (success) {
      addToast('success', 'Address copied to clipboard')
    }
  }

  const showFull = isHovered || isFocused
  const formattedAddress = formatAddressForDisplay(
    safeAddress,
    addressDisplay as AddressDisplayMode
  )
  const displayText = showFull ? safeAddress : formattedAddress

  // For screen readers: announce label and address when both are present
  const ariaLabel = shouldShowLabel ? `${label}, ${safeAddress}` : safeAddress
  const tooltipContent = shouldShowLabel ? `${label}\n${safeAddress}` : safeAddress

  return (
    <div className={`address-display ${isStale ? 'address-display--stale' : ''} ${className}`}>
      <TooltipOnOverflow content={tooltipContent} forceShow>
        <code
          className="address-display__address"
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- <code> is keyboard-focusable for copy-on-focus UX
          tabIndex={0}
          title={tooltipContent}
          aria-label={ariaLabel}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
        >
          {shouldShowLabel ? `${label} · ` : ''}
          {displayText}
        </code>
      </TooltipOnOverflow>
      {showCopyButton && safeAddress && (
        <button
          type="button"
          className="address-display__copy-btn"
          onClick={handleCopy}
          aria-label={copied ? 'Copied' : 'Copy address'}
        >
          {copied ? (
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <polyline points="20 6 9 17 4 12" />
            </svg>
          ) : (
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
            </svg>
          )}
        </button>
      )}
    </div>
  )
}
