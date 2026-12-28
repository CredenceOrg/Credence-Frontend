import {
  type ComponentType,
  type ComponentProps,
  lazy,
  forwardRef,
  createElement,
  type LazyExoticComponent,
  type ForwardRefExoticComponent,
  type PropsWithoutRef,
  type RefAttributes,
} from 'react'

export const CHUNK_RELOAD_STORAGE_KEY = 'credence_chunk_reload_attempted'

/** How long one reload attempt blocks another. */
const CHUNK_RELOAD_GUARD_MS = 60_000

/**
 * Checks if a reload was performed within the guard window, to prevent reload
 * loops caused by persistent chunk load failures. The guard expires so a later
 * deployment can be recovered from in the same session.
 */
export function hasAttemptedChunkReload(now = Date.now()): boolean {
  try {
    const attemptedAt = sessionStorage.getItem(CHUNK_RELOAD_STORAGE_KEY)
    // 'true' is the legacy value, written before the guard had a timestamp.
    if (!attemptedAt || attemptedAt === 'true') return false

    const timestamp = Number(attemptedAt)
    const elapsed = now - timestamp
    return Number.isFinite(timestamp) && elapsed >= 0 && elapsed < CHUNK_RELOAD_GUARD_MS
  } catch {
    return false
  }
}

/**
 * Records the time of a chunk reload attempt.
 */
export function markChunkReloadAttempted(): void {
  try {
    sessionStorage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(Date.now()))
  } catch {
    // Ignore storage errors in restricted/private contexts
  }
}

/**
 * Clears the reload guard, e.g. after a chunk has loaded successfully.
 */
export function clearChunkReloadAttempt(): void {
  try {
    sessionStorage.removeItem(CHUNK_RELOAD_STORAGE_KEY)
  } catch {
    // Ignore storage errors in restricted/private contexts
  }
}

type ReloadTarget = { location: Pick<Location, 'reload'> }

/**
 * Executes a single guarded document reload. Returns false without reloading
 * if a reload was already attempted within the guard window.
 */
export function reloadPageGuarded(target: ReloadTarget = window): boolean {
  if (hasAttemptedChunkReload()) return false

  markChunkReloadAttempted()
  target.location.reload()
  return true
}

type PreloadErrorTarget = ReloadTarget & {
  addEventListener(type: 'vite:preloadError', listener: (event: Event) => void): void
}

/**
 * Reloads once when Vite reports a chunk that no longer exists. If the guard
 * suppresses the reload, the error propagates to the nearest ErrorBoundary.
 */
export function installPreloadErrorHandler(target: PreloadErrorTarget = window): void {
  target.addEventListener('vite:preloadError', (event) => {
    if (reloadPageGuarded(target)) event.preventDefault()
  })
}

const activeChunkResetCallbacks = new Set<() => void>()

/**
 * Resets all active lazy chunk wrappers so their next render attempts a fresh import.
 * Invoked by ErrorBoundary on handleReset, resetAll, or resetKey changes.
 */
export function resetAllLazyChunks(): void {
  activeChunkResetCallbacks.forEach((reset) => reset())
}

export type ComponentFactory<T extends ComponentType<unknown>> = () => Promise<{ default: T }>

export interface RetryableLazyComponent<
  T extends ComponentType<unknown>,
> extends ForwardRefExoticComponent<PropsWithoutRef<ComponentProps<T>> & RefAttributes<unknown>> {
  preload: () => Promise<{ default: T }>
  reset: () => void
}

/**
 * Wraps a dynamic component import factory in a resilient lazy loader.
 *
 * In standard React.lazy, rejected import promises are permanently memoised,
 * meaning any subsequent render attempts will immediately re-throw the original error
 * without calling the import factory again.
 *
 * `lazyWithRetry` invalidates its internal React.lazy instance upon reset (either via ErrorBoundary
 * recovery or explicit reset), ensuring that the next attempt invokes the import factory again.
 */
export function lazyWithRetry<T extends ComponentType<unknown>>(
  factory: ComponentFactory<T>
): RetryableLazyComponent<T> {
  let currentLazy: LazyExoticComponent<T> | null = null

  function reset(): void {
    currentLazy = null
  }

  activeChunkResetCallbacks.add(reset)

  function loadChunk(): Promise<{ default: T }> {
    return factory().then((module) => {
      clearChunkReloadAttempt()
      return module
    })
  }

  function getLazyComponent(): LazyExoticComponent<T> {
    if (!currentLazy) {
      currentLazy = lazy(
        loadChunk as () => Promise<{ default: ComponentType<ComponentProps<T>> }>
      ) as LazyExoticComponent<T>
    }
    return currentLazy
  }

  const LazyWrapper = forwardRef<unknown, ComponentProps<T>>((props, ref) => {
    return createElement(getLazyComponent() as unknown as ComponentType<Record<string, unknown>>, {
      ...(props as object),
      ref,
    })
  }) as RetryableLazyComponent<T>

  LazyWrapper.preload = () => factory()
  LazyWrapper.reset = reset

  return LazyWrapper
}

export default lazyWithRetry
