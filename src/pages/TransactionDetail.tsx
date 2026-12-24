import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { Transaction } from '../api/types'
import { listTransactions } from '../api/operations'
import AmountDisplay from '../components/AmountDisplay'
import CopyableHash from '../components/CopyableHash'
import StatusBadge, { type StatusBadgeVariant } from '../components/StatusBadge'
import { ErrorState, LoadingSkeleton } from '../components/states'
import { useSettings } from '../context/SettingsContext'
import { useWallet } from '../context/WalletContext'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { getExplorerTxUrl } from '../lib/explorer'
import {
  getTransactionDetail,
  HorizonError,
  type HorizonTransactionDetail,
} from '../lib/horizon'
import { readPendingTransactions } from '../lib/pendingTransactionsStorage'
import { truncateAddress } from '../lib/stellar'
import './TransactionDetail.css'

const API_TO_BADGE: Record<Transaction['status'], StatusBadgeVariant> = {
  pending: 'pending',
  confirmed: 'completed',
  failed: 'failed',
}

function getMismatchState(
  apiTx: Transaction | null,
  horizon: HorizonTransactionDetail | null
): { hasMismatch: boolean; horizonLabelKey: 'succeeded' | 'failed' | 'pending' } | null {
  if (!horizon) return null

  const horizonLabelKey =
    horizon.status === 'notFound'
      ? 'pending'
      : horizon.successful
        ? 'succeeded'
        : 'failed'

  if (!apiTx) {
    return { hasMismatch: false, horizonLabelKey }
  }

  const mismatch =
    (apiTx.status === 'confirmed' &&
      (horizon.status === 'notFound' || !horizon.successful)) ||
    (apiTx.status === 'failed' &&
      horizon.status === 'found' &&
      horizon.successful) ||
    (apiTx.status === 'pending' && horizon.status === 'found')

  return { hasMismatch: mismatch, horizonLabelKey }
}

export default function TransactionDetail() {
  const { hash = '' } = useParams<{ hash: string }>()
  const { t } = useTranslation()
  const { network: settingsNetwork } = useSettings()
  const { address: walletAddress, network: walletNetwork } = useWallet()
  const activeNetwork = walletNetwork ?? settingsNetwork

  const decodedHash = useMemo(() => {
    try {
      return decodeURIComponent(hash)
    } catch {
      return hash
    }
  }, [hash])

  useDocumentTitle(
    decodedHash
      ? t('transactions.detail.pageTitle', { hash: truncateAddress(decodedHash) })
      : t('transactions.detail.title')
  )

  const cachedPendingTx = useMemo(() => {
    if (!walletAddress) return null
    const pending = readPendingTransactions(activeNetwork, walletAddress)
    return pending.find((item) => item.hash === decodedHash) ?? null
  }, [activeNetwork, decodedHash, walletAddress])

  const [fetchedApiTx, setFetchedApiTx] = useState<Transaction | null>(null)
  const [horizonDetail, setHorizonDetail] = useState<HorizonTransactionDetail | null>(null)
  const [loading, setLoading] = useState(() => Boolean(decodedHash))
  const [error, setError] = useState<HorizonError | null>(() =>
    decodedHash ? null : new HorizonError(400, 'Transaction hash is required.')
  )
  const [reloadNonce, setReloadNonce] = useState(0)

  const apiTx = fetchedApiTx ?? cachedPendingTx

  const loadData = useCallback(() => {
    setLoading(true)
    setError(null)
    setReloadNonce((n) => n + 1)
  }, [])

  useEffect(() => {
    if (!decodedHash) {
      return
    }

    const controller = new AbortController()

    const fetchHorizonPromise = getTransactionDetail(
      decodedHash,
      activeNetwork,
      controller.signal
    )
      .then((detail) => {
        if (!controller.signal.aborted) {
          setHorizonDetail(detail)
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        if (
          typeof err === 'object' &&
          err !== null &&
          'name' in err &&
          (err as { name?: unknown }).name === 'AbortError'
        ) {
          return
        }
        if (err instanceof HorizonError) {
          setError(err)
        } else {
          setError(
            new HorizonError(
              0,
              err instanceof Error ? err.message : 'Unable to load transaction from Horizon.'
            )
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      })

    listTransactions({ limit: 50 }, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return
        const match = res.items.find((item) => item.hash === decodedHash) ?? null
        if (match) setFetchedApiTx(match)
      })
      .catch(() => {
        // API lookup is supplemental; Horizon detail remains authoritative.
      })

    void fetchHorizonPromise

    return () => {
      controller.abort()
    }
  }, [activeNetwork, decodedHash, reloadNonce])

  const mismatchInfo = getMismatchState(apiTx, horizonDetail)

  const badgeVariant: StatusBadgeVariant = horizonDetail
    ? horizonDetail.status === 'notFound'
      ? 'pending'
      : horizonDetail.successful
        ? 'completed'
        : 'failed'
    : apiTx
      ? API_TO_BADGE[apiTx.status]
      : 'pending'

  return (
    <div className="tx-detail">
      <header className="tx-detail__header">
        <Link to="/transactions" className="tx-detail__back-link">
          &larr; {t('transactions.detail.backToTransactions')}
        </Link>
        <div className="tx-detail__title-row">
          <h1 className="tx-detail__title">{t('transactions.detail.title')}</h1>
          <div className="tx-detail__actions">
            <StatusBadge variant={badgeVariant} />
            {decodedHash && (
              <a
                href={getExplorerTxUrl(activeNetwork, decodedHash)}
                target="_blank"
                rel="noopener noreferrer"
                className="tx-detail__explorer-link"
              >
                {t('transactions.detail.viewOnExplorer')}
              </a>
            )}
          </div>
        </div>
        {decodedHash && <CopyableHash hash={decodedHash} kind="tx" truncate={false} />}
      </header>

      {loading && (
        <div aria-busy="true" aria-label={t('transactions.detail.loading')}>
          <LoadingSkeleton variant="card" rows={4} />
        </div>
      )}

      {!loading && error && (
        <ErrorState
          type={error.status === 0 ? 'network' : error.status >= 500 ? 'backend' : 'generic'}
          title={t('transactions.detail.unableToLoad')}
          message={error.message}
          action={{ label: t('transactions.detail.tryAgain'), onClick: loadData }}
        />
      )}

      {!loading && !error && mismatchInfo?.hasMismatch && apiTx && (
        <section
          className="tx-detail__banner tx-detail__banner--warning"
          role="alert"
          aria-live="polite"
        >
          <h2 className="tx-detail__banner-title">{t('transactions.detail.mismatchTitle')}</h2>
          <p className="tx-detail__banner-body">
            {t('transactions.detail.mismatchDescription', {
              apiStatus: apiTx.status,
              horizonStatus: t(
                `transactions.detail.horizonStatusValues.${mismatchInfo.horizonLabelKey}`
              ),
            })}
          </p>
        </section>
      )}

      {!loading && !error && horizonDetail?.status === 'notFound' && (
        <section className="tx-detail__banner tx-detail__banner--pending" role="status">
          <h2 className="tx-detail__banner-title">{t('transactions.detail.pendingTitle')}</h2>
          <p className="tx-detail__banner-body">{t('transactions.detail.pendingDescription')}</p>
        </section>
      )}

      {!loading && !error && (
        <div className="tx-detail__grid">
          {horizonDetail?.status === 'found' && (
            <section className="tx-detail__card" aria-labelledby="tx-horizon-heading">
              <h2 id="tx-horizon-heading" className="tx-detail__section-title">
                {t('transactions.detail.horizonSummaryTitle')}
              </h2>
              <dl className="tx-detail__dl">
                <div className="tx-detail__row">
                  <dt>{t('transactions.detail.fields.horizonStatus')}</dt>
                  <dd>
                    {horizonDetail.successful
                      ? t('transactions.detail.horizonStatusValues.succeeded')
                      : t('transactions.detail.horizonStatusValues.failed')}
                  </dd>
                </div>
                <div className="tx-detail__row">
                  <dt>{t('transactions.detail.fields.ledger')}</dt>
                  <dd>{horizonDetail.ledger}</dd>
                </div>
                <div className="tx-detail__row">
                  <dt>{t('transactions.detail.fields.closeTime')}</dt>
                  <dd>
                    <time dateTime={horizonDetail.createdAt}>
                      {new Date(horizonDetail.createdAt).toLocaleString()}
                    </time>
                  </dd>
                </div>
                <div className="tx-detail__row">
                  <dt>{t('transactions.detail.fields.feeCharged')}</dt>
                  <dd>{horizonDetail.feeCharged} stroops</dd>
                </div>
                <div className="tx-detail__row">
                  <dt>{t('transactions.detail.fields.sourceAccount')}</dt>
                  <dd>
                    <CopyableHash
                      hash={horizonDetail.sourceAccount}
                      kind="address"
                      showExplorerLink={false}
                    />
                  </dd>
                </div>
                <div className="tx-detail__row">
                  <dt>{t('transactions.detail.fields.memo')}</dt>
                  <dd>
                    {horizonDetail.memo
                      ? `${horizonDetail.memo} (${horizonDetail.memoType})`
                      : `${t('transactions.detail.fields.noMemo')} (${horizonDetail.memoType})`}
                  </dd>
                </div>
              </dl>
            </section>
          )}

          {apiTx && (
            <section className="tx-detail__card" aria-labelledby="tx-api-heading">
              <h2 id="tx-api-heading" className="tx-detail__section-title">
                {t('transactions.detail.apiSummaryTitle')}
              </h2>
              <dl className="tx-detail__dl">
                <div className="tx-detail__row">
                  <dt>{t('transactions.detail.fields.apiStatus')}</dt>
                  <dd>{apiTx.status}</dd>
                </div>
                <div className="tx-detail__row">
                  <dt>{t('transactions.detail.fields.type')}</dt>
                  <dd>{apiTx.type}</dd>
                </div>
                {apiTx.amountUsdc != null && (
                  <div className="tx-detail__row">
                    <dt>{t('transactions.detail.fields.amount')}</dt>
                    <dd>
                      <AmountDisplay amount={apiTx.amountUsdc} showCopyButton={false} />
                    </dd>
                  </div>
                )}
                <div className="tx-detail__row">
                  <dt>{t('transactions.detail.fields.recordedAt')}</dt>
                  <dd>
                    <time dateTime={apiTx.timestamp}>
                      {new Date(apiTx.timestamp).toLocaleString()}
                    </time>
                  </dd>
                </div>
              </dl>
            </section>
          )}
        </div>
      )}

      {!loading && !error && horizonDetail?.status === 'found' && (
        <section className="tx-detail__card" aria-labelledby="tx-ops-heading">
          <h2 id="tx-ops-heading" className="tx-detail__section-title">
            {t('transactions.detail.operationsTitle', {
              count: horizonDetail.operations.length,
            })}
          </h2>
          {horizonDetail.operations.length === 0 ? (
            <p className="tx-detail__banner-body">{t('transactions.detail.noOperations')}</p>
          ) : (
            <ol className="tx-detail__ops">
              {horizonDetail.operations.map((op) => (
                <li key={op.id} className="tx-detail__op">
                  <div className="tx-detail__op-header">
                    <span className="tx-detail__op-type">{op.type}</span>
                    <span className="tx-detail__op-id">#{op.id}</span>
                  </div>
                  <div className="tx-detail__op-meta">
                    {op.from && (
                      <span>
                        {t('transactions.detail.fields.operationFrom')}: {truncateAddress(op.from)}
                      </span>
                    )}
                    {op.to && (
                      <span>
                        {t('transactions.detail.fields.operationTo')}: {truncateAddress(op.to)}
                      </span>
                    )}
                    {(op.amount || op.startingBalance) && (
                      <span>
                        {t('transactions.detail.fields.operationAmount')}:{' '}
                        {op.amount ?? op.startingBalance}{' '}
                        {op.assetCode ?? (op.assetType === 'native' ? 'XLM' : '')}
                      </span>
                    )}
                    {!op.from && op.sourceAccount && (
                      <span>
                        {t('transactions.detail.fields.operationSource')}:{' '}
                        {truncateAddress(op.sourceAccount)}
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
    </div>
  )
}
