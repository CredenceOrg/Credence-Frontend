import { useTranslation } from 'react-i18next'
import { useBlocker } from 'react-router-dom'
import ConfirmDialog from './ConfirmDialog'

export function useUnsavedChangesGuard(isDirty: boolean) {
  return useBlocker(isDirty)
}

interface UnsavedChangesDialogProps {
  open: boolean
  onDiscard: () => void
  onKeepEditing: () => void
}

export function UnsavedChangesDialog({
  open,
  onDiscard,
  onKeepEditing,
}: UnsavedChangesDialogProps) {
  const { t } = useTranslation()

  return (
    <ConfirmDialog
      open={open}
      title={t('common.unsavedChanges.title')}
      description={<p>{t('common.unsavedChanges.description')}</p>}
      confirmLabel={t('common.unsavedChanges.discard')}
      cancelLabel={t('common.unsavedChanges.keepEditing')}
      requireTypedConfirmation={false}
      variant="info"
      onConfirm={onDiscard}
      onCancel={onKeepEditing}
    />
  )
}

export default function UnsavedChangesGuard({ isDirty }: { isDirty: boolean }) {
  const blocker = useUnsavedChangesGuard(isDirty)
  const isBlocked = blocker.state === 'blocked'

  return (
    <UnsavedChangesDialog
      open={isBlocked}
      onDiscard={() => {
        if (blocker.state === 'blocked') blocker.proceed()
      }}
      onKeepEditing={() => {
        if (blocker.state === 'blocked') blocker.reset()
      }}
    />
  )
}
