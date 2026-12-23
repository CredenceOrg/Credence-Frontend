import { NavLink } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { PrefetchNavLink } from '../PrefetchNavLink'
import { PRIMARY_NAV_LINKS } from '../../config/navLinks'
import { PRELOADS_BY_PATH } from '../../config/routes'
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

  return (
    <nav className="bottomNav" aria-label={t('nav.bottomNavigation')}>
      <ul className="bottomNav-list">
        {PRIMARY_NAV_LINKS.map(({ to, labelKey }) => {
          const preload = PRELOADS_BY_PATH[to]
          const tabClassName = ({ isActive }: { isActive: boolean }) =>
            isActive ? 'bottomNav-tab bottomNav-tab--active' : 'bottomNav-tab'

          return (
            <li key={to} className="bottomNav-item">
              {preload ? (
                <PrefetchNavLink
                  to={to}
                  end={to === '/'}
                  preload={preload}
                  className={tabClassName}
                >
                  <span className="bottomNav-label">{t(labelKey)}</span>
                </PrefetchNavLink>
              ) : (
                <NavLink to={to} end={to === '/'} className={tabClassName}>
                  <span className="bottomNav-label">{t(labelKey)}</span>
                </NavLink>
              )}
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
