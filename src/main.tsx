import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import ErrorBoundary from './components/ErrorBoundary'
import { initErrorReporting, isErrorReportingEnabled } from './lib/errorReporting'
import { installPreloadErrorHandler } from './lib/lazyWithRetry'
import './i18n/config'
import './index.css'

// Opt-in: resolves immediately when VITE_SENTRY_DSN is empty, and never blocks
// the first render.
void initErrorReporting()

// Recover once from a stale chunk after a deployment.
installPreloadErrorHandler()

// Lazily load Core Web Vitals observer outside the entry chunk.
if (isErrorReportingEnabled() || import.meta.env.DEV) {
  void import('./lib/webVitals').then((mod) => mod.initWebVitals()).catch(() => {})
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
)
