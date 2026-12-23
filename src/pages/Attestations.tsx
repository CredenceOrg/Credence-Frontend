import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import AttestationDetailDrawer from '../components/AttestationDetailDrawer'
import AttestationForm from '../components/AttestationForm'
import ActivityTimeline from '../components/ActivityTimeline'
import Button from '../components/Button'
import Select from '../components/controls/Select'
import { EmptyState, ErrorState, LoadingSkeleton } from '../components/states'
import { useToast } from '../components/ToastProvider'
import type { ActivityItem, AttestationPayload } from '../events'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import {
  createAttestationIdempotencyKey,
  useAttestations,
} from '../hooks/useAttestations'
import './Attestations.css'

export function formatTimestamp(date: Date = new Date()): string {
  return (
    date.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'UTC',
    }) + ' UTC'
  )
}

export default function Attestations() {
  const { t } = useTranslation()
  const { addToast } = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  const returnFocusRef = useRef<HTMLElement | null>(null)
  useDocumentTitle(t('attestations.title', 'Attestations'))

  const {
    items,
    isLoading,
    isLoadingMore,
    hasMore,
    error,
    isSubmitting,
    refetch,
    loadMore,
    submitAttestation,
  } = useAttestations()
  const [filterTone, setFilterTone] = useState<string>('all')

  const selectedId = searchParams.get('attestation')
  const selectedItem = selectedId ? (items.find((item) => item.id === selectedId) ?? null) : null
  const isUnknownId = Boolean(selectedId && !isLoading && !error && !selectedItem)

  const handleSelectItem = (item: ActivityItem) => {
    returnFocusRef.current = document.getElementById(`trigger-${item.id}`)
    const next = new URLSearchParams(searchParams)
    next.set('attestation', item.id)
    setSearchParams(next)
  }

  const handleCloseDrawer = () => {
    const next = new URLSearchParams(searchParams)
    next.delete('attestation')
    setSearchParams(next, { replace: true })
  }

  const handleSubmitSuccess = async (payload: AttestationPayload) => {
    const idempotencyKey = createAttestationIdempotencyKey()
    try {
      await submitAttestation(payload, { idempotencyKey })
    } catch (err) {
      addToast(
        'danger',
        err instanceof Error && err.message
          ? err.message
          : t('attestations.submitError', 'Failed to submit attestation. Please try again.')
      )
      throw err
    }
  }

  const filteredItems = items.filter((item) => {
    if (filterTone === 'all') return true
    return item.tone === filterTone
  })

  const filterOptions = [
    { value: 'all', label: t('attestations.filter.all') },
    { value: 'success', label: t('attestations.filter.success') },
    { value: 'warning', label: t('attestations.filter.warning') },
    { value: 'info', label: t('attestations.filter.info') },
  ]

  const renderTimelineContent = () => {
    if (isLoading && items.length === 0) {
      return <LoadingSkeleton variant="dashboard" rows={3} />
    }

    if (error && items.length === 0) {
      return (
        <ErrorState
          type="backend"
          message={error.message}
          action={{
            label: t('common.retry', 'Try again'),
            onClick: () => {
              void refetch()
            },
          }}
        />
      )
    }

    if (items.length === 0) {
      return (
        <EmptyState
          illustration="attestation"
          title={t('attestations.noData.title', 'No attestations yet')}
          description={t(
            'attestations.noData.description',
            'Submit your first attestation to start building your trust history.'
          )}
        />
      )
    }

    if (filteredItems.length === 0) {
      return (
        <EmptyState
          illustration="attestation"
          title={t('attestations.filterEmpty.title', 'No attestations match this status')}
          description={t(
            'attestations.filterEmpty.description',
            'Try viewing all attestations to see recent activity.'
          )}
          action={{
            label: t('attestations.filterEmpty.action', 'View all attestations'),
            onClick: () => setFilterTone('all'),
          }}
        />
      )
    }

    return (
      <>
        <ActivityTimeline items={filteredItems} onSelect={handleSelectItem} />
        {hasMore && (
          <div className="attestationsPage__loadMore">
            <Button
              variant="secondary"
              onClick={() => {
                void loadMore()
              }}
              disabled={isLoadingMore}
            >
              {isLoadingMore
                ? t('attestations.loadingOlder', 'Loading older…')
                : t('attestations.loadOlder', 'Load older')}
            </Button>
          </div>
        )}
      </>
    )
  }

  return (
    <div className="attestationsPage">
      <header>
        <h1>{t('attestations.title')}</h1>
        <p className="attestationsPage__description">
          {t('attestations.description')}
        </p>
      </header>

      <div className="attestationsPage__columns">
        <section aria-labelledby="form-heading">
          <h2 id="form-heading" className="sr-only">
            {t('attestations.submitForm')}
          </h2>
          <AttestationForm onSubmitSuccess={handleSubmitSuccess} disabled={isSubmitting} />
        </section>

        <section aria-labelledby="timeline-heading">
          <div className="attestationsPage__filterRow">
            <div className="attestationsPage__filterSelect">
              <Select
                id="attestation-filter"
                ariaLabel={t('attestations.filterLabel')}
                value={filterTone}
                onChange={setFilterTone}
                options={filterOptions}
              />
            </div>
          </div>
          {isUnknownId && (
            <div className="attestationsPage__notice" role="status">
              {t('attestations.unknownId', 'Attestation "{{id}}" could not be found.', {
                id: selectedId,
              })}
            </div>
          )}
          {renderTimelineContent()}
        </section>
      </div>

      <AttestationDetailDrawer
        open={Boolean(selectedItem)}
        item={selectedItem}
        onClose={handleCloseDrawer}
        returnFocusRef={returnFocusRef}
        labels={{
          closeAria: t('attestations.drawer.closeAria', 'Close attestation details'),
          closeText: t('attestations.drawer.closeText', 'Close'),
          validator: t('attestations.drawer.validator', 'Validator'),
          transaction: t('attestations.drawer.transaction', 'Transaction'),
          rule: t('attestations.drawer.rule', 'Rule'),
          windowOrNote: t('attestations.drawer.windowOrNote', 'Window / Note'),
          evidence: t('attestations.drawer.evidence', 'Evidence'),
          timestamp: t('attestations.drawer.timestamp', 'Timestamp'),
          viewOnExplorer: t('attestations.drawer.viewOnExplorer', 'View on explorer'),
          emptyTitle: t('attestations.drawer.emptyTitle', 'No attestation selected'),
        }}
      />
    </div>
  )
}
