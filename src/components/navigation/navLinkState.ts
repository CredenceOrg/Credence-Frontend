import { matchPath } from 'react-router-dom'
import { PRIVATE_ROUTES } from '../../config/navigation'

/**
 * Returns true when `path` matches one of the wallet-gated routes listed in
 * `PRIVATE_ROUTES` (including parameterized patterns such as `/bond/:id`).
 */
export function isWalletRequired(path: string): boolean {
  const pathname = path.split(/[?#]/)[0]
  return PRIVATE_ROUTES.some(
    (pattern) => matchPath({ path: pattern, end: true }, pathname) !== null
  )
}
