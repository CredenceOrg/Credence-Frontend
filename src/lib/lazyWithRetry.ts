import { lazy } from 'react'

const CHUNK_RELOAD_GUARD_MS = 60_000
const CHUNK_RELOAD_ATTEMPT_KEY = 'credence_chunk_reload_attempted'

export function markChunkReloadAttempted(): void {
  window.sessionStorage.setItem(CHUNK_RELOAD_ATTEMPT_KEY, String(Date.now()))
}

export function hasAttemptedChunkReload(now = Date.now()): boolean {
  const attemptedAt = window.sessionStorage.getItem(CHUNK_RELOAD_ATTEMPT_KEY)
  if (!attemptedAt || attemptedAt === 'true') return false

  const timestamp = Number(attemptedAt)
  const elapsed = now - timestamp
  return Number.isFinite(timestamp) && elapsed >= 0 && elapsed < CHUNK_RELOAD_GUARD_MS
}

export function clearChunkReloadAttempt(): void {
  window.sessionStorage.removeItem(CHUNK_RELOAD_ATTEMPT_KEY)
}

type ReloadTarget = { location: Pick<Location, 'reload'> }

export function reloadPageGuarded(target: ReloadTarget = window): boolean {
  if (hasAttemptedChunkReload()) return false

  markChunkReloadAttempted()
  target.location.reload()
  return true
}

type PreloadErrorTarget = ReloadTarget & {
  addEventListener(type: 'vite:preloadError', listener: (event: Event) => void): void
}

export function installPreloadErrorHandler(target: PreloadErrorTarget = window): void {
  target.addEventListener('vite:preloadError', (event) => {
    if (reloadPageGuarded(target)) event.preventDefault()
  })
}

export function lazyWithRetry(factory: Parameters<typeof lazy>[0]) {
  return lazy(() =>
    factory().then((module) => {
      clearChunkReloadAttempt()
      return module
    })
  )
}
