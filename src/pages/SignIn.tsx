import { Navigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import EmptyState from '../components/states/EmptyState'
import { FormError } from '../components/forms/FormError'
import { useWallet } from '../context/WalletContext'
import type { WalletErrorCode } from '../hooks/useWallet'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { safeNext } from '../lib/safeNext'

const FREIGHTER_INSTALL_URL = 'https://www.freighter.app/'

const ERROR_MESSAGE_KEYS: Record<WalletErrorCode, string> = {
  not_installed: 'signIn.errors.notInstalled',
  rejected: 'signIn.errors.rejected',
  timeout: 'signIn.errors.timeout',
  network_mismatch: 'signIn.errors.networkMismatch',
  unknown: 'signIn.errors.unknown',
}

export default function SignIn() {
  const { t } = useTranslation()
  useDocumentTitle(t('signIn.title'))
  const { connect, isConnecting, isConnected, error } = useWallet()
  const [searchParams] = useSearchParams()

  const redirectTarget = safeNext(searchParams.get('next'))

  if (isConnected) {
    return <Navigate to={redirectTarget} replace />
  }

  return (
    <>
      <EmptyState
        illustration="trust"
        title={t('signIn.heading')}
        description={t('signIn.description')}
        action={{
          label: t('signIn.connectWallet'),
          onClick: connect,
          isLoading: isConnecting,
        }}
      />
      {error && (
        <FormError>
          {t(ERROR_MESSAGE_KEYS[error.code])}
          {error.code === 'not_installed' && (
            <>
              {' '}
              <a
                href={FREIGHTER_INSTALL_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t('signIn.errors.installFreighter')}
              </a>
            </>
          )}
        </FormError>
      )}
    </>
  )
}
