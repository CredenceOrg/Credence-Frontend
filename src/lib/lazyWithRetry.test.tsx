import { Suspense } from 'react'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearChunkReloadAttempt,
  hasAttemptedChunkReload,
  installPreloadErrorHandler,
  lazyWithRetry,
  markChunkReloadAttempted,
} from './lazyWithRetry'

const CHUNK_RELOAD_ATTEMPT_KEY = 'credence_chunk_reload_attempted'

beforeEach(() => {
  window.sessionStorage.clear()
})

describe('lazyWithRetry', () => {
  it('expires the reload guard after its time window', () => {
    const now = Date.now()
    window.sessionStorage.setItem(CHUNK_RELOAD_ATTEMPT_KEY, String(now))

    expect(hasAttemptedChunkReload(now + 60_000)).toBe(false)
  })

  it('clears the reload guard after a successful lazy load', async () => {
    markChunkReloadAttempted()
    const LoadedPage = lazyWithRetry(async () => ({
      default: function LoadedPage() {
        return <div>Loaded page</div>
      },
    }))

    render(
      <Suspense fallback="Loading">
        <LoadedPage />
      </Suspense>
    )

    expect(await screen.findByText('Loaded page')).toBeInTheDocument()
    expect(window.sessionStorage.getItem(CHUNK_RELOAD_ATTEMPT_KEY)).toBeNull()
  })

  it('treats a legacy boolean guard value as expired', () => {
    window.sessionStorage.setItem(CHUNK_RELOAD_ATTEMPT_KEY, 'true')

    expect(hasAttemptedChunkReload()).toBe(false)
  })

  it('reloads and prevents the first preload error, but allows a later error to propagate', () => {
    const reload = vi.fn()
    const listeners: Array<(event: Event) => void> = []
    const target = {
      location: { reload },
      addEventListener: (_type: 'vite:preloadError', listener: (event: Event) => void) => {
        listeners.push(listener)
      },
    }
    installPreloadErrorHandler(target)

    const firstEvent = new Event('vite:preloadError', { cancelable: true })
    listeners[0](firstEvent)

    expect(firstEvent.defaultPrevented).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)

    const secondEvent = new Event('vite:preloadError', { cancelable: true })
    listeners[0](secondEvent)

    expect(secondEvent.defaultPrevented).toBe(false)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('clears the guard explicitly', () => {
    markChunkReloadAttempted()

    clearChunkReloadAttempt()

    expect(hasAttemptedChunkReload()).toBe(false)
  })
})
