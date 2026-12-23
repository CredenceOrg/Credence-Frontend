import { useCallback, useRef } from 'react'
import { logDebug } from '../lib/log'

type NavigatorWithConnection = Navigator & {
  connection?: { saveData?: boolean; effectiveType?: string }
}

/** Why prefetching should be skipped on the current connection, or null if it is fine. */
function getPrefetchSkipReason(): string | null {
  if (typeof navigator === 'undefined') return null
  const connection = (navigator as NavigatorWithConnection).connection
  if (connection?.saveData === true) return 'save-data'
  const effectiveType = connection?.effectiveType
  if (effectiveType === 'slow-2g' || effectiveType === '2g') return effectiveType
  return null
}

/**
 * Whether route chunks may be prefetched on the current connection.
 * Returns true when the Network Information API is unavailable.
 */
export function shouldPrefetchRoutes(): boolean {
  return getPrefetchSkipReason() === null
}

export function useRoutePrefetch(preload: () => Promise<unknown>) {
  const prefetched = useRef(false)

  const handlePrefetch = useCallback(() => {
    if (prefetched.current) return
    if (!shouldPrefetchRoutes()) {
      // Leave `prefetched` unset so a later hover can retry if conditions improve.
      logDebug('route_prefetch_skipped', { reason: getPrefetchSkipReason() })
      return
    }
    prefetched.current = true
    logDebug('route_prefetch_start', {})
    preload()
      .then(() => {
        logDebug('route_prefetch_complete', {})
      })
      .catch(() => {
        prefetched.current = false
        logDebug('route_prefetch_retry', {})
      })
  }, [preload])

  return {
    onMouseEnter: handlePrefetch,
    onFocus: handlePrefetch,
    onTouchStart: handlePrefetch,
  }
}
