import { useCallback, useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { useFocusTrap } from '../hooks/useFocusTrap'
import { useProductUpdates } from '../hooks/useProductUpdates'
import { useScrollPreserver } from '../hooks/useScrollPreserver'
import i18n from '../i18n/config'
import { resolveIntlLocale, useLocaleFormatters } from '../i18n/useLocaleFormatters'
import { formatDate as formatIntlDate } from '../lib/format'
import type { ProductUpdate } from '../data/productUpdates'
import Button from './Button'
import VirtualizedList from './VirtualizedList'
import './WhatsNewDialog.css'

export interface WhatsNewDialogProps {
  open: boolean
  onClose: () => void
  /**
   * Optional ref whose element will receive focus after the dialog closes.
   * When omitted, focus returns to whichever element was active before opening.
   */
  returnFocusRef?: React.RefObject<HTMLElement | null>
}

const TAG_LABELS: Record<ProductUpdate['tag'], string> = {
  feature: 'New',
  improvement: 'Improved',
  fix: 'Fixed',
}

export function formatDate(isoDate: string, locale?: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`)
  // A malformed feed entry must not crash the drawer (or surface the literal
  // "Invalid Date"): fall back to the raw value so the failure is diagnosable.
  if (Number.isNaN(date.getTime())) return isoDate
  // `new Date('2023-02-29T00:00:00Z')` silently rolls over to March 1. Compare
  // the calendar parts so an out-of-range date is surfaced verbatim instead of
  // being silently re-dated.
  const [year, month, day] = isoDate.slice(0, 10).split('-')
  if (
    date.getUTCFullYear() !== Number(year) ||
    date.getUTCMonth() + 1 !== Number(month) ||
    date.getUTCDate() !== Number(day)
  ) {
    return isoDate
  }
  return formatIntlDate(date, 'long', locale ?? resolveIntlLocale(i18n.language), 'UTC')
}

/**
 * Slide-in drawer listing recent product updates ("What's New" / Changelog).
 *
 * - Sourced from JSON feed (`/changelog.json`) with fallback to static items.
 * - Renders via a React portal into `document.body`.
 * - Focus is trapped inside while open; restored on close.
 * - Escape and backdrop click close the drawer.
 * - Marks all updates as read on open, clearing the notification badge and persisting state.
 */
export default function WhatsNewDialog({
  open,
  onClose,
  returnFocusRef,
  updates: updatesProp,
  unreadCount: unreadCountProp,
  isLoading: isLoadingProp,
  error: errorProp,
  markAllRead: markAllReadProp,
  refetch: refetchProp,
}: WhatsNewDialogProps) {
  const { t } = useTranslation()
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const { updates, unreadCount, isLoading, error, markAllRead, refetch } = useProductUpdates()
  const { locale } = useLocaleFormatters()
  const local = useProductUpdates()
  const updates = updatesProp ?? local.updates
  const unreadCount = unreadCountProp ?? local.unreadCount
  const isLoading = isLoadingProp ?? local.isLoading
  const error = errorProp ?? local.error
  const markAllRead = markAllReadProp ?? local.markAllRead
  const refetch = refetchProp ?? local.refetch

  const handleClose = useCallback(() => onClose(), [onClose])

  useScrollPreserver({ isActive: open })

  useFocusTrap({
    containerRef: dialogRef,
    isActive: open,
    initialFocusRef: closeButtonRef,
    returnFocusRef,
    onEscape: handleClose,
  })

  useEffect(() => {
    if (!open) return
    markAllRead()
  }, [open, markAllRead])

  // Tracks whether the current interaction began on the backdrop itself. A
  // click event's target is the nearest common ancestor of where the press and
  // release happened, so without this a press that starts inside the dialog and
  // ends on the backdrop is reported as a backdrop click and closes the drawer
  // mid-interaction (e.g. while selecting text or dragging the scrollbar).
  const backdropPressRef = useRef(false)

  const handleBackdropMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    backdropPressRef.current = event.target === event.currentTarget
  }

  const handleBackdropClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const pressedOnBackdrop = backdropPressRef.current
    backdropPressRef.current = false
    if (pressedOnBackdrop && event.target === event.currentTarget) handleClose()
  }

  if (!open) return null

  return createPortal(
    <div
      className="whats-new-dialog__backdrop"
      onMouseDown={handleBackdropMouseDown}
      onClick={handleBackdropClick}
      aria-hidden={true}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="whats-new-dialog"
      >
        <header className="whats-new-dialog__header">
          <div className="whats-new-dialog__title-container">
            <h2 id={titleId} className="whats-new-dialog__title">
              What&rsquo;s New
            </h2>
            {unreadCount > 0 && (
              <span className="whats-new-dialog__unread-badge">{unreadCount} unread</span>
            )}
          </div>
          <Button
            ref={closeButtonRef}
            type="button"
            variant="ghost"
            className="whats-new-dialog__close"
            aria-label="Close What's New"
            onClick={handleClose}
          >
            <span aria-hidden="true">&#x2715;</span>
          </Button>
        </header>

        {isLoading && updates.length === 0 ? (
          <div className="whats-new-dialog__loading" role="status" aria-live="polite">
            <div className="whats-new-dialog__spinner" />
            <p>{t('whatsNew.loading')}</p>
          </div>
        ) : error && updates.length === 0 ? (
          <div className="whats-new-dialog__error" role="alert">
            <p>{t('whatsNew.loadError')}</p>
            <Button type="button" variant="secondary" onClick={refetch}>
              {t('whatsNew.retry')}
            </Button>
          </div>
        ) : (
          <VirtualizedList
            className="whats-new-dialog__list"
            role="list"
            ariaLabel="Recent product updates"
            items={updates}
            itemHeight={118}
            containerHeight={420}
            getItemKey={(update, index) => `${update.id}-${index}`}
            renderItem={(update) => (
              <li className="whats-new-dialog__item">
                <div className="whats-new-dialog__item-meta">
                  <span
                    className={`whats-new-dialog__tag whats-new-dialog__tag--${update.tag}`}
                    aria-label={TAG_LABELS[update.tag] ?? update.tag}
                  >
                    {TAG_LABELS[update.tag] ?? update.tag}
                  </span>
                  <time className="whats-new-dialog__date" dateTime={update.date}>
                    {formatDate(update.date, locale)}
                  </time>
                </div>
                <p className="whats-new-dialog__item-title">{update.title}</p>
                <p className="whats-new-dialog__item-description">{update.description}</p>
              </li>
            )}
          />
        )}

        <footer className="whats-new-dialog__footer">
          <Button type="button" variant="secondary" onClick={handleClose}>
            {t('common.close')}
          </Button>
        </footer>
      </div>
    </div>,
    document.body
  )
}

/** Alias export for ChangelogDrawer to provide descriptive component name. */
export const ChangelogDrawer = WhatsNewDialog






