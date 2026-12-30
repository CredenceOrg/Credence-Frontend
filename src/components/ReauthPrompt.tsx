import { useCallback, useEffect, useId, useRef, useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import Button from './Button'
import Modal from './Modal'
import './ConfirmDialog.css'

export type ReauthReason = 'create-bond' | 'withdraw-bond' | 'sensitive-action'

export interface ReauthPromptProps {
  open: boolean
  onConfirm: () => Promise<void>
  onCancel: () => void
  reason?: ReauthReason
  returnFocusRef?: RefObject<HTMLElement | null>
}

export default function ReauthPrompt({
  open,
  onConfirm,
  onCancel,
  reason,
  returnFocusRef,
}: ReauthPromptProps) {
  const { t } = useTranslation()
  const titleId = useId()
  const descId = useId()
  const announcementId = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const ns = reason ?? 'generic'

  const handleCancel = useCallback(() => {
    onCancel()
  }, [onCancel])

  useEffect(() => {
    if (!open) {
      setIsSubmitting(false)
    }
  }, [open])

  const handleConfirm = useCallback(async () => {
    setIsSubmitting(true)
    try {
      await onConfirm()
    } finally {
      setIsSubmitting(false)
    }
  }, [onConfirm])

  return (
    <Modal
      open={open}
      onClose={handleCancel}
      labelledBy={titleId}
      describedBy={descId}
      className="confirm-dialog confirm-dialog--info"
      backdropClassName="confirm-dialog__backdrop"
      initialFocusRef={cancelRef}
      returnFocusRef={returnFocusRef}
      busy={isSubmitting}
    >
        <div id={announcementId} className="sr-only" aria-live="assertive" aria-atomic="true">
          {t(`session.reauth.${ns}.announcement`)}
        </div>

        <header className="confirm-dialog__header">
          <h2 id={titleId} className="confirm-dialog__title">
            {t(`session.reauth.${ns}.title`)}
          </h2>
          <p className="confirm-dialog__subtitle">
            {t(`session.reauth.${ns}.subtitle`)}
          </p>
        </header>

        <div id={descId} className="confirm-dialog__body">
          <div className="confirm-dialog__description">
            {t(`session.reauth.${ns}.description`)}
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
            {t('session.reauth.cancel')}
          </Button>
          <Button
            ref={confirmRef}
            type="button"
            variant="primary"
            disabled={isSubmitting}
            isLoading={isSubmitting}
            onClick={handleConfirm}
            aria-disabled={isSubmitting}
          >
            {t('session.reauth.confirm')}
          </Button>
        </footer>
    </Modal>
  )
}
