import { createContext, Suspense, useContext, useState, type ReactNode } from 'react'
import { createBrowserRouter, RouterProvider, type RouteObject } from 'react-router-dom'
import AppRoot from './components/AppRoot'
import Layout from './components/Layout'
import RequireWallet from './components/RequireWallet'
import RouteErrorPage from './pages/RouteErrorPage'
import { lazyWithRetry } from './lib/lazyWithRetry'
import { useTranslation } from 'react-i18next'
import {
  Home,
  Dashboard,
  Bond,
  CreateBondPage,
  BondDetail,
  TrustScore,
  TrustSummary,
  TrustCompare,
  Attestations,
  Transactions,
  TransactionDetail,
  Settings,
  SignIn,
  NotFound,
} from './config/routes'

const ToastTest = import.meta.env.DEV ? lazyWithRetry(() => import('./pages/ToastTest')) : null
const AmountInputTest = import.meta.env.DEV
  ? lazyWithRetry(() => import('./pages/AmountInputTestPage'))
  : null
const AppChildrenContext = createContext<ReactNode>(null)

function getLoadingFallback(loadingFallback?: ReactNode) {
  return (
    loadingFallback ?? (
      <div role="status" aria-live="polite">
        Loading...
      </div>
    )
  )
}

function AppChildrenRoute({ loadingFallback }: { loadingFallback?: ReactNode }) {
  const children = useContext(AppChildrenContext)

  return (
    <Suspense fallback={getLoadingFallback(loadingFallback)}>
      {children}
    </Suspense>
  )
}

export interface AppProps {
  /** Optional custom subtree to render instead of the default routes for tests and boundaries. */
  children?: ReactNode
  /** Optional custom error fallback for the app ErrorBoundary. */
  errorFallback?: (error: Error, reset: () => void) => ReactNode
  /** Optional custom loading fallback for the route Suspense boundary. */
  loadingFallback?: ReactNode
}

/**
 * Router providers and routes are kept in this order:
 *  - `RouterProvider` supplies data-router context to `AppRoot`; `FeatureFlagProvider`
 *    reads `useLocation()` and must be inside that context.
 *  - Widget and page data live in the module-level `useApiQuery` cache
 *    (`src/hooks/useApiQuery.ts`), so it needs no provider and survives
 *    route-level crashes, settings reloads, and wallet-connect cycles.
 *  - `SettingsProvider` remains above `ToastProvider`, which reads settings.
 *  - `ToastProvider` remains above `WalletProvider` for idle-disconnect notices.
 *  - `ErrorBoundary` wraps the `Suspense` route outlet so render and chunk-load
 *    failures keep the branded recovery UI.
 */
export function createAppRoutes({
  children,
  errorFallback,
  loadingFallback,
}: AppProps = {}): RouteObject[] {
  const appChildrenRoute = (
    <Suspense fallback={getLoadingFallback(loadingFallback)}>{children}</Suspense>
  )
  const contentRoutes: RouteObject[] =
    children == null
      ? [
          {
            element: <Layout />,
            errorElement: <RouteErrorPage />,
            children: [
              { index: true, element: <Home /> },
              { path: 'trust', element: <TrustScore /> },
              { path: 'trust/compare', element: <TrustCompare /> },
              { path: 'trust/summary', element: <TrustSummary /> },
              { path: 'trust/:address', element: <TrustScore /> },
              { path: 'signin', element: <SignIn /> },
              {
                element: <RequireWallet />,
                children: [
                  { path: 'dashboard', element: <Dashboard /> },
                  { path: 'bond', element: <Bond /> },
                  { path: 'bond/new', element: <CreateBondPage /> },
                  { path: 'bond/:id', element: <BondDetail /> },
                  { path: 'attestations', element: <Attestations /> },
                  { path: 'transactions', element: <Transactions /> },
                  { path: 'transactions/:hash', element: <TransactionDetail /> },
                  { path: 'settings', element: <Settings /> },
                ],
              },
              ...(import.meta.env.DEV && AmountInputTest
                ? [{ path: 'test-amount-input', element: <AmountInputTest /> }]
                : []),
              ...(import.meta.env.DEV && ToastTest
                ? [{ path: 'dev/toasts', element: <ToastTest /> }]
                : []),
              { path: '*', element: <NotFound /> },
            ],
          },
        ]
      : [
          { index: true, element: appChildrenRoute },
          { path: '*', element: appChildrenRoute },
        ]

  return [
    {
      path: '/',
      element: <AppRoot errorFallback={errorFallback} loadingFallback={loadingFallback} />,
      children: contentRoutes,
    },
  ]
}

export default function App(props: AppProps = {}) {
  const [router] = useState(() =>
    createBrowserRouter(
      createAppRoutes({
        ...props,
        children:
          props.children == null ? undefined : (
            <AppChildrenRoute loadingFallback={props.loadingFallback} />
          ),
      })
    )
  )

  return (
    <AppChildrenContext.Provider value={props.children}>
      <RouterProvider router={router} />
    </AppChildrenContext.Provider>
  )
}
