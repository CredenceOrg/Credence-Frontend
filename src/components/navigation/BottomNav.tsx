import { NavLink } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { PrefetchNavLink } from '../PrefetchNavLink'
import { PRIMARY_NAV_LINKS } from '../../config/navLinks'
import { PRELOADS_BY_PATH } from '../../config/routes'
import { useWallet } from '../../context/WalletContext'
import LockIcon from '../icons/LockIcon'
import { isWalletRequired } from './navLinkState'
import './BottomNav.css'

/**
 * Fixed bottom navigation bar showing the 5 primary routes.
 * Visible on viewports ≤ BREAKPOINTS.MD (768 px); hidden at wider widths via CSS.
 *
 * Uses PrefetchNavLink (wrapping React Router NavLink) which preloads route chunks
 * on hover/focus/touch and automatically sets aria-current="page" on the active route.
 */
export default function BottomNav() {
  const { t } = useTranslation()
  const { isConnected } = useWallet()

  return (
    <nav className="bottomNav" aria-label={t('nav.bottomNavigation')}>
      <ul className="bottomNav-list">
        {PRIMARY_NAV_LINKS.map(({ to, labelKey }) => {
          const preload = PRELOADS_BY_PATH[to]
          const label = t(labelKey)
          const showLock = !isConnected && isWalletRequired(to)
          const requiresWalletText = t('nav.requiresWallet')
          const title = showLock ? `${label} ${requiresWalletText}` : undefined
          const tabClassName = ({ isActive }: { isActive: boolean }) =>
            isActive ? 'bottomNav-tab bottomNav-tab--active' : 'bottomNav-tab'
          const content = (
            <span className="bottomNav-label">
              {label}
              {showLock && (
                <>
                  <LockIcon
                    width={10}
                    height={10}
                    className="bottomNav-lockIcon"
                    aria-hidden="true"
                  />
                  <span className="sr-only"> {requiresWalletText}</span>
                </>
              )}
            </span>
          )

          return (
            <li key={to} className="bottomNav-item">
              {preload ? (
                <PrefetchNavLink
                  to={to}
                  end={to === '/'}
                  preload={preload}
                  title={title}
                  className={tabClassName}
                >
                  {content}
                </PrefetchNavLink>
              ) : (
                <NavLink to={to} end={to === '/'} title={title} className={tabClassName}>
                  {content}
                </NavLink>
              )}
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
