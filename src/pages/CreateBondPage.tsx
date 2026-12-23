/**
 * @file CreateBondPage.tsx
 * @description Full-page wrapper for the four-step bond-creation wizard.
 * Mounted at `/bond/new` via App.tsx. On completion or cancel the user is
 * returned to the Bond page at `/bond`.
 */

import { useNavigate } from 'react-router-dom'
import CreateBondFlow from '../components/CreateBondFlow'
import PageHeader from '../components/PageHeader'
import SmartBackButton from '../components/navigation/SmartBackButton'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import './CreateBondPage.css'

export default function CreateBondPage() {
  useDocumentTitle('Create Bond')
  const navigate = useNavigate()
  const goToBond = () => navigate('/bond')

  return (
    <div className="createBondPage">
      <nav className="createBondPage__nav" aria-label="Bond creation navigation">
        <SmartBackButton label="Back to Bond" fallback="/bond" variant="secondary" />
      </nav>

      <PageHeader
        title="Create Bond"
        description="Lock USDC in four guided steps: choose an amount, set a lock duration, review slash terms, and confirm."
      />

      <CreateBondFlow onComplete={goToBond} onCancel={goToBond} />
    </div>
  )
}
