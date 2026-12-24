import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useId } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import './Bond.css'
import Banner from '../components/Banner'
import ConnectGate from '../components/ConnectGate'
import Disclaimer from '../components/Disclaimer'
import { useToast } from '../components/ToastProvider'
import Badge, { type BadgeVariant } from '../components/Badge'
import ActionCard from '../components/ActionCard'
import Button from '../components/Button'
import PageHeader from '../components/PageHeader'
import { EmptyState, ErrorState, LoadingSkeleton } from '../components/states'
import AmountInput from '../components/AmountInput'
import { FormField } from '../components/forms/FormField'
import SegmentedControl from '../components/controls/SegmentedControl'
import Select from '../components/controls/Select'
import ConnectWalletDialog from '../components/ConnectWalletDialog'
import { useSettingsActions } from '../context/SettingsContext'
import { useWallet } from '../context/WalletContext'
import { useSeo } from '../hooks/useSeo'
import { useNetworkMismatch } from '../hooks/useNetworkMismatch'
import { useBonds } from '../hooks/useBonds'
import { useBondMutation } from '../hooks/useBondMutation'
import { useTransactions } from '../hooks/useTransactions'
import {
  bondMutationErrorMessage,
  createPendingBondTransaction,
} from '../lib/bondTransactions'
import {
  applyBondFilters,
  BOND_SORTS,
  BOND_STATUS_FILTERS,
  DEFAULT_BOND_FILTERS,
  parseBondFilters,
  serializeBondFilters,
  type BondFilters,
  type BondStatusFilter,
} from '../lib/bondFilters'
import { formatUsdc } from '../lib/format'
import {
  getPenaltyRate,
  computeWithdrawBreakdown,
  type Bond as BondModel,
} from '../lib/bondPenalty'
import type { Bond } from '../api/types'

const ConfirmDialog = lazy(() => import('../components/ConfirmDialog'))

interface BondItem extends BondModel {
  id: string
  apiStatus: Bond['status']
}

function toBondItem(bond: Bond): BondItem {
  const canBeLocked = bond.status === 'active' || bond.status === 'pending'
  return {
    id: bond.id,
    amountUsdc: Number(bond.amount),
    status:
      canBeLocked && bond.maturesAt && Date.parse(bond.maturesAt) > Date.now()
        ? 'locked'
        : 'active',
    apiStatus: bond.status,
  }
}

function getBadgeVariant(status: Bond['status']): BadgeVariant {
  switch (status) {
    case 'active':
      return 'active'
    case 'pending':
      return 'locked'
    case 'slashed':
      return 'slashed'
    default:
      return 'unknown'
  }
}

function getStatusLabel(status: Bond['status']): string {
  return status.charAt(0).toUpperCase() + status.slice(1)
}

/** Minimum USDC required to create a bond. */
const MIN_BOND_AMOUNT = 10

interface BondRowProps {
  bond: BondItem
  isConnected: boolean
  onWithdraw: (bond: BondItem, event: React.MouseEvent<HTMLButtonElement>) => void
  onConnect: (event: React.MouseEvent<HTMLButtonElement>) => void
}

function BondRow({ bond, isConnected, onWithdraw, onConnect }: BondRowProps) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const panelId = `slash-detail-${bond.id}`
  const penaltyRate = getPenaltyRate(bond.status)
  const hasPenalty = penaltyRate > 0
  const breakdown = useMemo(() => computeWithdrawBreakdown(bond), [bond])

  return (
    <li className="bond__row">
      <div className="bond__rowHeader">
        <div className="bond__amountColumn">
          <span className="bond__amount">{formatUsdc(bond.amountUsdc)}</span>
          <Badge
            variant={getBadgeVariant(bond.apiStatus)}
            label={getStatusLabel(bond.apiStatus)}
          />
        </div>
        <div className="bond__actionRow">
          {hasPenalty && (
            <button
              type="button"
              aria-expanded={open}
              aria-controls={panelId}
              onClick={() => setOpen((v) => !v)}
              className="bond__penaltyToggle"
            >
              {open ? t('bond.hidePenalty') : t('bond.showPenalty')}
            </button>
          )}
          <Button
            type="button"
            variant={hasPenalty ? 'danger' : 'secondary'}
            onClick={isConnected ? (event) => onWithdraw(bond, event) : onConnect}
            aria-haspopup="dialog"
            aria-describedby={panelId}
          >
            {isConnected ? t('bond.withdraw') : t('bond.connectToWithdraw')}
          </Button>
        </div>
      </div>

      {hasPenalty ? (
        <div
          id={panelId}
          role="region"
          aria-label={`Penalty breakdown for bond ${bond.id}`}
          hidden={!open}
          className="bond__penaltyPanel"
          style={{ display: open ? 'grid' : 'none' }}
        >
          <div className="bond__penaltyRow">
            <span>{t('bond.bondAmount')}</span>
            <span>{breakdown.bondAmount}</span>
          </div>
          <div className="bond__penaltyRow">
            <span>{t('bond.penalty', { percent: breakdown.penaltyPercent })}</span>
            <span className="bond__penaltyAmount">−{breakdown.penaltyAmount}</span>
          </div>
          <div className="bond__penaltyRowTotal">
            <span>{t('bond.youReceive')}</span>
            <span>{breakdown.resultingBalance}</span>
          </div>
        </div>
      ) : (
        <p id={panelId} className="bond__noPenaltyNotice">
          {t('bond.noEarlyWithdrawalPenalty')}
        </p>
      )}
    </li>
  )
}

export default function Bond() {
  const { t } = useTranslation()
  useSeo({
    title: 'Bond',
    description:
      'Lock USDC into the Credence contract to build your on-chain economic reputation. Create bonds, track penalties, and manage withdrawals.',
  })

  const navigate = useNavigate()
  const { addToast } = useToast()
  const { isConnected, isConnecting, connect, network: walletNetwork } = useWallet()
  const { withdrawBond } = useBondMutation()
  const { addPendingTransaction } = useTransactions()
  const { setNetwork } = useSettingsActions()
  const networkMismatch = useNetworkMismatch()
  const {
    data: bondData,
    isLoading: isLoadingBonds,
    error: bondsError,
    refetch,
    hasMore,
    loadMore,
    isLoadingMore,
    loadMoreError,
    droppedCount,
  } = useBonds()
  const [searchParams, setSearchParams] = useSearchParams()
  const filters = useMemo(() => parseBondFilters(searchParams), [searchParams])
  const updateFilters = useCallback(
    (patch: Partial<BondFilters>) => {
      setSearchParams((current) =>
        serializeBondFilters({ ...parseBondFilters(current), ...patch }, current)
      )
    },
    [setSearchParams]
  )
  const [withdrawTarget, setWithdrawTarget] = useState<BondItem | null>(null)
  const withdrawTriggerRef = useRef<HTMLElement | null>(null)
  const [connectModalOpen, setConnectModalOpen] = useState(false)
  const connectTriggerRef = useRef<HTMLElement | null>(null)
  const mismatchBannerId = 'bond-network-mismatch'

  const [bondAmount, setBondAmount] = useState('')
  const [bondAmountError, setBondAmountError] = useState('')
  const [isPendingWithdraw, setIsPendingWithdraw] = useState(false)
  const [txStatus, setTxStatus] = useState('')
  const txStatusId = useId()

  const bonds = useMemo(() => bondData.map(toBondItem), [bondData])
  const visibleBonds = useMemo(
    () => applyBondFilters(bondData, filters).map(toBondItem),
    [bondData, filters]
  )

  // "Load more" disappears with the last page; keep keyboard focus in the list.
  const listCountRef = useRef<HTMLParagraphElement>(null)
  const wasLoadingMoreRef = useRef(false)
  useEffect(() => {
    if (wasLoadingMoreRef.current && !isLoadingMore && !hasMore) listCountRef.current?.focus()
    wasLoadingMoreRef.current = isLoadingMore
  }, [isLoadingMore, hasMore])

  const handleCreateBond = useCallback(() => {
    if (!isConnected) {
      connect()
      return
    }
    navigate('/bond/new', { state: { amount: bondAmount } })
  }, [isConnected, connect, navigate, bondAmount])

  const withdrawBreakdown = useMemo(
    () => (withdrawTarget ? computeWithdrawBreakdown(withdrawTarget) : null),
    [withdrawTarget]
  )

  const requestWithdraw = useCallback(
    (bond: BondItem, event: React.MouseEvent<HTMLButtonElement>) => {
      withdrawTriggerRef.current = event.currentTarget
      setWithdrawTarget(bond)
    },
    []
  )

  const cancelWithdraw = useCallback(() => {
    setWithdrawTarget(null)
  }, [])

  const confirmWithdraw = useCallback(async () => {
    if (!withdrawTarget || !withdrawBreakdown) return
    if (isPendingWithdraw) return

    setIsPendingWithdraw(true)
    setTxStatus(t('bond.txSubmitting', { defaultValue: 'Submitting transaction…' }))

    try {
      const result = await withdrawBond({
        bondId: withdrawTarget.id,
        expectedAmount: withdrawTarget.amountUsdc,
      })
      if (!result.ok) throw new Error(bondMutationErrorMessage(result))

      const transactionHash = result.data.transactionHash
      addPendingTransaction(
        createPendingBondTransaction('withdraw', transactionHash, withdrawTarget.amountUsdc)
      )
      await refetch()

      const { penaltyUsdc } = withdrawBreakdown
      const toastOptions = { txHash: transactionHash, network: walletNetwork ?? 'public' }
      if (penaltyUsdc > 0) {
        addToast(
          'warning',
          `Bond withdrawn. ${formatUsdc(penaltyUsdc)} was slashed per early withdrawal policy.`,
          toastOptions
        )
      } else {
        addToast('success', 'Bond withdrawn successfully.', toastOptions)
      }
      setTxStatus('')
      setWithdrawTarget(null)
    } catch (error) {
      setTxStatus('')
      throw error
    } finally {
      setIsPendingWithdraw(false)
    }
  }, [
    withdrawTarget,
    withdrawBreakdown,
    withdrawBond,
    addPendingTransaction,
    addToast,
    isPendingWithdraw,
    walletNetwork,
    refetch,
    t,
  ])

  const slashExposureBond = useMemo(() => bonds.find((b) => getPenaltyRate(b.status) > 0), [bonds])

  const slashBannerBreakdown = useMemo(
    () => (slashExposureBond ? computeWithdrawBreakdown(slashExposureBond) : null),
    [slashExposureBond]
  )

  return (
    <div className="bond__container">
      {/* aria-live region announces async transaction progress to assistive tech */}
      <div id={txStatusId} role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {txStatus}
      </div>

      <PageHeader title={t('bond.title')} description={t('bond.description')} />

      <Banner severity="info">{t('bond.infoBanner')}</Banner>

      {!isConnected && (
        <Banner
          severity="warn"
          title="Connect wallet required"
          action={{ label: 'Connect wallet', onClick: () => setConnectModalOpen(true) }}
        >
          {t('bond.connectRequiredDescription')}
        </Banner>
      )}

      {networkMismatch.mismatch && (
        <Banner
          severity="warn"
          title={t('bond.networkMismatch')}
          action={{
            label: t('bond.switchNetwork', { network: networkMismatch.actual }),
            onClick: () => setNetwork(walletNetwork === 'test' ? 'test' : 'public'),
          }}
        >
          <span id={mismatchBannerId}>
            {t('bond.networkMismatchDescription', {
              expected: networkMismatch.expected,
              actual: networkMismatch.actual,
            })}
          </span>
        </Banner>
      )}

      {slashBannerBreakdown && slashExposureBond && (
        <Banner severity="warn" title={t('bond.slashExposure')}>
          {t('bond.slashExposureDescription', {
            amount: formatUsdc(slashExposureBond.amountUsdc),
            status: slashExposureBond.status === 'locked' ? 'locked' : 'in grace period',
            penaltyAmount: slashBannerBreakdown.penaltyAmount,
            percent: slashBannerBreakdown.penaltyPercent,
            result: slashBannerBreakdown.resultingBalance,
          })}
        </Banner>
      )}

      <div className="bond__cardGrid">
        <ConnectGate
          title={t('bond.createNewBond')}
          description={t('bond.connectToCreateBond')}
          hideWhenDisconnected={false}
        >
          <ActionCard title={t('bond.createNewBond')}>
            <p className="bond__cardDescription">{t('bond.createBondDescription')}</p>

            <FormField
              id="bond-amount-quick"
              label={t('bond.amount')}
              hint={t('bond.minimumAmount', { amount: MIN_BOND_AMOUNT })}
              error={bondAmountError}
            >
              <AmountInput
                value={bondAmount}
                onChange={(next) => {
                  setBondAmount(next)
                  if (bondAmountError) setBondAmountError('')
                }}
                balance={0}
                min={MIN_BOND_AMOUNT}
                presets={[100, 500, 1000]}
                currencyLabel="USDC"
                disabled={!isConnected || networkMismatch.mismatch}
                aria-describedby={networkMismatch.mismatch ? mismatchBannerId : undefined}
              />
            </FormField>

            <Button
              type="button"
              onClick={handleCreateBond}
              fullWidth
              disabled={!isConnected || networkMismatch.mismatch || (!isConnected && isConnecting)}
              isLoading={!isConnected && isConnecting}
              aria-controls={txStatusId}
              aria-describedby={
                [networkMismatch.mismatch ? mismatchBannerId : null]
                  .filter(Boolean)
                  .join(' ') || undefined
              }
              aria-haspopup={!isConnected ? 'dialog' : undefined}
            >
              {isConnected ? t('bond.createBond') : t('bond.connectToContinue')}
            </Button>
          </ActionCard>
        </ConnectGate>

        <ConnectGate
          title={t('bond.manageBonds')}
          description={t('bond.connectToManageBonds')}
          hideWhenDisconnected={true}
        >
          <ActionCard title={t('bond.activeBonds')}>
            {isLoadingBonds ? (
              <LoadingSkeleton variant="bond-row" rows={3} />
            ) : bondsError ? (
              <ErrorState
                type="backend"
                title={t('bond.unableToLoad')}
                action={{ label: t('bond.tryAgain'), onClick: () => void refetch() }}
              />
            ) : bonds.length === 0 && !hasMore && droppedCount === 0 ? (
              <EmptyState
                illustration="bond"
                title={t('bond.noActiveBonds')}
                description={t('bond.noActiveBondsDescription')}
                action={{
                  label: t('bond.createFirstBond'),
                  onClick: handleCreateBond,
                }}
              />
            ) : (
              <div className="bond__list">
                <div className="bond__listControls">
                  <SegmentedControl
                    ariaLabel={t('bond.list.sortLabel')}
                    value={filters.sort}
                    onChange={(sort) => updateFilters({ sort })}
                    options={BOND_SORTS.map((value) => ({
                      value,
                      label: t(`bond.list.sort.${value}`),
                    }))}
                  />
                  <Select
                    id="bond-status-filter"
                    ariaLabel={t('bond.list.statusLabel')}
                    value={filters.status}
                    onChange={(value) => updateFilters({ status: value as BondStatusFilter })}
                    options={BOND_STATUS_FILTERS.map((value) => ({
                      value,
                      label: t(`bond.list.status.${value}`),
                    }))}
                  />
                </div>

                {droppedCount > 0 && (
                  <Banner severity="warn">{t('bond.list.dropped', { count: droppedCount })}</Banner>
                )}

                <p
                  ref={listCountRef}
                  tabIndex={-1}
                  role="status"
                  aria-live="polite"
                  className="bond__listCount"
                >
                  {t(hasMore ? 'bond.list.countMore' : 'bond.list.count', {
                    shown: visibleBonds.length,
                    total: bonds.length,
                  })}
                </p>

                {visibleBonds.length === 0 ? (
                  <EmptyState
                    illustration="bond"
                    title={t(`bond.list.empty.${filters.status}`)}
                    description={t(
                      hasMore ? 'bond.list.emptyMoreDescription' : 'bond.list.emptyDescription'
                    )}
                    action={
                      filters.status === DEFAULT_BOND_FILTERS.status
                        ? undefined
                        : {
                            label: t('bond.list.clearFilter'),
                            onClick: () => updateFilters({ status: DEFAULT_BOND_FILTERS.status }),
                            variant: 'secondary',
                          }
                    }
                  />
                ) : (
                  <ul className="bond__listContainer">
                    {visibleBonds.map((bond) => (
                      <BondRow
                        key={bond.id}
                        bond={bond}
                        isConnected={isConnected}
                        onWithdraw={requestWithdraw}
                        onConnect={(event) => {
                          connectTriggerRef.current = event.currentTarget
                          setConnectModalOpen(true)
                        }}
                      />
                    ))}
                  </ul>
                )}

                {loadMoreError && (
                  <p role="alert" className="bond__loadMoreError">
                    {t('bond.list.loadMoreError')}
                  </p>
                )}
                {hasMore && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => void loadMore()}
                    isLoading={isLoadingMore}
                    loadingText={t('bond.list.loadingMore')}
                  >
                    {t('bond.list.loadMore')}
                  </Button>
                )}
              </div>
            )}
          </ActionCard>
        </ConnectGate>
      </div>

      {withdrawTarget && withdrawBreakdown && (
        <Suspense fallback={null}>
          <ConfirmDialog
            open
            title={t('bond.confirmWithdrawal')}
            subtitle={t('bond.withdrawalSubtitle', {
              id: withdrawTarget.id,
              amount: formatUsdc(withdrawTarget.amountUsdc),
            })}
            breakdown={withdrawBreakdown}
            onConfirm={confirmWithdraw}
            onCancel={cancelWithdraw}
            returnFocusRef={withdrawTriggerRef}
            isSubmitting={isPendingWithdraw}
          />
        </Suspense>
      )}

      <ConnectWalletDialog
        open={connectModalOpen}
        onClose={() => setConnectModalOpen(false)}
        returnFocusRef={connectTriggerRef}
      />

      <Disclaimer context="Bonding USDC locks funds in a non-custodial smart contract. Slashing conditions apply." />
    </div>
  )
}
