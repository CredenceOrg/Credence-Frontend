import { Suspense, type ReactNode } from 'react'
import { Outlet } from 'react-router-dom'
import { FeatureFlagProvider } from '../context/FeatureFlagContext'
import { SettingsProvider } from '../context/SettingsContext'
import { WalletProvider } from '../context/WalletContext'
import ToastProvider from './ToastProvider'
import ErrorBoundary from './ErrorBoundary'
import BreakpointOverlay from './dev/BreakpointOverlay'
import DebugOverlay from './dev/DebugOverlay'
import { WidgetCacheProvider } from '../widgetCache'

export interface AppRootProps {
  errorFallback?: (error: Error, reset: () => void) => ReactNode
  loadingFallback?: ReactNode
}

export default function AppRoot({ errorFallback, loadingFallback }: AppRootProps) {
  return (
    <FeatureFlagProvider>
      <WidgetCacheProvider>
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
                <BreakpointOverlay />
                <DebugOverlay />
              </ErrorBoundary>
            </WalletProvider>
          </ToastProvider>
        </SettingsProvider>
      </WidgetCacheProvider>
    </FeatureFlagProvider>
  )
}
