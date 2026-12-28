/**
 * @file CreateBondPage.tsx
 * @description Full-page wrapper for the four-step bond-creation wizard.
 * Mounted at `/bond/new` via App.tsx. On completion or cancel the user is
 * returned to the Bond page at `/bond`.
 */

import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import CreateBondFlow, { type CreateBondSubmission } from '../components/CreateBondFlow'
import PageHeader from '../components/PageHeader'
import SmartBackButton from '../components/navigation/SmartBackButton'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useBondMutation } from '../hooks/useBondMutation'
import { useBonds } from '../hooks/useBonds'
import { useTransactions } from '../hooks/useTransactions'
import {
  bondMutationErrorMessage,
  createPendingBondTransaction,
} from '../lib/bondTransactions'
import './CreateBondPage.css'

interface CreateBondLocationState {
  amount?: string
}

export default function CreateBondPage() {
  useDocumentTitle('Create Bond')
  const navigate = useNavigate()
  const location = useLocation()
  const initialAmount = (location.state as CreateBondLocationState | null)?.amount
  const { createBond } = useBondMutation()
  const { addPendingTransaction } = useTransactions()
  const { refetch: refetchBonds } = useBonds({ enabled: false })
  const [completedHash, setCompletedHash] = useState<string | null>(null)
  const goToBond = () => navigate('/bond')

  useEffect(() => {
    if (completedHash) navigate('/bond')
  }, [completedHash, navigate])

  const handleComplete = async ({ amountUsdc, durationDays }: CreateBondSubmission) => {
    const result = await createBond({ amountUsdc, durationDays })
    if (!result.ok) throw new Error(bondMutationErrorMessage(result))

    const transactionHash = result.data.transactionHash
    addPendingTransaction(createPendingBondTransaction('bond', transactionHash, amountUsdc))
    void refetchBonds()
    setCompletedHash(transactionHash)
    return { transactionHash }
  }

  return (
    <div className="createBondPage">
      <nav className="createBondPage__nav" aria-label="Bond creation navigation">
        <SmartBackButton label="Back to Bond" fallback="/bond" variant="secondary" />
      </nav>

      <PageHeader
        title="Create Bond"
        description="Lock USDC in four guided steps: choose an amount, set a lock duration, review slash terms, and confirm."
      />

      <CreateBondFlow
        onComplete={handleComplete}
        onCancel={goToBond}
        initialAmount={initialAmount}
      />
    </div>
  )
}
