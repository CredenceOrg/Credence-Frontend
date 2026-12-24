import { isRouteErrorResponse, useRouteError } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import ErrorState from '../components/states/ErrorState'
import './Errors.css'

/**
 * Renders as the errorElement for router-level failures (loader errors,
 * navigation errors). Effective with data-router setups (createBrowserRouter);
 * present here as forward-compatible scaffolding for the current BrowserRouter.
 *
 * Uses the standardised `ErrorState` component so the visual treatment matches
 * ErrorBoundary's fallback and page-level error surfaces elsewhere in the app.
 */
export default function RouteErrorPage() {
  const { t } = useTranslation()
  const error = useRouteError()
  const isNotFound = isRouteErrorResponse(error) && error.status === 404

  return (
    <div className="error-fallback-container error-fallback-container--route" role="presentation">
      <ErrorState
        type={isNotFound ? 'pageNotFound' : 'generic'}
        severity={isNotFound ? 'info' : 'danger'}
        title={isNotFound ? t('routeError.notFoundTitle') : t('routeError.genericTitle')}
        message={
          isNotFound
            ? t('routeError.notFoundMessage')
            : t('routeError.genericMessage')
        }
        ariaLabel={isNotFound ? t('routeError.notFoundAriaLabel') : t('routeError.routerErrorAriaLabel')}
        action={{
          label: t('routeError.goHome'),
          onClick: () => {
            window.location.href = '/'
          },
        }}
      />
      <a className="error-fallback-secondary-link" href="/">
        {t('routeError.returnToHomePage')}
      </a>
    </div>
  )
}
