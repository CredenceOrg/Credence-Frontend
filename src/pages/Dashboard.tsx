import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import ActionCard from '../components/ActionCard'
import ActivityTimeline from '../components/ActivityTimeline'
import Badge from '../components/Badge'
import Button from '../components/Button'
import ErrorBoundary from '../components/ErrorBoundary'
import { PinWidgetButton } from '../components/PinWidgetButton'
import TrustGauge from '../components/TrustGauge'
import WidgetRefreshButton from '../components/widget/WidgetRefreshButton'
import { WidgetCrashFallback } from '../components/widget'
import { EmptyState, ErrorState, LoadingSkeleton } from '../components/states'
import {
  ONBOARDING_COMPLETION_STORAGE_KEY,
  ONBOARDING_STEP_COUNT,
  ONBOARDING_STEP_STORAGE_KEY,
} from '../config/onboarding'
import { useSettings } from '../context/SettingsContext'
import { useWallet } from '../context/WalletContext'
import { useActivity } from '../hooks/useActivity'
import { useBonds } from '../hooks/useBonds'
import { usePinnedWidgets } from '../hooks/usePinnedWidgets'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { useSeo } from '../hooks/useSeo'
import { useTrustScore } from '../hooks/useTrustScore'
import { useLocaleFormatters } from '../i18n/useLocaleFormatters'
import { formatUsdc } from '../lib/format'
import { formatAddressForDisplay } from '../lib/stellar'
import { tierForScore } from '../lib/tier'
import './Dashboard.css'

const onboardingSteps = [
  { key: 'welcome', target: 'trust-score' },
  { key: 'activeBonds', target: 'active-bonds' },
  { key: 'recentActivity', target: 'recent-activity' },
  { key: 'shortcuts', target: 'shortcuts' },
] as const

const shortcuts = [
  { key: 'createBond', to: '/bond' },
  { key: 'viewTrustScore', to: '/trust' },
  { key: 'reviewAttestations', to: '/attestations' },
] as const

export default function Dashboard() {
  useSeo({
    title: 'Dashboard',
    description:
      'Monitor your Credence trust score, active USDC bonds, and recent protocol activity from one place.',
  })

  const { t } = useTranslation()
  const { addressDisplay } = useSettings()
  const { date: formatLocaleDate } = useLocaleFormatters()
  const { address, connected, connect, isConnecting } = useWallet()
  const { pinned, togglePin, isPinned, move } = usePinnedWidgets()
  const reducedMotion = useReducedMotion()
  const [searchParams] = useSearchParams()
  const widgetParam = searchParams.get('widget')
  const trustScoreQuery = useTrustScore(address)
  const bondsQuery = useBonds()
  const activityQuery = useActivity(address)
  const trustScore = trustScoreQuery.data?.score
  const trustTier = trustScore !== undefined ? tierForScore(trustScore) : undefined
  const activeBonds = bondsQuery.data ?? []
  const totalBonded = activeBonds.reduce((total, bond) => total + Number(bond.amount), 0)
  const [onboardingStep, setOnboardingStep] = useState(0)
  const [showOnboarding, setShowOnboarding] = useState(false)
  const [onboardingCompleted, setOnboardingCompleted] = useState(false)
  const [widgetAnnouncement, setWidgetAnnouncement] = useState('')
  const tourTitleRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (!connected) return

    const completedAt = window.localStorage.getItem(ONBOARDING_COMPLETION_STORAGE_KEY)
    const savedStep = window.localStorage.getItem(ONBOARDING_STEP_STORAGE_KEY)
    const parsedStep = savedStep ? Number.parseInt(savedStep, 10) : NaN

    if (completedAt) {
      setOnboardingCompleted(true)
      return
    }

    if (!Number.isNaN(parsedStep) && parsedStep >= 0 && parsedStep < ONBOARDING_STEP_COUNT) {
      setOnboardingStep(parsedStep)
      setShowOnboarding(true)
      return
    }

    setShowOnboarding(true)
  }, [connected])

  // Move focus to the tour heading when the tour opens and after each step change
  const tourVisible = connected && !isConnecting && showOnboarding && !onboardingCompleted
  useEffect(() => {
    if (tourVisible) tourTitleRef.current?.focus()
  }, [tourVisible, onboardingStep])

  const showTrustScore = !widgetParam || widgetParam === 'trust-score'
  const showActiveBonds = !widgetParam || widgetParam === 'active-bonds'
  const showRecentActivity = !widgetParam || widgetParam === 'recent-activity'
  const showShortcuts = !widgetParam || widgetParam === 'shortcuts'

  const currentOnboardingStep = onboardingSteps[onboardingStep]

  const completeOnboarding = () => {
    window.localStorage.removeItem(ONBOARDING_STEP_STORAGE_KEY)
    window.localStorage.setItem(ONBOARDING_COMPLETION_STORAGE_KEY, new Date().toISOString())
    setOnboardingCompleted(true)
    setShowOnboarding(false)
    // Focus the first widget heading when tour completes/skips
    const firstWidgetHeading = document.querySelector<HTMLElement>(
      '.dashboard__widget:first-child h2'
    )
    if (firstWidgetHeading) {
      firstWidgetHeading.tabIndex = -1
      firstWidgetHeading.focus()
    }
  }

  const skipOnboarding = () => {
    completeOnboarding()
  }

  const advanceOnboarding = () => {
    if (onboardingStep >= onboardingSteps.length - 1) {
      completeOnboarding()
      return
    }

    const nextStep = onboardingStep + 1
    window.localStorage.setItem(ONBOARDING_STEP_STORAGE_KEY, String(nextStep))
    setOnboardingStep(nextStep)
  }

  const goBackOnboarding = () => {
    if (onboardingStep === 0) return

    const previousStep = onboardingStep - 1
    window.localStorage.setItem(ONBOARDING_STEP_STORAGE_KEY, String(previousStep))
    setOnboardingStep(previousStep)
  }

  const renderWidgetControls = (slug: string, title: string) => {
    const position = pinned.indexOf(slug)

    const moveWidget = (delta: number) => {
      if (position === -1) return

      const newPosition = Math.max(0, Math.min(pinned.length - 1, position + delta))
      if (newPosition === position) return

      move(slug, delta)
      setWidgetAnnouncement(
        t('dashboard.widgets.movedAnnouncement', {
          title,
          position: newPosition + 1,
          total: pinned.length,
        })
      )
    }

    return (
      <div
        className="dashboard__widgetControls"
        role="group"
        aria-label={t('dashboard.widgets.controlsLabel', { title })}
      >
        <PinWidgetButton
          slug={slug}
          widgetTitle={title}
          isPinned={isPinned(slug)}
          onToggle={togglePin}
        />
        {position !== -1 && (
          <>
            <button
              type="button"
              className="dashboard__widgetOrderButton"
              aria-label={t('dashboard.widgets.moveEarlierLabel', { title })}
              onClick={() => moveWidget(-1)}
              disabled={position === 0}
            >
              {t('dashboard.widgets.earlier')}
            </button>
            <button
              type="button"
              className="dashboard__widgetOrderButton"
              aria-label={t('dashboard.widgets.moveLaterLabel', { title })}
              onClick={() => moveWidget(1)}
              disabled={position === pinned.length - 1}
            >
              {t('dashboard.widgets.later')}
            </button>
          </>
        )}
      </div>
    )
  }

  const trustScoreTitle = t('dashboard.widgets.trustScore.title')
  const activeBondsTitle = t('dashboard.widgets.activeBonds.title')
  const recentActivityTitle = t('dashboard.widgets.recentActivity.title')
  const shortcutsTitle = t('dashboard.shortcuts.title')

  const widgets = [
    {
      slug: 'trust-score',
      title: trustScoreTitle,
      visible: showTrustScore,
      content: (
        <ActionCard title={trustScoreTitle}>
          {trustScoreQuery.isLoading ? (
            <LoadingSkeleton variant="stat-widget" rows={2} />
          ) : Boolean(trustScoreQuery.error) ||
            trustScore === undefined ||
            trustTier === undefined ? (
            <ErrorState
              title={t('dashboard.widgets.trustScore.errorTitle')}
              message={t('dashboard.widgets.trustScore.errorMessage')}
              action={{
                label: t('common.tryAgain'),
                onClick: () => {
                  void trustScoreQuery.refetch()
                },
              }}
            />
          ) : (
            <>
              <div className="dashboard__cardHeader">
                <div>
                  <p className="dashboard__metric">{trustScore}</p>
                  <p className="dashboard__metricLabel">
                    {t('dashboard.widgets.trustScore.currentScore')}
                  </p>
                </div>
                <Badge
                  variant={trustTier}
                  label={t('dashboard.widgets.trustScore.tierBadge', { tier: trustTier })}
                />
              </div>
              <TrustGauge
                score={trustScore}
                tier={trustTier}
                className="dashboard__trustGauge"
                id="dashboard-trust-gauge"
              />
            </>
          )}
          <WidgetRefreshButton
            onRefresh={() => {
              void trustScoreQuery.refetch()
            }}
            isLoading={trustScoreQuery.isLoading}
            label={t('dashboard.widgets.trustScore.refreshLabel')}
          />
        </ActionCard>
      ),
    },
    {
      slug: 'active-bonds',
      title: activeBondsTitle,
      visible: showActiveBonds,
      content: (
        <ActionCard title={activeBondsTitle}>
          {bondsQuery.isLoading ? (
            <LoadingSkeleton variant="bond-row" rows={2} />
          ) : Boolean(bondsQuery.error) ? (
            <ErrorState
              title={t('dashboard.widgets.activeBonds.errorTitle')}
              message={t('dashboard.widgets.activeBonds.errorMessage')}
              action={{
                label: t('common.tryAgain'),
                onClick: () => {
                  void bondsQuery.refetch()
                },
              }}
            />
          ) : activeBonds.length === 0 ? (
            <EmptyState
              illustration="bond"
              title={t('dashboard.widgets.activeBonds.emptyTitle')}
              description={t('dashboard.widgets.activeBonds.emptyDescription')}
            />
          ) : (
            <>
              <div className="dashboard__cardHeader">
                <div>
                  <p className="dashboard__metric">{formatUsdc(totalBonded)}</p>
                  <p className="dashboard__metricLabel">
                    {t('dashboard.activeBondsCount', { count: activeBonds.length })}
                  </p>
                </div>
                <Badge variant="active" label={t('dashboard.bondStatus.active')} />
              </div>
              <ul
                className="dashboard__bondList"
                aria-label={t('dashboard.widgets.activeBonds.summaryLabel')}
              >
                {activeBonds.map((bond) => (
                  <li className="dashboard__bondRow" key={bond.id}>
                    <div>
                      <p className="dashboard__bondAmount">{formatUsdc(Number(bond.amount))}</p>
                      <p className="dashboard__bondMeta">
                        {t('dashboard.unlocks', {
                          date: bond.maturesAt
                            ? new Date(bond.maturesAt).toLocaleDateString()
                            : '—',
                        })}
                      </p>
                      <p className="dashboard__bondMeta">
                        Unlocks {bond.maturesAt ? formatLocaleDate(bond.maturesAt, 'short') : '—'}
                      </p>
                    </div>
                    <Badge
                      variant={bond.status}
                      label={t(`dashboard.bondStatus.${bond.status}`, {
                        defaultValue: t('dashboard.bondStatus.unknown'),
                      })}
                    />
                  </li>
                ))}
              </ul>
            </>
          )}
          <WidgetRefreshButton
            onRefresh={() => {
              void bondsQuery.refetch()
            }}
            isLoading={bondsQuery.isLoading}
            label={t('dashboard.widgets.activeBonds.refreshLabel')}
          />
        </ActionCard>
      ),
    },
    {
      slug: 'recent-activity',
      title: recentActivityTitle,
      visible: showRecentActivity,
      content: (
        <ActionCard title={recentActivityTitle}>
          {activityQuery.isLoading ? (
            <LoadingSkeleton variant="list-row" rows={3} />
          ) : Boolean(activityQuery.error) ? (
            <ErrorState
              title={t('dashboard.widgets.recentActivity.errorTitle')}
              message={t('dashboard.widgets.recentActivity.errorMessage')}
              action={{
                label: t('common.tryAgain'),
                onClick: () => {
                  void activityQuery.refetch()
                },
              }}
            />
          ) : (
            <ActivityTimeline compact items={activityQuery.data} />
          )}
          <WidgetRefreshButton
            onRefresh={() => {
              void activityQuery.refetch()
            }}
            isLoading={activityQuery.isLoading}
            label={t('dashboard.widgets.recentActivity.refreshLabel')}
          />
        </ActionCard>
      ),
    },
    {
      slug: 'shortcuts',
      title: shortcutsTitle,
      visible: showShortcuts,
      content: (
        <ActionCard title={shortcutsTitle}>
          <div className="dashboard__shortcutList">
            {shortcuts.map((shortcut) => (
              <Link className="dashboard__shortcut" key={shortcut.to} to={shortcut.to}>
                <span className="dashboard__shortcutLabel">
                  {t(`dashboard.shortcuts.${shortcut.key}.label`)}
                </span>
                <span className="dashboard__shortcutDescription">
                  {t(`dashboard.shortcuts.${shortcut.key}.description`)}
                </span>
              </Link>
            ))}
          </div>
          <Button type="button" variant="secondary" onClick={() => window.scrollTo({ top: 0 })}>
            {t('dashboard.backToSummary')}
          </Button>
        </ActionCard>
      ),
    },
  ]
  const orderedWidgets = widgets
    .map((widget, defaultPosition) => ({ ...widget, defaultPosition }))
    .filter((widget) => widget.visible)
    .sort((a, b) => {
      const aPinnedPosition = pinned.indexOf(a.slug)
      const bPinnedPosition = pinned.indexOf(b.slug)
      if (aPinnedPosition !== -1 && bPinnedPosition !== -1) {
        return aPinnedPosition - bPinnedPosition
      }
      if (aPinnedPosition !== -1) return -1
      if (bPinnedPosition !== -1) return 1
      return a.defaultPosition - b.defaultPosition
    })

  return (
    <div className={`dashboard${reducedMotion ? ' dashboard--reduced-motion' : ''}`}>
      <header className="dashboard__header">
        <div>
          <h1 className="dashboard__title">{t('dashboard.title')}</h1>
          <p className="dashboard__description">{t('dashboard.description')}</p>
        </div>
        {connected && address && (
          <div className="dashboard__wallet" aria-label={t('dashboard.connectedWallet')}>
            <span className="dashboard__walletLabel">{t('dashboard.wallet')}</span>
            <code className="dashboard__walletAddress">
              {formatAddressForDisplay(address, addressDisplay)}
            </code>
          </div>
        )}
      </header>

      {isConnecting && (
        <section aria-label={t('dashboard.loadingDashboard')}>
          <LoadingSkeleton variant="dashboard" rows={3} />
        </section>
      )}

      {!connected && !isConnecting && (
        <ActionCard title={t('dashboard.connectWalletToView')}>
          <EmptyState
            illustration="trust"
            title={t('dashboard.walletRequired')}
            description={t('dashboard.connectFreighter')}
            action={{
              label: t('dashboard.connectWallet'),
              onClick: connect,
              isLoading: isConnecting,
            }}
          />
        </ActionCard>
      )}

      {connected && !isConnecting && (
        <>
          {showOnboarding && !onboardingCompleted && (
            <section
              className="dashboard__onboarding"
              aria-labelledby="dashboard-tour-title"
              aria-modal="false"
              role="dialog"
              onKeyDown={(e) => e.key === 'Escape' && skipOnboarding()}
            >
              <div className="dashboard__onboardingHeader">
                <div>
                  <p className="dashboard__onboardingEyebrow">{t('dashboard.tour.eyebrow')}</p>
                  <h2
                    id="dashboard-tour-title"
                    className="dashboard__onboardingTitle"
                    tabIndex={-1}
                    ref={tourTitleRef}
                  >
                    {t(`dashboard.onboarding.${currentOnboardingStep.key}.title`)}
                  </h2>
                </div>
                <span className="dashboard__onboardingProgress" role="status" aria-live="polite">
                  {t('dashboard.tour.progress', {
                    current: onboardingStep + 1,
                    total: onboardingSteps.length,
                  })}
                </span>
              </div>
              <p className="dashboard__onboardingDescription">
                {t(`dashboard.onboarding.${currentOnboardingStep.key}.description`)}
              </p>
              <div className="dashboard__onboardingActions">
                <Button type="button" variant="ghost" onClick={skipOnboarding}>
                  {t('dashboard.tour.skip')}
                </Button>
                <div className="dashboard__onboardingActionsRow">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={goBackOnboarding}
                    disabled={onboardingStep === 0}
                  >
                    {t('common.back')}
                  </Button>
                  <Button type="button" onClick={advanceOnboarding}>
                    {onboardingStep >= onboardingSteps.length - 1
                      ? t('dashboard.tour.finish')
                      : t('common.next')}
                  </Button>
                </div>
              </div>
            </section>
          )}

          <div className="dashboard__grid">
            {orderedWidgets.map((widget) => (
              <div className="dashboard__widget" key={widget.slug}>
                {renderWidgetControls(widget.slug, widget.title)}
                <ErrorBoundary
                  resetKey={address}
                  fallback={(_error, reset) => (
                    <WidgetCrashFallback slug={widget.slug} title={widget.title} onRetry={reset} />
                  )}
                  onError={() => ({ widget: widget.slug })}
                >
                  {widget.content}
                </ErrorBoundary>
              </div>
            ))}
          </div>
          <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
            {widgetAnnouncement}
          </div>
        </>
      )}
    </div>
  )
}
