import './TrustGauge.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  type TrustTier,
  TIERS,
  TIER_ORDER,
  MAX_SCORE,
  normalizeScore,
  tierFromScore,
} from '../lib/tiers'
import { TIER_THRESHOLDS } from '../lib/tier'
import { useReducedMotion } from '../hooks/useReducedMotion'

export { normalizeScore, tierFromScore }

export const TRUST_SCORE_EVENT_VERSION = 1

export interface TrustScoreAuditEvent {
  /** Versioned event shape so consumers can detect incompatible payloads. */
  version: typeof TRUST_SCORE_EVENT_VERSION
  /** Authoritative score after the committed transition. */
  score: number
  /** Authoritative tier derived from the committed score. */
  tier: TrustTier
  /** Previous committed score, if any. */
  previousScore?: number
  /** Previous committed tier, if any. */
  previousTier?: TrustTier
  /** Caller-supplied tier when it differs from the authoritative tier. */
  reportedTier?: TrustTier
  /** Optional caller-supplied correlation identifier for audit parity. */
  correlationId?: string
  /** Monotonic sequence for deterministic ordering within this gauge. */
  sequence: number
}

export interface TrustGaugeProps {
  /** Current trust score (0-1000) */
  score: number
  /** Current tier */
  tier: TrustTier
  /** Whether the gauge data is currently loading */
  isLoading?: boolean
  /** Any error encountered while fetching the gauge data */
  error?: Error | string | null
  /** Callback to retry loading data */
  onRetry?: () => void
  /** Whether the displayed data might be stale (e.g. background refresh) */
  isStale?: boolean
  /** Whether the user has permission to view the gauge. Defaults to true. */
  isPermitted?: boolean
  /** Optional audit correlation identifier included in commit events. */
  correlationId?: string
  /** Called after a committed score/tier transition with a versioned audit record. */
  onCommit?: (event: TrustScoreAuditEvent) => void
  /** Custom className for wrapper */
  className?: string
  /** Optional ID for accessibility */
  id?: string
}

/**
 * Tier thresholds and configuration
 * These define the score ranges for each tier using the canonical limits
 */
export const TIER_CONFIG = {
  bronze: {
    min: TIER_THRESHOLDS.bronze.min,
    max: TIER_THRESHOLDS.bronze.max,
    color: 'var(--credence-color-bronze-border)',
    surfaceColor: 'var(--credence-color-bronze-surface)',
    textColor: 'var(--credence-color-bronze-text)',
    label: 'Bronze',
  },
  silver: {
    min: TIER_THRESHOLDS.silver.min,
    max: TIER_THRESHOLDS.silver.max,
    color: 'var(--credence-color-silver-border)',
    surfaceColor: 'var(--credence-color-silver-surface)',
    textColor: 'var(--credence-color-silver-text)',
    label: 'Silver',
  },
  gold: {
    min: TIER_THRESHOLDS.gold.min,
    max: TIER_THRESHOLDS.gold.max,
    color: 'var(--credence-color-gold-border)',
    surfaceColor: 'var(--credence-color-gold-surface)',
    textColor: 'var(--credence-color-gold-text)',
    label: 'Gold',
  },
  platinum: {
    min: TIER_THRESHOLDS.platinum.min,
    max: 1000, // Visual maximum for the gauge progress
    color: 'var(--credence-color-platinum-border)',
    surfaceColor: 'var(--credence-color-platinum-surface)',
    textColor: 'var(--credence-color-platinum-text)',
    label: 'Platinum',
  },
} as const

/** Pre-computed map for O(1) tier index lookups */
const TIER_INDEX_MAP = TIER_ORDER.reduce(
  (acc, tier, index) => {
    acc[tier] = index
    return acc
  },
  {} as Record<TrustTier, number>
)

/**
 * Normalize a trust score to the authoritative [0, MAX_SCORE] range.
 * Invalid, negative, or overflow scores are clamped so the gauge cannot
 * render partial or unauthorized state.
 *
 * Re-exported above from `../lib/tiers` so existing callers keep working.
 */

/**
 * Derive the canonical tier from an authoritative score. This keeps the
 * rendered tier, aria values, and audit events aligned with the score.
 *
 * Re-exported above from `../lib/tiers` so existing callers keep working.
 */

/**
 * Resolve the canonical tier for a score, tolerating invalid input.
 *
 * Invariants:
 * - Non-finite scores are treated as 0 (bronze) rather than throwing.
 * - The returned tier is always a member of TIER_ORDER.
 * - The result is deterministic for any numeric input.
 */
function resolveTier(score: number): TrustTier {
  return tierFromScore(score)
}

/**
 * Resolve the canonical score, tolerating invalid input.
 *
 * Invariants:
 * - Non-finite scores collapse to 0.
 * - The result is always within [0, MAX_SCORE].
 * - The result is deterministic for any numeric input.
 */
function resolveScore(score: number): number {
  return normalizeScore(score)
}

/**
 * Calculate points remaining to reach the next tier
 * @param score Current score
 * @param tier Current tier
 * @returns Points needed to reach next tier (0 if at platinum)
 */
export function pointsToNextTier(score: number, tier: TrustTier): number {
  // Guard against unknown tier values at runtime (defensive against
  // callers passing values outside the TrustTier union, e.g. from
  // deserialized payloads). Fall back to the tier derived from the
  // normalized score so the result stays deterministic and safe.
  const safeTier: TrustTier = tier in TIER_INDEX_MAP ? tier : resolveTier(score)
  const tierIndex = TIER_INDEX_MAP[safeTier]
  if (tierIndex === TIER_ORDER.length - 1) {
    return 0
  }
  const nextTier = TIER_ORDER[tierIndex + 1]
  // Normalize the score before computing the delta so invalid inputs
  // (NaN, Infinity, negative, overflow) cannot produce NaN/negative
  // results or leak out-of-range values into the UI.
  const normalizedScore = resolveScore(score)
  const nextTierMin = TIERS[nextTier].min
  const delta = nextTierMin - normalizedScore
  // Clamp to [0, nextTierMin] so the result is always a non-negative
  // integer within the tier band, regardless of input.
  if (!Number.isFinite(delta)) {
    return nextTierMin
  }
  return Math.min(Math.max(0, delta), nextTierMin)
}

/**
 * Calculate percentage of fill for the gauge (0-100)
 * @param score Current score
 * @returns Percentage (0-100)
 */
export function getProgressPercentage(score: number): number {
  const normalized = normalizeScore(score)
  const pct = (normalized / MAX_SCORE) * 100
  if (!Number.isFinite(pct)) {
    return 0
  }
  return Math.min(Math.max(pct, 0), 100)
}

export default function TrustGauge({
  score,
  tier,
  isLoading = false,
  error = null,
  onRetry,
  isStale = false,
  isPermitted = true,
  className = '',
  id = 'trust-gauge',
  correlationId,
  onCommit,
}: TrustGaugeProps) {
  const { t } = useTranslation()
  const prefersReducedMotion = useReducedMotion()
  const reducedMotionTransition = prefersReducedMotion ? 'none' : undefined

  const resolvedScore = normalizeScore(score)
  const resolvedTier = tierFromScore(resolvedScore)
  const tierMismatch = tier !== resolvedTier

  const sequenceRef = useRef(0)
  const lastEmittedRef = useRef<{ score: number; tier: TrustTier } | null>(null)
  const hasMountedRef = useRef(false)
  const previousAnnouncedScoreRef = useRef(resolvedScore)
  const [scoreAnnouncement, setScoreAnnouncement] = useState('')

  useEffect(() => {
    if (previousAnnouncedScoreRef.current === resolvedScore) {
      return
    }

    previousAnnouncedScoreRef.current = resolvedScore
    setScoreAnnouncement(
      `Trust score changed to ${resolvedScore} of ${MAX_SCORE}, ${resolvedTier} tier`
    )
  }, [resolvedScore, resolvedTier])

  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true
      if (Number.isFinite(score) && score >= 0 && score <= MAX_SCORE) {
        lastEmittedRef.current = { score: resolvedScore, tier: resolvedTier }
      }
      return
    }

    if (!Number.isFinite(score) || score < 0 || score > MAX_SCORE) {
      return
    }

    const previous = lastEmittedRef.current
    if (previous && previous.score === resolvedScore && previous.tier === resolvedTier) {
      return
    }

    lastEmittedRef.current = { score: resolvedScore, tier: resolvedTier }
    sequenceRef.current += 1

    onCommit?.({
      version: TRUST_SCORE_EVENT_VERSION,
      score: resolvedScore,
      tier: resolvedTier,
      previousScore: previous?.score,
      previousTier: previous?.tier,
      reportedTier: tierMismatch ? tier : undefined,
      correlationId: correlationId ?? id,
      sequence: sequenceRef.current,
    })
  }, [correlationId, id, onCommit, resolvedScore, resolvedTier, score, tier, tierMismatch])

  const { percentage, nextTierPoints, isAtMax, nextTierLabel } = useMemo(() => {
    const currentTierIndex = TIER_INDEX_MAP[resolvedTier]
    const nextTier = TIER_ORDER[currentTierIndex + 1]
    return {
      percentage: getProgressPercentage(resolvedScore),
      nextTierPoints: pointsToNextTier(resolvedScore, resolvedTier),
      isAtMax: resolvedTier === 'platinum' && resolvedScore >= TIER_CONFIG.platinum.max,
      nextTierLabel: nextTier,
    }
  }, [resolvedScore, resolvedTier])

  return (
    <div
      className={`trust-gauge ${className}`}
      id={id}
      data-audit-version={TRUST_SCORE_EVENT_VERSION}
      data-audit-parity={tierMismatch ? 'mismatch' : 'match'}
      data-score={resolvedScore}
      data-tier={resolvedTier}
      data-correlation-id={correlationId ?? id}
      data-state-loading={isLoading}
      data-state-error={!!error}
      data-state-stale={isStale}
      data-state-permitted={isPermitted}
      aria-busy={isLoading}
      aria-invalid={!!error}
    >
      {/* Accessible heading and description */}
      <div className="trust-gauge__header">
        <h3 className="trust-gauge__title">{t('trust.gauge.title')}</h3>
        <p className="trust-gauge__description">{t('trust.gauge.description')}</p>
      </div>

      {!isPermitted ? (
        <div className="trust-gauge__permission-denied" role="alert">
          <svg
            className="trust-gauge__icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
          <p>{t('trust.gauge.permissionDenied')}</p>
        </div>
      ) : (
        <>
          {error && (
            <div className="trust-gauge__error-banner" role="alert">
              <svg
                className="trust-gauge__icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              <span className="trust-gauge__error-message">
                {error instanceof Error ? error.message : error}
              </span>
              {onRetry && (
                <button type="button" className="trust-gauge__retry-button" onClick={onRetry}>
                  {t('trust.gauge.retry')}
                </button>
              )}
            </div>
          )}

          {isStale && !error && (
            <div className="trust-gauge__stale-banner" role="status">
              <svg
                className="trust-gauge__icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
              <span>{t('trust.gauge.staleData')}</span>
            </div>
          )}

          <div
            className={`trust-gauge__content-wrapper ${isLoading ? 'trust-gauge__content-wrapper--loading' : ''} ${isStale ? 'trust-gauge__content-wrapper--stale' : ''}`}
          >
            {isLoading && (
              <div
                className="trust-gauge__loading-overlay"
                role="status"
                aria-label={t('trust.gauge.loading')}
              >
                <div className="trust-gauge__spinner" />
              </div>
            )}

            {/* Main gauge container */}
            <div
              className="trust-gauge__container"
              role="meter"
              aria-valuenow={resolvedScore}
              aria-valuemin={0}
              aria-valuemax={MAX_SCORE}
              aria-valuetext={`${resolvedScore} of ${MAX_SCORE}, ${resolvedTier} tier`}
              aria-label={t('trust.gauge.ariaLabel', {
                score: resolvedScore,
                maxScore: MAX_SCORE,
                tier: t(`trust.tiers.${resolvedTier}`),
              })}
            >
              {/* Track background with tier divisions */}
              <div className="trust-gauge__track">
                {/* Tier threshold markers and fills */}
                <div
                  className="trust-gauge__fill trust-gauge__fill--bronze"
                  role="presentation"
                  aria-hidden="true"
                />
                <div
                  className="trust-gauge__fill trust-gauge__fill--silver"
                  role="presentation"
                  aria-hidden="true"
                />
                <div
                  className="trust-gauge__fill trust-gauge__fill--gold"
                  role="presentation"
                  aria-hidden="true"
                />
                <div
                  className="trust-gauge__fill trust-gauge__fill--platinum"
                  role="presentation"
                  aria-hidden="true"
                />

                {/* Progress indicator - shows actual current progress */}
                <div
                  className="trust-gauge__progress"
                  style={
                    {
                      '--progress-width': `${percentage}%`,
                      ...(reducedMotionTransition ? { transition: reducedMotionTransition } : {}),
                    } as React.CSSProperties & { '--progress-width': string }
                  }
                  role="presentation"
                  aria-hidden="true"
                />

                {/* Tier threshold markers */}
                <div className="trust-gauge__markers">
                  {TIER_ORDER.map((tierId, index) => {
                    const markerPercentage = (TIERS[tierId].min / MAX_SCORE) * 100
                    const translatedTier = t(`trust.tiers.${tierId}`)
                    return (
                      <div
                        key={tierId}
                        className={`trust-gauge__marker trust-gauge__marker--${tierId}`}
                        style={
                          {
                            '--marker-position': `${markerPercentage}%`,
                          } as React.CSSProperties & { '--marker-position': string }
                        }
                        title={t('trust.gauge.markerTitle', {
                          tier: translatedTier,
                          min: TIERS[tierId].min,
                          max: TIERS[tierId].max ?? MAX_SCORE,
                        })}
                      >
                        {/* Only show label for first marker on mobile, all on desktop */}
                        {index === 0 && (
                          <span className="trust-gauge__marker-label">{translatedTier}</span>
                        )}
                      </div>
                    )
                  })}
                </div>

                {/* Current score indicator thumb */}
                <div
                  className="trust-gauge__thumb"
                  style={
                    {
                      '--thumb-position': `${percentage}%`,
                      ...(reducedMotionTransition ? { transition: reducedMotionTransition } : {}),
                    } as React.CSSProperties & { '--thumb-position': string }
                  }
                  role="presentation"
                  aria-hidden="true"
                />
              </div>
            </div>

            <span className="sr-only" role="status">
              {scoreAnnouncement}
            </span>

            {/* Score and tier display */}
            <div className="trust-gauge__stats">
              <div className="trust-gauge__score-display">
                <span className="trust-gauge__score-value">{resolvedScore}</span>
                <span className="trust-gauge__score-label">/ {MAX_SCORE}</span>
              </div>

              <div className="trust-gauge__tier-display">
                <span className="trust-gauge__tier-badge" data-tier={resolvedTier}>
                  {t(`trust.tiers.${resolvedTier}`)}
                </span>
              </div>

              <div className="trust-gauge__progress-caption">
                {isAtMax ? (
                  <span className="trust-gauge__maxed">{t('trust.gauge.maxScoreAchieved')}</span>
                ) : (
                  <span className="trust-gauge__next-tier">
                    {t('trust.gauge.pointsToNextTier', {
                      count: nextTierPoints,
                      tier: nextTierLabel ? t(`trust.tiers.${nextTierLabel}`) : '',
                    })}
                  </span>
                )}
              </div>
            </div>

            {/* Tier legend/explanation */}
            <div className="trust-gauge__legend">
              <p className="trust-gauge__legend-title">{t('trust.gauge.tierRanges')}</p>
              <ul className="trust-gauge__legend-list">
                {TIER_ORDER.map((tierId) => {
                  // Show each band's own upper bound (e.g. Bronze: 0–249, Platinum:
                  // 750–1000). Using TIER_CONFIG[tierId].max keeps the legend aligned with
                  // the canonical TIER_THRESHOLDS values: Bronze.max=249, Silver.max=499,
                  // etc., so the displayed upper bound is the last inclusive score in
                  // the band (the next band starts at upper+1).
                  const upper = TIER_CONFIG[tierId].max
                  return (
                    <li key={tierId} className="trust-gauge__legend-item">
                      <span
                        className="trust-gauge__legend-dot"
                        style={{ backgroundColor: TIER_CONFIG[tierId].color }}
                        aria-hidden="true"
                      />
                      <span className="trust-gauge__legend-text">
                        {t(`trust.tiers.${tierId}`)}: {TIER_CONFIG[tierId].min}–{upper}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
