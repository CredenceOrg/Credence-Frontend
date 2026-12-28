import { useEffect, useRef, useState, useId } from 'react'
import { useTranslation } from 'react-i18next'
import { createPortal } from 'react-dom'
import { useFocusTrap } from '../hooks/useFocusTrap'
import { useScrollPreserver } from '../hooks/useScrollPreserver'
import Button from './Button'
import './SessionTimeoutDialog.css'

const ANNOUNCEMENT_THRESHOLDS = [60, 30, 10, 0]

export interface SessionTimeoutDialogProps {
  open: boolean
  onStayLoggedIn: () => void | Promise<void>
  onLogout: () => void
  timeLeftSeconds?: number
  expiresAt?: number
}

function calculateSecondsLeft(expiresAt: number): number {
  return Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000))
}

function shouldAnnounce(secondsLeft: number, previousSecondsLeft: number): boolean {
  return ANNOUNCEMENT_THRESHOLDS.some(
    (threshold) => previousSecondsLeft > threshold && secondsLeft <= threshold
  )
}

/**
 * Dialog shown when the user's session is about to expire due to inactivity.
 * Provides a one-click button to extend the session and announces countdown
 * milestones only at thresholds to avoid screen reader spam.
 */
export default function SessionTimeoutDialog({
  open,
  onStayLoggedIn,
  onLogout,
  timeLeftSeconds,
  expiresAt,
}: SessionTimeoutDialogProps) {
  const { t } = useTranslation()
  const dialogRef = useRef<HTMLDivElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const descId = useId()
  const announcementId = useId()

  // For backward compatibility: if timeLeftSeconds is provided but not expiresAt,
  // calculate expiresAt from timeLeftSeconds
  const effectiveExpiresAt = useRef<number>(0)
  if (expiresAt !== undefined) {
    effectiveExpiresAt.current = expiresAt
  } else if (timeLeftSeconds !== undefined) {
    effectiveExpiresAt.current = Date.now() + timeLeftSeconds * 1000
  }

  const [secondsLeft, setSecondsLeft] = useState(() =>
    calculateSecondsLeft(effectiveExpiresAt.current)
  )
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [extensionError, setExtensionError] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const submissionInFlightRef = useRef(false)
  const previousSecondsLeftRef = useRef(secondsLeft)
  const isMountedRef = useRef(true)

  useScrollPreserver({ isActive: open })

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  useFocusTrap({
    containerRef: dialogRef,
    isActive: open,
    initialFocusRef: confirmRef,
    onEscape: onLogout,
  })

  // Reset state when dialog opens
  useEffect(() => {
    if (!open) {
      setAnnouncement('')
      setExtensionError(null)
      setIsSubmitting(false)
      submissionInFlightRef.current = false
      return
    }

    // Recalculate expiresAt when dialog opens
    if (expiresAt !== undefined) {
      effectiveExpiresAt.current = expiresAt
    } else if (timeLeftSeconds !== undefined) {
      effectiveExpiresAt.current = Date.now() + timeLeftSeconds * 1000
    }

    setSecondsLeft(calculateSecondsLeft(effectiveExpiresAt.current))
    previousSecondsLeftRef.current = calculateSecondsLeft(effectiveExpiresAt.current)
    setAnnouncement(
      t('session.timeout.announceCountdown', {
        seconds: previousSecondsLeftRef.current,
      })
    )
  }, [open, expiresAt, timeLeftSeconds, t])

  // Main countdown effect: update secondsLeft every second based on absolute timestamp
  useEffect(() => {
    if (!open || secondsLeft <= 0) return

    const timer = setInterval(() => {
      const newSecondsLeft = calculateSecondsLeft(effectiveExpiresAt.current)
      setSecondsLeft(newSecondsLeft)

      // Check if we've hit a threshold announcement
      if (shouldAnnounce(newSecondsLeft, previousSecondsLeftRef.current)) {
        setAnnouncement(
          t('session.timeout.announceCountdown', {
            seconds: newSecondsLeft,
          })
        )
      }
      previousSecondsLeftRef.current = newSecondsLeft
    }, 1000)

    return () => clearInterval(timer)
  }, [open, secondsLeft, t])

  const handleStayLoggedIn = async () => {
    if (submissionInFlightRef.current) return

    submissionInFlightRef.current = true
    setIsSubmitting(true)
    setExtensionError(null)
    try {
      await onStayLoggedIn()
    } catch {
      // Keep implementation details (tokens, URLs, provider messages) out of
      // the dialog while giving the user a clear retry or logout path.
      setExtensionError(t('session.timeout.extensionError'))
    } finally {
      if (isMountedRef.current) {
        submissionInFlightRef.current = false
        setIsSubmitting(false)
      }
    }
  }

  const handleCancel = () => {
    onLogout()
  }

  const handleBackdropClick = (event: React.MouseEvent<HTMLDivElement>) => {
    // Ignore backdrop interaction while submission is in flight
    if (submissionInFlightRef.current || isSubmitting) return
    if (event.button !== 0) return
    if (event.defaultPrevented) return
    if (event.target !== event.currentTarget) return
    handleCancel()
  }

  if (!open) return null

  return createPortal(
    <div
      className="confirm-dialog__backdrop"
      onClick={handleBackdropClick}
      onMouseDown={(e) => e.stopPropagation()}
      aria-hidden={true}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="confirm-dialog confirm-dialog--info"
      >
        <div
          id={announcementId}
          className="session-timeout-dialog__sr-announcement"
          aria-live="assertive"
          aria-atomic="true"
        >
          {announcement}
        </div>

        {extensionError && (
          <div role="alert" className="confirm-dialog__error">
            <p>{extensionError}</p>
            <Button
              type="button"
              variant="secondary"
              onClick={handleStayLoggedIn}
              disabled={isSubmitting}
            >
              {t('common.tryAgain')}
            </Button>
          </div>
        )}

        <header className="confirm-dialog__header">
          <h2 id={titleId} className="confirm-dialog__title">
            {t('session.timeout.title')}
          </h2>
          <p id={descId} className="confirm-dialog__subtitle">
            {t('session.timeout.countdownMessage', { seconds: secondsLeft })}
          </p>
        </header>

        <div className="confirm-dialog__body">
          <div className="session-timeout-dialog__warning-box">
            {t('session.timeout.securityWarning')}
          </div>
        </div>

        <footer className="confirm-dialog__footer">
          <Button
            ref={cancelRef}
            type="button"
            variant="secondary"
            onClick={handleCancel}
            disabled={isSubmitting}
          >
            {t('common.cancel')}
          </Button>
          <Button
            ref={confirmRef}
            type="button"
            variant="primary"
            disabled={isSubmitting}
            isLoading={isSubmitting}
            onClick={handleStayLoggedIn}
          >
            {t('session.timeout.stayLoggedIn')}
          </Button>
        </footer>
      </div>
    </div>,
    document.body
  )
}
