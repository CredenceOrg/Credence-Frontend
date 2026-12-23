import './StatusBadge.css'
import { useTranslation } from 'react-i18next'
import TooltipOnOverflow from './TooltipOnOverflow'

/** The four lifecycle states a bond or operation can occupy. */
export type StatusBadgeVariant = 'pending' | 'active' | 'completed' | 'failed'

export interface StatusBadgeProps {
  /** Lifecycle status variant. */
  variant: StatusBadgeVariant
  /** Optional display label override. Defaults to the translated variant name. */
  label?: string
  /** Additional class names appended to the badge root. */
  className?: string
  /**
   * Optional screen-reader-only prefix rendered before the visible label so
   * assistive technology can announce the badge in context (e.g. `"Bond status:"`
   * produces `"Bond status: Pending"` when read aloud). No extra DOM is added
   * when this prop is omitted.
   */
  srPrefix?: string
  /**
   * Accessible label for the badge element. Defaults to the display label.
   * When omitted, the screen-reader prefix is included when one is provided.
   */
  ariaLabel?: string
}

export default function StatusBadge({
  variant,
  label,
  className = '',
  srPrefix,
  ariaLabel,
}: StatusBadgeProps) {
  const { t } = useTranslation()
  const displayLabel = label ?? t(`status.${variant}`)
  const accessibleLabel = ariaLabel ?? (srPrefix ? `${srPrefix} ${displayLabel}` : displayLabel)

  return (
    <TooltipOnOverflow content={displayLabel}>
      <span
        className={`status-badge status-badge--${variant} ${className}`.trim()}
        aria-label={accessibleLabel}
      >
        {srPrefix && <span className="sr-only">{srPrefix} </span>}
        {displayLabel}
      </span>
    </TooltipOnOverflow>
  )
}
