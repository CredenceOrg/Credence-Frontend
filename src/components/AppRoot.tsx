import { Suspense, lazy, type ReactNode } from 'react'
import { Outlet } from 'react-router-dom'
import { FeatureFlagProvider } from '../context/FeatureFlagContext'
import { SettingsProvider } from '../context/SettingsContext'
import { WalletProvider } from '../context/WalletContext'
import ToastProvider from './ToastProvider'
import ErrorBoundary from './ErrorBoundary'

const DevOverlays = import.meta.env.DEV ? lazy(() => import('./dev/DevOverlays')) : null

export interface AppRootProps {
  errorFallback?: (error: Error, reset: () => void) => ReactNode
  loadingFallback?: ReactNode
}

export default function AppRoot({ errorFallback, loadingFallback }: AppRootProps) {
  return (
    <FeatureFlagProvider>
      <SettingsProvider>
        <ToastProvider>
          <WalletProvider>
            <ErrorBoundary fallback={errorFallback}>
              <Suspense
                fallback={
                  loadingFallback ?? (
                    <div role="status" aria-live="polite">
                      Loading...
                    </div>
                  )
                }
              >
                <Outlet />
              </Suspense>
              {DevOverlays && (
                <Suspense fallback={null}>
                  <DevOverlays />
                </Suspense>
              )}
            </ErrorBoundary>
          </WalletProvider>
        </ToastProvider>
      </SettingsProvider>
    </FeatureFlagProvider>
  )
}
