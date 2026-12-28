/**
 * @file CreateBondFlow.tsx
 * @description Multi-step wizard for creating a USDC bond on the Credence protocol.
 *
 * Step 1 – Enter bond amount (USDC)
 * Step 2 – Choose lock duration (30 / 90 / 180 days)
 * Step 3 – Review terms, including a quantified early-withdrawal penalty
 *           and the resulting balance (consistent with Bond.tsx ConfirmDialog)
 * Step 4 – Acknowledge disclaimer & confirm
 *
 * @see {@link ../lib/bondPenalty.ts} for penalty-rate policy and computation.
 * @see {@link ../lib/createBondFlowSteps.ts} for the step-navigation invariants.
 * @see {@link ../lib/format.ts} for shared USDC formatting.
 * @see {@link docs/risk-disclaimer.md} for the full risk/slashing policy.
 */

import { useMemo, useState, useRef, useEffect, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { clearDraft, readDraft, writeDraft, type BondDraft } from './createBondDraft'
import AmountInput from './AmountInput'
import { FormField } from './forms/FormField'
import { FormError } from './forms/FormError'
import Button from './Button'
import Banner from './Banner'
import Disclaimer from './Disclaimer'
import { useToast } from './ToastProvider'
import { useWallet } from '../context/WalletContext'
import { useUsdcBalance } from '../hooks/useUsdcBalance'
import { computeBondSlashBreakdown, calcUnlockDate } from '../lib/bondPenalty'
import {
  BOND_FLOW_MIN_STEP,
  BOND_FLOW_MAX_STEP,
  BOND_FLOW_STEP_COUNT,
  BOND_FLOW_STEPS,
  BOND_FLOW_STEP_LABELS,
  BOND_FLOW_STEP_AMOUNT,
  BOND_FLOW_STEP_DURATION,
  BOND_FLOW_STEP_REVIEW,
  BOND_FLOW_STEP_CONFIRM,
  clampBondFlowStep,
  planBackTransition,
  planNextTransition,
} from '../lib/createBondFlowSteps'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { formatUsdc } from '../lib/format'
import { LoadingSkeleton } from './states'
import './CreateBondFlow.css'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface CreateBondSubmission {
  amountUsdc: number
  durationDays: number
}

export interface CreateBondFlowProps {
  /**
   * Performs the authoritative bond mutation. Its promise resolves only after
   * the on-chain/backend operation commits, or rejects on wallet/network failure.
   * Legacy synchronous completion callbacks are also supported.
   */
  onComplete?: (submission: CreateBondSubmission) => void | Promise<BondCommitResult | void>
  /** Pre-filled amount passed from the Bond page quick-create form. */
  initialAmount?: string
  /** Called when the user cancels the flow */
  onCancel?: () => void
  /**
   * Optional sink for versioned bond audit records. Records are also retained in
   * localStorage and in memory so a failed wallet/network request can be recovered.
   */
  onAudit?: (record: BondAuditRecord) => void
}

export interface BondCommitResult {
  transactionHash?: string
  bondId?: string
}

export type BondAuditEvent =
  'BOND_CREATE_REQUESTED' | 'BOND_CREATE_COMMITTED' | 'BOND_CREATE_REJECTED' | 'BOND_CREATE_FAILED'

export interface BondAuditRecord {
  version: 1
  sequence: number
  correlationId: string
  event: BondAuditEvent
  timestamp: string
  payload: {
    amount: string
    duration: number | null
    acknowledged: boolean
    error?: string
  }
  result?: BondCommitResult
}

const AUDIT_STORAGE_KEY = 'credence.bond.audit.v1'

const createCorrelationId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `bond-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

const loadAuditLog = (): BondAuditRecord[] => {
  try {
    if (typeof window === 'undefined') return []
    const raw = window.localStorage.getItem(AUDIT_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (record): record is BondAuditRecord =>
        record !== null &&
        typeof record === 'object' &&
        record.version === 1 &&
        Number.isSafeInteger(record.sequence) &&
        record.sequence >= 0 &&
        typeof record.correlationId === 'string' &&
        typeof record.timestamp === 'string' &&
        [
          'BOND_CREATE_REQUESTED',
          'BOND_CREATE_COMMITTED',
          'BOND_CREATE_REJECTED',
          'BOND_CREATE_FAILED',
        ].includes(record.event) &&
        record.payload !== null &&
        typeof record.payload === 'object' &&
        typeof record.payload.amount === 'string' &&
        typeof record.payload.acknowledged === 'boolean'
    )
  } catch {
    return []
  }
}

const saveAuditLog = (records: BondAuditRecord[]): void => {
  try {
    if (typeof window === 'undefined') return
    window.localStorage.setItem(AUDIT_STORAGE_KEY, JSON.stringify(records))
  } catch {
    // localStorage can be unavailable (private mode, storage full). The in-memory
    // trail remains authoritative for the current session.
  }
}

// ---------------------------------------------------------------------------
// Divider used between review card sections
// ---------------------------------------------------------------------------

const ReviewDivider = () => <div className="createBondFlow__reviewDivider" />

/**
 * Emits a diagnostic when a wizard transition is refused because the wizard is
 * already on the boundary step.
 *
 * A refusal is unreachable through the rendered controls (Back is hidden on the
 * first step, Next is replaced by Confirm on the last), so seeing this in the
 * console means a duplicate, scripted or programmatic dispatch reached the
 * handler — exactly the kind of event that is invisible during normal operation
 * but breaks determinism if it is not handled.
 *
 * Privacy: the payload carries only the direction label and the step index. Bond
 * amounts, wallet addresses and any other user data are deliberately excluded.
 */
function logRefusedTransition(direction: 'Back' | 'Next', step: number): void {
  console.warn('[CreateBondFlow] Refused out-of-bounds transition', { direction, step })
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function CreateBondFlow({
  onComplete,
  initialAmount,
  onCancel,
  onAudit,
}: CreateBondFlowProps) {
  const { t } = useTranslation()
  const { addToast } = useToast()
  const { isConnected, address, network, isReauthRequired, requestReauth } = useWallet()
  const { balance, status: balanceStatus, refetch: refetchBalance } = useUsdcBalance()
  const [step, setStep] = useState<number>(BOND_FLOW_MIN_STEP)
  // Mirror isConnected in a ref so the handleConfirm async body can read the
  // latest value after awaiting onComplete without relying on a stale closure.
  const isConnectedRef = useRef(isConnected)
  useEffect(() => {
    isConnectedRef.current = isConnected
  }, [isConnected])
  const prefersReducedMotion = useReducedMotion()
  const consentIdentityRef = useRef<string | null>(null)
  const walletIdentity = JSON.stringify([address, network])
  const [amount, setAmount] = useState('')
  const [duration, setDuration] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [acknowledged, setAcknowledged] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [confirmError, setConfirmError] = useState('')
  const [resetError, setResetError] = useState('')

  const auditRecordsRef = useRef<BondAuditRecord[]>(loadAuditLog())
  const correlationIdRef = useRef('')
  const sequenceRef = useRef<number>(
    auditRecordsRef.current.reduce((max, record) => Math.max(max, record.sequence), -1) + 1
  )
  const submittingRef = useRef(false)
  const mountedRef = useRef(true)
  const pendingNextRef = useRef(false)
  const draftScope = isConnected && address && network ? walletIdentity : null
  const loadedDraftScope = useRef<string | null | undefined>(undefined)
  const [draftOwner, setDraftOwner] = useState<string | null>(null)
  const [savedDraft, setSavedDraft] = useState<BondDraft | null>(null)
  const draftTimer = useRef<ReturnType<typeof setTimeout>>()

  /**
   * Latest committed wizard step, mirrored outside React state.
   *
   * Transition handlers must plan against the step as of *click* time. Reading
   * the `step` state variable gives the value from the last committed render, so
   * several Back presses batched into a single React update would all compute
   * `step - 1` from the same value and collapse into one move (or, mixed with a
   * Next press, resolve to the wrong direction entirely). `applyStep` therefore
   * writes this ref *synchronously* before `setStep`, which makes duplicate and
   * interleaved invocations deterministic.
   *
   * The effect keeps the mirror honest if `step` is ever changed outside
   * `applyStep` (e.g. by a future prop-driven reset).
   */
  const stepRef = useRef(step)

  useEffect(() => {
    stepRef.current = step
  }, [step])

  /** Single writer for the wizard step. Enforces the [1, 4] range invariant. */
  const applyStep = useCallback((next: number) => {
    const clamped = clampBondFlowStep(next)
    stepRef.current = clamped
    setStep(clamped)
  }, [])

  useEffect(() => {
    if (loadedDraftScope.current === draftScope) return
    // WalletProvider owns explicit-disconnect cleanup. A temporary disconnected
    // state during re-authentication must not discard an existing draft.
    if (submittingRef.current) return
    loadedDraftScope.current = draftScope
    setDraftOwner(draftScope)
    setSavedDraft(draftScope && network ? readDraft(address, network) : null)
    setAmount(initialAmount ?? '')
    setDuration(null)
    setAcknowledged(false)
    consentIdentityRef.current = null
    pendingNextRef.current = false
    setError('')
    setConfirmError('')
    applyStep(BOND_FLOW_MIN_STEP)
  }, [address, network, isConnected, draftScope, applyStep, submitting, initialAmount])

  useEffect(() => {
    // Do not overwrite an offered draft, copy another wallet's fields, or save
    // while a signature is pending. Empty resets do not recreate cleared drafts.
    if (
      !draftScope ||
      draftOwner !== draftScope ||
      savedDraft ||
      submitting ||
      !network ||
      (!amount && duration === null && step === BOND_FLOW_MIN_STEP)
    )
      return
    draftTimer.current = setTimeout(() => {
      if (!submittingRef.current) writeDraft(address, network, { amount, duration, step })
    }, 300)
    return () => clearTimeout(draftTimer.current)
  }, [address, network, draftScope, draftOwner, savedDraft, submitting, amount, duration, step])

  const resumeDraft = () => {
    if (!savedDraft || !network || draftOwner !== draftScope || submittingRef.current) return
    // Re-read at click time: a banner may have remained open past the expiry.
    const draft = readDraft(address, network)
    setSavedDraft(null)
    if (!draft) return
    setAmount(draft.amount)
    setDuration(draft.duration)
    setAcknowledged(false)
    consentIdentityRef.current = null
    const numericAmount = Number(draft.amount)
    const validAmount =
      !isReauthRequired() &&
      balanceStatus === 'ready' &&
      Number.isFinite(numericAmount) &&
      numericAmount > 0 &&
      numericAmount <= Number.MAX_SAFE_INTEGER &&
      balance !== null &&
      Number.isFinite(balance) &&
      numericAmount <= balance
    applyStep(
      !validAmount
        ? BOND_FLOW_MIN_STEP
        : !draft.duration
          ? Math.min(draft.step, BOND_FLOW_STEP_DURATION)
          : draft.step
    )
  }

  const startOver = () => {
    if (!network || submittingRef.current) return
    clearTimeout(draftTimer.current)
    clearDraft(address, network)
    setSavedDraft(null)
    setAmount('')
    setDuration(null)
    setAcknowledged(false)
    consentIdentityRef.current = null
    applyStep(BOND_FLOW_MIN_STEP)
  }

  const step1Ref = useRef<HTMLHeadingElement>(null)
  const step2Ref = useRef<HTMLHeadingElement>(null)
  const step3Ref = useRef<HTMLHeadingElement>(null)
  const step4Ref = useRef<HTMLHeadingElement>(null)
  const errorSummaryRef = useRef<HTMLDivElement>(null)
  const [errorSummarySeq, setErrorSummarySeq] = useState(0)

  /**
   * Appends a versioned audit record. Ordering is guaranteed by the monotonic
   * `sequence` value; `correlationId` ties every record to one user attempt.
   */
  const recordAudit = (
    event: BondAuditEvent,
    error?: string,
    result?: BondCommitResult
  ): BondAuditRecord => {
    const record: BondAuditRecord = {
      version: 1,
      sequence: sequenceRef.current++,
      correlationId: correlationIdRef.current || createCorrelationId(),
      event,
      timestamp: new Date().toISOString(),
      payload: {
        amount,
        duration,
        acknowledged,
        ...(error ? { error } : {}),
      },
      ...(result ? { result } : {}),
    }
    auditRecordsRef.current = [...auditRecordsRef.current, record]
    saveAuditLog(auditRecordsRef.current)
    try {
      onAudit?.(record)
    } catch {
      // An optional observer must never change the authoritative mutation outcome.
      console.warn('[CreateBondFlow] Audit observer failed')
    }
    return record
  }

  useEffect(() => {
    if (step === BOND_FLOW_STEP_AMOUNT) step1Ref.current?.focus()
    else if (step === BOND_FLOW_STEP_DURATION) step2Ref.current?.focus()
    else if (step === BOND_FLOW_STEP_REVIEW) step3Ref.current?.focus()
    else if (step === BOND_FLOW_STEP_CONFIRM) step4Ref.current?.focus()
  }, [step])

  /**
   * Deterministically resets the wizard to its initial state.
   *
   * Invariants enforced here:
   *  - `submittingRef` is the source of truth for in-flight submissions and is
   *    always cleared, so a stuck `submitting` state cannot permanently block
   *    the user from retrying or cancelling.
   *  - `correlationIdRef` is cleared so the next attempt gets a fresh id and
   *    audit records from a prior attempt cannot be attributed to a new one.
   *  - All user-visible error state is cleared to avoid stale messages leaking
   *    across attempts.
   *
   * The reset is idempotent: calling it multiple times (e.g. from a retry
   * boundary and from an unmount cleanup) yields the same state.
   */
  const reset = () => {
    applyStep(BOND_FLOW_MIN_STEP)
    setAmount('')
    setDuration(null)
    setError('')
    setConfirmError('')
    setResetError('')
    setAcknowledged(false)
    setSubmitting(false)
    submittingRef.current = false
    correlationIdRef.current = ''
  }

  /**
   * Failure-boundary wrapper around `reset`. If any state setter throws (e.g.
   * due to a React rendering error boundary), we still guarantee that the
   * imperative refs are cleared so the flow cannot be permanently wedged in a
   * submitting state. Errors are surfaced via `resetError` for diagnosability.
   */
  const safeReset = (): boolean => {
    try {
      reset()
      return true
    } catch {
      // Defensive: even if React state updates fail, clear the imperative
      // guards so a subsequent attempt is not blocked.
      submittingRef.current = false
      correlationIdRef.current = ''
      setResetError(t('createBondFlow.errorResetFailed'))
      return false
    }
  }

  // Recheck funding at navigation and submission; a previously loaded balance
  // or connected wallet is not authorization for a later mutation.
  const validateFunding = (): string => {
    if (!isConnected) return t('createBondFlow.errorWalletDisconnected')
    if (isReauthRequired?.()) {
      void requestReauth('create-bond').then((success) => {
        if (success && stepRef.current === BOND_FLOW_STEP_AMOUNT) {
          pendingNextRef.current = true
          setError('')
        }
      })
      return t('createBondFlow.errorSessionExpired')
    }
    if (balanceStatus !== 'ready') return t('createBondFlow.errorBalanceLoading')
    const numericAmount = Number(amount)
    if (
      !amount ||
      !Number.isFinite(numericAmount) ||
      numericAmount <= 0 ||
      numericAmount > Number.MAX_SAFE_INTEGER
    ) {
      return t('createBondFlow.errorAmountInvalid')
    }
    if (!Number.isFinite(balance) || balance < 0 || numericAmount > balance) {
      return t('createBondFlow.errorInsufficientBalance')
    }
    return ''
  }

  useEffect(() => {
    if (errorSummarySeq > 0 && (error || confirmError)) {
      errorSummaryRef.current?.focus()
    }
  }, [errorSummarySeq, error, confirmError])

  const triggerErrorSummaryFocus = () => {
    setErrorSummarySeq((seq) => seq + 1)
  }

  const handleNext = () => {
    const currentStep = stepRef.current
    if (submittingRef.current || savedDraft) return
    if (currentStep === BOND_FLOW_STEP_AMOUNT) {
      const message = validateFunding()
      if (message) {
        setError(message)
        triggerErrorSummaryFocus()
        return
      }
    }
    if (currentStep === BOND_FLOW_STEP_DURATION) {
      if (!duration) {
        setError(t('createBondFlow.durationRequired'))
        triggerErrorSummaryFocus()
        return
      }
    }
    const plan = planNextTransition(currentStep)
    if (!plan.moved) {
      // Refused: we are already on the last step. Keep the wizard state (and any
      // visible validation error) untouched so a refusal is never mistaken for a
      // successful navigation.
      logRefusedTransition('Next', currentStep)
      return
    }
    setError('')
    applyStep(plan.targetStep)
  }

  useEffect(() => {
    if (
      pendingNextRef.current &&
      isConnected &&
      !isReauthRequired?.() &&
      balanceStatus === 'ready'
    ) {
      pendingNextRef.current = false
      handleNext()
    }
  }, [balanceStatus, handleNext, isConnected, isReauthRequired])

  const handleBalanceRetry = () => {
    if (isReauthRequired?.()) {
      void requestReauth('create-bond')
      return
    }
    refetchBalance()
  }

  /**
   * Back navigation.
   *
   * Failure boundaries handled here (see `../lib/createBondFlowSteps.ts` for the
   * policy and its invariants):
   *
   * 1. **Boundary / underflow.** The target is clamped into [1, 4]. Without the
   *    clamp a Back press on (or below) step 1 rendered an empty wizard body:
   *    the `step > 1` guard hides Back and `step < 4` still shows Next, leaving
   *    an unrecoverable screen with no progress.
   * 2. **Refusal is a no-op.** When the plan cannot move, wizard state — including
   *    the visible validation error — is left untouched, so an error can never be
   *    silently cleared by a navigation that never happened.
   * 3. **Duplicate / concurrent invocation.** The plan is evaluated against
   *    `stepRef`, which is updated synchronously, so two Back presses batched
   *    into one React update move two steps instead of collapsing into one.
   * 4. **Stale consent.** Leaving the confirm step re-arms the disclaimer
   *    checkbox, so `Confirm & Create Bond` can never stay enabled against terms
   *    the user has edited since acknowledging them.
   * 5. **Out-of-range recovery.** A corrupted or legacy step index is pulled back
   *    into range rather than propagated.
   *
   * **No data loss:** `amount` and `duration` are deliberately preserved, so
   * going back never discards what the user entered.
   */
  const handleBack = () => {
    if (submittingRef.current) return
    const currentStep = stepRef.current
    const plan = planBackTransition(currentStep)

    if (!plan.moved) {
      // Unreachable through the UI (Back is hidden on step 1) but reachable via
      // duplicate/programmatic dispatch. Log the step index only — never amounts,
      // addresses or any other user data.
      logRefusedTransition('Back', currentStep)
      return
    }

    if (plan.invalidatesConsent) setAcknowledged(false)
    if (submittingRef.current) return

    setError('')
    applyStep(plan.targetStep)
  }

  const handleCancel = () => {
    if (submittingRef.current) return

    safeReset()
    onCancel?.()
  }

  const handleConfirm = async () => {
    if (submittingRef.current) return

    if (!acknowledged) {
      setConfirmError(t('createBondFlow.errorAckRequired'))
      triggerErrorSummaryFocus()
      correlationIdRef.current = createCorrelationId()
      recordAudit('BOND_CREATE_REJECTED', 'ACKNOWLEDGEMENT_REQUIRED')
      return
    }

    const fundingError = validateFunding()
    if (fundingError) {
      setConfirmError(fundingError)
      triggerErrorSummaryFocus()
      correlationIdRef.current = createCorrelationId()
      recordAudit('BOND_CREATE_REJECTED', 'FUNDING_UNAVAILABLE')
      return
    }

    if (stepRef.current !== BOND_FLOW_STEP_CONFIRM || ![30, 90, 180].includes(duration ?? 0)) {
      setConfirmError(t('createBondFlow.errorInvalidState'))
      triggerErrorSummaryFocus()
      return
    }
    if (consentIdentityRef.current !== walletIdentity) {
      setAcknowledged(false)
      setConfirmError(t('createBondFlow.errorWalletChanged'))
      triggerErrorSummaryFocus()
      correlationIdRef.current = createCorrelationId()
      recordAudit('BOND_CREATE_REJECTED', 'WALLET_CHANGED')
      return
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setConfirmError(t('createBondFlow.errorOffline'))
      triggerErrorSummaryFocus()
      correlationIdRef.current = createCorrelationId()
      recordAudit('BOND_CREATE_FAILED', 'NETWORK_OFFLINE')
      return
    }

    correlationIdRef.current = createCorrelationId()
    submittingRef.current = true
    clearTimeout(draftTimer.current)
    setSubmitting(true)
    setConfirmError('')
    const submissionAddress = address
    const submissionNetwork = network
    try {
      recordAudit('BOND_CREATE_REQUESTED')
      const numericAmount = Number(amount)
      const pending = onComplete?.({
        amountUsdc: numericAmount,
        durationDays: duration as number,
      })
      const result = pending ? await pending : undefined

      // Detect wallet disconnect that occurred during the async operation.
      if (!isConnectedRef.current) {
        recordAudit('BOND_CREATE_FAILED', 'WALLET_DISCONNECTED_DURING_SUBMISSION')
        if (mountedRef.current) {
          setConfirmError(
            'Wallet disconnected during bond creation. Please reconnect and try again.'
          )
          triggerErrorSummaryFocus()
        }
        return
      }

      if (submissionAddress && submissionNetwork) clearDraft(submissionAddress, submissionNetwork)
      recordAudit('BOND_CREATE_COMMITTED', undefined, result || undefined)
      try {
        if (mountedRef.current) {
          const txHash = result?.transactionHash
          if (txHash) {
            addToast('success', t('createBondFlow.toastSuccess'), {
              txHash,
              network: network ?? 'public',
            })
          } else {
            addToast('success', t('createBondFlow.toastSuccess'))
          }
        }
      } catch {
        console.warn('[CreateBondFlow] Success notification failed')
      }
      if (mountedRef.current) safeReset()
    } catch (err) {
      const message = err instanceof Error ? err.message : t('createBondFlow.errorCreationFailed')
      if (mountedRef.current) {
        setConfirmError(message)
        triggerErrorSummaryFocus()
        try {
          addToast('danger', message)
        } catch {
          console.warn('[CreateBondFlow] Failure toast failed')
        }
      }
      recordAudit('BOND_CREATE_FAILED', message)
    } finally {
      submittingRef.current = false
      if (mountedRef.current) setSubmitting(false)
    }
  }

  /**
   * Penalty breakdown derived from the current amount + duration.
   * Re-computed whenever the user edits either field (including going
   * back from step 3 and changing values).
   *
   * Returns `null` when either input is not yet valid.
   */
  const slashBreakdown = useMemo(() => {
    const numericAmount = Number(amount)
    if (!numericAmount || numericAmount <= 0 || !duration) return null
    return computeBondSlashBreakdown(numericAmount, duration)
  }, [amount, duration])

  /**
   * A late mutation result still belongs to its original attempt. Keep its
   * correlation ID on unmount, but avoid updating a detached wizard. A new
   * instance owns fresh refs; unmount is neither cancellation nor a retry.
   */
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  // ---------------------------------------------------------------------------
  // Step indicator
  // ---------------------------------------------------------------------------

  const durationButtonTransition = prefersReducedMotion ? 'none' : 'all 0.2s ease'

  const StepIndicator = () => (
    <ol
      className="createBondFlow__stepIndicator"
      aria-label={t('createBondFlow.stepIndicatorAriaLabel', { step, total: BOND_FLOW_STEP_COUNT })}
    >
      {BOND_FLOW_STEPS.map((i) => (
        <li
          key={i}
          aria-current={i === step ? 'step' : undefined}
          className={`createBondFlow__stepBar${i <= step ? ' createBondFlow__stepBar--active' : ''}`}
          style={{
            transition: prefersReducedMotion ? 'none' : 'background 0.2s ease',
          }}
        >
          <span className="sr-only">
            Step {i}: {BOND_FLOW_STEP_LABELS[i]}
          </span>
        </li>
      ))}
    </ol>
  )

  const summaryErrors: Array<{ fieldId: string; message: string; inlineAlert: boolean }> = []
  if (step === BOND_FLOW_STEP_AMOUNT && error) {
    summaryErrors.push({ fieldId: 'bond-amount', message: error, inlineAlert: false })
  } else if (step === BOND_FLOW_STEP_DURATION && error) {
    summaryErrors.push({ fieldId: 'bond-duration-30', message: error, inlineAlert: true })
  } else if (step === BOND_FLOW_STEP_CONFIRM && confirmError) {
    summaryErrors.push({ fieldId: 'bond-ack-checkbox', message: confirmError, inlineAlert: true })
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <div className="createBondFlow">
      {savedDraft && draftOwner === draftScope && (
        <Banner severity="info" title={t('bond.draft.title')}>
          <p>{t('bond.draft.description')}</p>
          <div className="createBondFlow__draftActions">
            <Button onClick={resumeDraft}>{t('bond.draft.resume')}</Button>
            <Button variant="secondary" onClick={startOver}>
              {t('bond.draft.startOver')}
            </Button>
          </div>
        </Banner>
      )}
      <StepIndicator />

      {summaryErrors.length > 0 && (
        <div
          ref={errorSummaryRef}
          tabIndex={-1}
          className="createBondFlow__errorSummary"
          role="region"
          aria-labelledby="create-bond-error-summary-title"
          data-testid="create-bond-error-summary"
        >
          <h3 id="create-bond-error-summary-title" className="createBondFlow__errorSummaryTitle">
            {t('createBondFlow.errorSummaryTitle')}
          </h3>
          <ul className="createBondFlow__errorSummaryList">
            {summaryErrors.map((item) => (
              <li key={item.fieldId}>
                <a
                  href={`#${item.fieldId}`}
                  className="createBondFlow__errorSummaryLink"
                  onClick={(e) => {
                    e.preventDefault()
                    document.getElementById(item.fieldId)?.focus()
                  }}
                >
                  {item.inlineAlert ? <FormError>{item.message}</FormError> : item.message}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      {resetError && (
        <div className="createBondFlow__error" role="alert" data-testid="reset-error">
          ⚠ {resetError}
        </div>
      )}

      {/* ── Step 1: Amount ── */}
      {step === BOND_FLOW_STEP_AMOUNT && (
        <div className="createBondFlow__step">
          <h2 ref={step1Ref} tabIndex={-1} className="createBondFlow__heading">
            {t('createBondFlow.step1Heading')}
          </h2>

          <Banner severity="info">{t('createBondFlow.step1Banner')}</Banner>

          {/* ── Balance display ── */}
          <div className="createBondFlow__balanceRow" aria-live="polite" aria-atomic="true">
            {!isConnected ? (
              <span className="createBondFlow__balanceText">
                {t('createBondFlow.balanceConnect')}
              </span>
            ) : balanceStatus === 'loading' ? (
              <LoadingSkeleton variant="text" rows={1} width="12rem" />
            ) : balanceStatus === 'error' ? (
              <span className="createBondFlow__balanceErrorRow">
                <span
                  className="createBondFlow__balanceText createBondFlow__balanceText--error"
                  role="alert"
                >
                  {t('createBondFlow.balanceError')}
                </span>
                <Button
                  type="button"
                  onClick={handleBalanceRetry}
                  className="createBondFlow__retryButton"
                >
                  {t('createBondFlow.balanceRetry')}
                </Button>
              </span>
            ) : (
              <span className="createBondFlow__balanceText">
                {t('createBondFlow.balanceAvailable', { balance: formatUsdc(balance) })}
              </span>
            )}
          </div>

          <FormField
            id="bond-amount"
            label={t('createBondFlow.amountLabel')}
            error={error || undefined}
          >
            <AmountInput
              value={amount}
              error={error || undefined}
              onChange={(next) => {
                setAmount(next)
                if (error) setError('')
              }}
              balance={balance}
              placeholder="0"
              presets={[100, 500, 1000]}
              currencyLabel="USDC"
              disabled={!isConnected || balanceStatus !== 'ready' || Boolean(savedDraft)}
              hideErrorMessage={Boolean(error)}
              aria-disabled={!isConnected || undefined}
            />
          </FormField>
        </div>
      )}

      {/* ── Step 2: Duration ── */}
      {step === BOND_FLOW_STEP_DURATION && (
        <div className="createBondFlow__step">
          <h2 ref={step2Ref} tabIndex={-1} className="createBondFlow__heading">
            {t('createBondFlow.step2Heading')}
          </h2>
          <p className="createBondFlow__stepDescription">{t('createBondFlow.step2Description')}</p>

          <div
            className="createBondFlow__durationRow"
            role="group"
            aria-label="Lock duration options"
          >
            {[30, 90, 180].map((d) => {
              const isActive = duration === d
              return (
                <Button
                  key={d}
                  id={`bond-duration-${d}`}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => {
                    setDuration(d)
                    if (error) setError('')
                  }}
                  className={
                    isActive
                      ? 'createBondFlow__durationButton createBondFlow__durationButton--active'
                      : 'createBondFlow__durationButton'
                  }
                  style={{ transition: durationButtonTransition }}
                >
                  {t('createBondFlow.durationDays', { days: d })}
                </Button>
              )
            })}
          </div>
        </div>
      )}

      {/* ── Step 3: Review Terms ── */}
      {step === BOND_FLOW_STEP_REVIEW && (
        <div className="createBondFlow__step">
          <h2 ref={step3Ref} tabIndex={-1} className="createBondFlow__heading">
            {t('createBondFlow.step3Heading')}
          </h2>

          <Banner severity="warn" title={t('createBondFlow.step3BannerTitle')}>
            {t('createBondFlow.step3BannerBody')}
          </Banner>

          {/* ── Bond summary card ── */}
          <div className="createBondFlow__reviewCard">
            {/* Bond amount */}
            <div className="createBondFlow__reviewRow">
              <span className="createBondFlow__reviewLabel">
                {t('createBondFlow.reviewBondAmount')}
              </span>
              <strong className="createBondFlow__reviewValue" data-testid="review-bond-amount">
                {formatUsdc(Number(amount))}
              </strong>
            </div>

            {/* Lock duration */}
            <div className="createBondFlow__reviewRow">
              <span className="createBondFlow__reviewLabel">
                {t('createBondFlow.reviewLockDuration')}
              </span>
              <strong className="createBondFlow__reviewValue" data-testid="review-duration">
                {t('createBondFlow.durationDays', { days: duration })}
              </strong>
            </div>

            {/* Unlock date */}
            <div className="createBondFlow__reviewRow">
              <span className="createBondFlow__reviewLabel">
                {t('createBondFlow.reviewUnlockDate')}
              </span>
              <strong className="createBondFlow__reviewValue" data-testid="review-unlock-date">
                {duration ? calcUnlockDate(duration) : ''}
              </strong>
            </div>

            <ReviewDivider />

            {/* ── Early-withdrawal slash section ── */}
            <div className="createBondFlow__reviewSectionHeader">
              <span className="createBondFlow__reviewBadgeLabel">
                {t('createBondFlow.reviewEarlyWithdraw')}
              </span>
            </div>

            {slashBreakdown ? (
              <>
                {/* Slash penalty % + amount */}
                <div className="createBondFlow__penaltyRow">
                  <span className="createBondFlow__penaltyLabel">
                    {t('createBondFlow.reviewSlashPenalty', {
                      percent: slashBreakdown.penaltyPercent,
                    })}
                  </span>
                  <strong
                    className="createBondFlow__penaltyAmount"
                    data-testid="review-penalty-amount"
                  >
                    −{slashBreakdown.penaltyAmount}
                  </strong>
                </div>

                {/* Resulting balance */}
                <div className="createBondFlow__reviewResult">
                  <span className="createBondFlow__resultLabel">
                    {t('createBondFlow.reviewYouReceive')}
                  </span>

                  <strong
                    className={`createBondFlow__resultValue ${
                      slashBreakdown.resultingUsdc < Number(amount)
                        ? 'createBondFlow__resultValue--danger'
                        : 'createBondFlow__resultValue--normal'
                    }`}
                    data-testid="review-resulting-balance"
                  >
                    {slashBreakdown.resultingBalance}
                  </strong>
                </div>
              </>
            ) : (
              /* Fallback: breakdown unavailable (should not normally be reached in step 3) */
              <div className="createBondFlow__reviewRow">
                <span className="createBondFlow__reviewLabel">
                  {t('createBondFlow.reviewSlashTerms')}
                </span>
                <strong className="createBondFlow__penaltyAmount">
                  {t('createBondFlow.reviewPenaltiesApply')}
                </strong>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Step 4: Confirm ── */}
      {step === BOND_FLOW_STEP_CONFIRM && (
        <div className="createBondFlow__step">
          <h2 ref={step4Ref} tabIndex={-1} className="createBondFlow__heading">
            {t('createBondFlow.step4Heading')}
          </h2>

          <Disclaimer context={t('bond.disclaimerContext')} termsHref="#" />
          <label className="createBondFlow__ackLabel" htmlFor="bond-ack-checkbox">
            <input
              id="bond-ack-checkbox"
              type="checkbox"
              checked={acknowledged}
              disabled={submitting}
              onChange={(e) => {
                consentIdentityRef.current = e.target.checked ? walletIdentity : null
                setAcknowledged(e.target.checked)
              }}
            />
            <span>{t('createBondFlow.ackLabel')}</span>
          </label>
        </div>
      )}

      {/* ── Navigation ── */}
      <div className="createBondFlow__nav">
        {step > BOND_FLOW_MIN_STEP && (
          <Button
            type="button"
            onClick={handleBack}
            disabled={submitting}
            className="createBondFlow__navButton createBondFlow__backButton"
          >
            {t('createBondFlow.navBack')}
          </Button>
        )}

        {step < BOND_FLOW_MAX_STEP ? (
          <Button
            type="button"
            onClick={handleNext}
            disabled={submitting || Boolean(savedDraft)}
            className="createBondFlow__navButton createBondFlow__nextButton"
          >
            {t('createBondFlow.navNext')}
          </Button>
        ) : (
          <Button
            type="button"
            onClick={handleConfirm}
            disabled={submitting}
            aria-disabled={!acknowledged || submitting}
            className="createBondFlow__navButton createBondFlow__confirmButton"
          >
            {submitting ? t('createBondFlow.navCreating') : t('createBondFlow.navConfirm')}
          </Button>
        )}

        <Button
          type="button"
          onClick={handleCancel}
          disabled={submitting}
          className="createBondFlow__navButton createBondFlow__cancelButton"
        >
          {t('createBondFlow.navCancel')}
        </Button>
      </div>
    </div>
  )
}
