import { Component, ReactNode, useState } from 'react'
import ErrorState, { type ErrorStateKind, type ErrorStateSeverity } from './states/ErrorState'
import { reloadPageGuarded, resetAllLazyChunks } from '../lib/lazyWithRetry'
import { captureException, type ErrorReportingContext } from '../lib/errorReporting'
import useCopyToClipboard from '../hooks/useCopyToClipboard'
import { generateCorrelationId } from '../lib/walletAudit'
import { scrubDiagnosticText } from '../lib/piiScrub'
import i18n from '../i18n/config'
import './ErrorBoundary.css'

export interface ErrorBoundaryProps {
  children: ReactNode
  /** Override the default fallback. Receives the caught error and a reset callback. */
  fallback?: (error: Error, reset: () => void) => ReactNode
  /**
   * Optional telemetry callback. It receives a safe payload and may return
   * additional context for the boundary's error report. When omitted, the
   * boundary falls back to a console error so failures remain diagnosable in dev.
   */
  onError?: (payload: ErrorBoundaryTelemetry) => void | ErrorReportingContext
  /**
   * Maximum number of automatic re-mount attempts before the boundary
   * stops retrying and surfaces a terminal failure state. Defaults to 3.
   */
  maxRetries?: number
  /**
   * Single key that resets the boundary when changed (e.g. location.pathname).
   */
  resetKey?: unknown
  /**
   * Array of keys that reset the boundary when any element changes.
   */
  resetKeys?: unknown[]
  /**
   * Callback invoked whenever the boundary resets due to key changes or manual reset.
   */
  onReset?: () => void
}

type Props = ErrorBoundaryProps

export interface ErrorBoundaryTelemetry {
  /** Error class name (e.g. 'Error', 'ChunkLoadError'). Never the message. */
  name: string
  /** Classified error kind for dashboard grouping. */
  kind: ErrorStateKind
  /** Classified severity for alerting. */
  severity: ErrorStateSeverity
  /** Number of retry attempts already made for this failure chain. */
  retryCount: number
  /** Whether the boundary has exhausted its retry budget. */
  exhausted: boolean
}

interface BoundaryState {
  hasError: boolean
  error: Error | null
  /**
   * Number of reset attempts made since the last successful render.
   * Used to enforce the retry budget and guarantee termination.
   */
  retryCount: number
  errorId: string | null
  /** True when the reload guard blocked the user's reload request. */
  reloadSuppressed: boolean
}

interface ClassifiedError {
  kind: ErrorStateKind
  severity: ErrorStateSeverity
}

function ErrorDiagnostics({ errorId, message }: { errorId: string; message: string }) {
  const { copy, copied } = useCopyToClipboard()
  const [copyError, setCopyError] = useState(false)

  const handleCopy = async () => {
    setCopyError(false)
    const success = await copy(errorId)
    if (!success) {
      setCopyError(true)
      setTimeout(() => setCopyError(false), 3000)
    }
  }

  const scrubbedMessage = message.trim() ? scrubDiagnosticText(message) : ''
  const srMessage = copied ? i18n.t('errors.boundary.copied') : copyError ? 'Copy failed' : ''

  return (
    <div className="error-fallback-diagnostics">
      <div className="error-fallback-id-row">
        <span className="error-fallback-id-label">{i18n.t('errors.boundary.errorIdLabel')}</span>
        <span className="error-fallback-id-control">
          <code className="error-fallback-id-value" data-testid="error-boundary-id">
            {errorId}
          </code>
          <button
            type="button"
            className={`error-fallback-copy-btn ${copied ? 'error-fallback-copy-btn--copied' : ''}`}
            onClick={handleCopy}
            aria-label={i18n.t('errors.boundary.copyErrorId')}
            title={
              copied ? i18n.t('errors.boundary.copied') : i18n.t('errors.boundary.copyErrorId')
            }
          >
            {copied ? (
              <svg
                width="14"
                height="14"
                viewBox="0 0 14 14"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
              >
                <path
                  d="M2 7L5 10L12 3"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ) : (
              <svg
                width="14"
                height="14"
                viewBox="0 0 14 14"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
              >
                <rect
                  x="2.5"
                  y="3.5"
                  width="9"
                  height="10"
                  rx="1.5"
                  stroke="currentColor"
                  strokeWidth="1.2"
                />
                <path
                  d="M10 2.5V1.5C10 0.947715 9.55228 0.5 9 0.5H3C2.44772 0.5 2 0.947715 2 1.5V9.5C2 10.0523 2.44772 10.5 3 10.5H4"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
            <span className="error-fallback-copy-text">
              {copied ? i18n.t('errors.boundary.copied') : i18n.t('common.copy')}
            </span>
          </button>
        </span>
        <span className="sr-only" role="status" aria-live="polite">
          {srMessage}
        </span>
      </div>

      {scrubbedMessage && (
        <details className="error-fallback-details">
          <summary className="error-fallback-details__summary">
            {i18n.t('errors.boundary.technicalDetails')}
          </summary>
          <p className="error-fallback-details__message" data-testid="error-boundary-message">
            {scrubbedMessage}
          </p>
        </details>
      )}
    </div>
  )
}

/**
 * Classifies an error as a network or dynamic-chunk loading failure.
 */
export function isChunkLoadError(error: Error): boolean {
  const message = (error.message ?? '').toLowerCase()
  const errorName = (error.name ?? '').toLowerCase()

  return (
    message.includes('failed to load') ||
    message.includes('loading chunk') ||
    message.includes('loading module') ||
    errorName === 'chunkloaderror' ||
    errorName === 'chunksloaderror' ||
    message.includes('dynamically imported') ||
    message.includes('failed to fetch') ||
    message.includes('import(') ||
    message.includes('network error') ||
    message.includes('chunk-load')
  )
}

/**
 * Deterministic failure-boundary coverage for the app subtree.
 *
 * Invariants:
 *  1. A caught error always produces a rendered fallback - never a blank
 *     screen and never a silent swallowed failure.
 *  2. Retry is bounded by `maxRetries` so a persistently throwing subtree
 *     cannot loop forever. Once the budget is exhausted the fallback switches
 *     to a terminal copy and the retry action is removed.
 *  3. Telemetry never includes the error message or component stack - only
 *     the class name and classification - so sensitive data is not leaked.
 *  4. Reset is idempotent: calling it when no error is present is a no-op.
 */
export default class ErrorBoundary extends Component<Props, BoundaryState> {
  state: BoundaryState = {
    hasError: false,
    error: null,
    retryCount: 0,
    errorId: null,
    reloadSuppressed: false,
  }

  private get maxRetries(): number {
    const raw = this.props.maxRetries
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) return 3
    return Math.floor(raw)
  }

  componentDidUpdate(prevProps: Props): void {
    const { hasError } = this.state
    if (!hasError) return

    const keyChanged =
      this.props.resetKey !== undefined && this.props.resetKey !== prevProps.resetKey

    const keysChanged =
      this.props.resetKeys !== undefined &&
      (prevProps.resetKeys === undefined ||
        this.props.resetKeys.length !== prevProps.resetKeys.length ||
        this.props.resetKeys.some((k, i) => k !== prevProps.resetKeys![i]))

    if (keyChanged || keysChanged) {
      this.handleResetAll()
      this.props.onReset?.()
    }
  }

  private isChunkLoadError(error: Error): boolean {
    return isChunkLoadError(error)
  }

  /**
   * Classify the error into the standardised (kind, severity) axes so the
   * panel can render a calm, contextualised grip on the failure.
   *
   *  • chunk-load failures are a network-class failure — danger severity.
   *  • everything else falls back to generic / danger.
   */
  private classifyError(error: Error): ClassifiedError {
    if (this.isChunkLoadError(error)) {
      return { kind: 'network', severity: 'danger' }
    }
    return { kind: 'generic', severity: 'danger' }
  }

  static getDerivedStateFromError(error: Error): Partial<BoundaryState> {
    return {
      hasError: true,
      error: ErrorBoundary.normalizeError(error),
      errorId: generateCorrelationId('err'),
      reloadSuppressed: false,
    }
  }

  /**
   * Normalise arbitrary thrown values into an Error instance so downstream
   * code can rely on `.name` and `.message` without defensive checks.
   */
  private static normalizeError(value: unknown): Error {
    if (value instanceof Error) return value
    if (typeof value === 'string') return new Error(value)
    try {
      return new Error(
        typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value)
      )
    } catch {
      return new Error('Unknown error')
    }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    const normalized = ErrorBoundary.normalizeError(error)
    const { kind, severity } = this.classifyError(normalized)
    const retryCount = this.state.retryCount
    const exhausted = retryCount >= this.maxRetries

    const payload: ErrorBoundaryTelemetry = {
      name: normalized.name || 'Error',
      kind,
      severity,
      retryCount,
      exhausted,
    }

    let extraContext: ErrorReportingContext = {}
    try {
      if (this.props.onError) {
        extraContext = this.props.onError(payload) ?? {}
      } else {
        // Dev-only diagnostic - do not log the full message in production.
        console.error(
          '[ErrorBoundary]',
          this.state.errorId,
          payload.name,
          kind,
          severity,
          retryCount
        )
      }
    } catch {
      // Telemetry must never break the fallback render.
    }

    // Error reporting is opt-in and lazy: this resolves to a no-op when no
    // Sentry DSN is configured, and the SDK scrubs wallet addresses and
    // amounts from the event before it leaves the browser.
    void captureException(normalized, {
      source: 'ErrorBoundary',
      kind,
      severity,
      retryCount,
      exhausted,
      ...extraContext,
    })

    // info.componentStack is deliberately not forwarded to telemetry to
    // avoid leaking internal component names and props to external sinks.
    void info
  }

  /**
   * Reset the boundary so the subtree re-mounts. Idempotent when no error
   * is present. Bounded by `maxRetries` to guarantee termination.
   */
  private handleReset = (): void => {
    const { hasError } = this.state
    if (!hasError && this.state.error === null) return

    const nextRetryCount = this.state.retryCount + 1
    if (nextRetryCount > this.maxRetries) {
      // Budget exhausted - keep the error visible but stop auto-retrying.
      this.setState({ retryCount: this.maxRetries })
      return
    }

    resetAllLazyChunks()
    this.setState({ hasError: false, error: null, retryCount: nextRetryCount, errorId: null })
  }

  /**
   * Fully clear the boundary and reset the retry budget. Used by the
   * terminal fallback's "go home" action and key-based resets so a new
   * failure chain gets a fresh budget.
   */
  private handleResetAll = (): void => {
    resetAllLazyChunks()
    this.setState({ hasError: false, error: null, retryCount: 0, errorId: null })
  }

  private handleReload = (): void => {
    if (!reloadPageGuarded()) {
      this.setState({ reloadSuppressed: true })
    }
  }

  private renderReloadNotice(): ReactNode {
    if (!this.state.reloadSuppressed) return null
    return <p role="status">Please wait a moment before trying to reload again.</p>
  }

  private get isExhausted(): boolean {
    return this.state.retryCount >= this.maxRetries
  }

  private renderTerminalFallback(): ReactNode {
    const { error, errorId } = this.state
    const normalized = error ?? new Error('Unknown error')
    const { kind, severity } = this.classifyError(normalized)

    return (
      <div
        className="error-fallback-container"
        data-error-boundary="true"
        data-error-terminal="true"
      >
        <ErrorState
          type={kind}
          severity={severity}
          title={i18n.t('errors.boundary.somethingWentWrong')}
          message={i18n.t('errors.boundary.terminalMessage')}
          ariaLabel="Application error"
        />
        {errorId && <ErrorDiagnostics errorId={errorId} message={normalized.message} />}
        <a className="error-fallback-secondary-link" href="/" onClick={this.handleResetAll}>
          {i18n.t('errors.boundary.goToHomePage')}
        </a>
      </div>
    )
  }

  render(): ReactNode {
    const { hasError, error, errorId } = this.state
    const { children, fallback } = this.props

    if (hasError && error) {
      if (fallback) {
        // Custom fallbacks receive the reset callback and are responsible
        // for their own retry semantics. We still bound the auto-retry
        // budget via handleReset.
        return fallback(error, this.handleReset)
      }

      const isChunk = this.isChunkLoadError(error)
      const isChunkExhausted = isChunk && this.state.retryCount >= 2

      if (this.isExhausted || isChunkExhausted) {
        if (isChunk) {
          return (
            <div className="error-fallback-container" data-error-boundary="true">
              <ErrorState
                type="network"
                severity="danger"
                title={i18n.t('errors.boundary.somethingWentWrong')}
                message={i18n.t('errors.boundary.chunkExhaustedMessage')}
                ariaLabel="Application error"
                action={{
                  label: 'Reload page',
                  onClick: this.handleReload,
                }}
              />
              {this.renderReloadNotice()}
              <a className="error-fallback-secondary-link" href="/" onClick={this.handleResetAll}>
                {i18n.t('errors.boundary.goToHomePage')}
              </a>
            </div>
          )
        }
        return this.renderTerminalFallback()
      }

      const { kind, severity } = this.classifyError(error)

      // The whole-app-crash fallback needs stronger wording than the
      // single-section generic copy (cf. docs/UI_STATES_GUIDE.md "Error
      // Boundary Strategy"). We pin the title + message so the user
      // understands the panel is an app-level fallback, not a localized
      // data-fetch failure — the underlying `kind` still drives the icon.
      return (
        <div className="error-fallback-container" data-error-boundary="true">
          <ErrorState
            type={kind}
            severity={severity}
            title={i18n.t('errors.boundary.somethingWentWrong')}
            message={i18n.t('errors.boundary.retryMessage')}
            ariaLabel="Application error"
            action={{ label: i18n.t('errors.boundary.tryAgain'), onClick: this.handleReset }}
          />
          <button
            type="button"
            className="error-fallback-secondary-link"
            onClick={this.handleReload}
          >
            Reload
          </button>
          {this.renderReloadNotice()}
          {errorId && <ErrorDiagnostics errorId={errorId} message={error.message} />}
          <a className="error-fallback-secondary-link" href="/" onClick={this.handleResetAll}>
            {i18n.t('errors.boundary.goToHomePage')}
          </a>
        </div>
      )
    }

    return children
  }
}
