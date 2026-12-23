import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useSettings } from '../context/SettingsContext'
import { useNetworkMismatch } from '../hooks/useNetworkMismatch'
import { getNetworkLabel } from '../lib/networkLabels'
import './NetworkIndicator.css'

export default function NetworkIndicator() {
  const { network } = useSettings()
  const { mismatch, expected, actual } = useNetworkMismatch()
  const { t } = useTranslation()

  const normalizedNetwork = network === 'test' ? 'test' : 'public'
  const networkLabel = expected || getNetworkLabel(normalizedNetwork)

  if (mismatch) {
    const mismatchLabel = t('networkIndicator.mismatch', { actual, expected: networkLabel })
    const fixLabel = t('networkIndicator.fix')

    return (
      <div className="networkIndicator networkIndicator--mismatch" role="status">
        <Link
          to="/settings#network-heading"
          className="networkIndicator__pill"
          aria-label={`${mismatchLabel}. ${fixLabel}`}
        >
          {mismatchLabel}
        </Link>
      </div>
    )
  }

  const stateModifier =
    normalizedNetwork === 'test' ? 'networkIndicator--testnet' : 'networkIndicator--mainnet'

  return (
    <div
      className={`networkIndicator ${stateModifier}`}
      role="status"
      aria-label={t('networkIndicator.active', { network: networkLabel })}
    >
      <span className="networkIndicator__pill">{networkLabel}</span>
    </div>
  )
}
