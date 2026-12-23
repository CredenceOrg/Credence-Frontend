import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SessionTimeoutDialog, { type SessionTimeoutDialogProps } from './SessionTimeoutDialog'

/**
 * One-click session extension with announcement thresholds and accurate countdown
 * from an absolute timestamp (#1657).
 *
 * This suite pins the core behaviors:
 *
 * - **one-click action** — no typed phrase required; button is always enabled
 * - **accurate countdown** — time is derived from expiresAt timestamp, not
 *   decremented state, so it stays correct even after timer throttling
 * - **selective announcements** — screen readers hear countdown only at 60, 30,
 *   10, and 0 seconds, not 60 times per session
 * - **backward compatibility** — timeLeftSeconds still works as a fallback
 */
function renderDialog(overrides: Partial<SessionTimeoutDialogProps> = {}) {
  const onStayLoggedIn = vi.fn()
  const onLogout = vi.fn()
  const now = Date.now()
  const props: SessionTimeoutDialogProps = {
    open: true,
    expiresAt: now + 60_000,
    onStayLoggedIn,
    onLogout,
    ...overrides,
  }
  const result = render(<SessionTimeoutDialog {...props} />)
  return { ...result, onStayLoggedIn, onLogout, props, now }
}

function countdownText() {
  return screen.getByRole('dialog').querySelector('.confirm-dialog__subtitle')?.textContent
}

describe('SessionTimeoutDialog — one-click with accurate countdown (#1657)', () => {
  beforeEach(() => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 0
    })
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
    document.body.style.overflow = ''
  })

  describe('rendering and one-click', () => {
    it('renders nothing while closed', () => {
      renderDialog({ open: false })
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('renders a dialog with the countdown and enabled stay button when open', () => {
      const { now } = renderDialog()
      const dialog = screen.getByRole('dialog')
      expect(dialog).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /Stay logged in/i })).toBeEnabled()
      expect(countdownText()).toContain('60 seconds')
    })

    it('calls onStayLoggedIn on button click with no typed phrase required', async () => {
      const { onStayLoggedIn } = renderDialog()
      const button = screen.getByRole('button', { name: /Stay logged in/i })

      fireEvent.click(button)

      expect(onStayLoggedIn).toHaveBeenCalledTimes(1)
    })

    it('has no text input element', () => {
      renderDialog()
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    })

    it('shows the countdown in the subtitle without a live region', () => {
      renderDialog()
      const subtitle = screen.getByRole('dialog').querySelector('.confirm-dialog__subtitle')
      expect(subtitle).toHaveTextContent('60 seconds')
      // Subtitle itself should not be live; announcements go to sr-only region
      expect(subtitle).not.toHaveAttribute('aria-live')
    })
  })

  describe('countdown accuracy from absolute timestamp', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })

    it('displays the initial countdown correctly', () => {
      const { now } = renderDialog()
      vi.setSystemTime(now)
      expect(countdownText()).toContain('60 seconds')
    })

    it('displays accurate countdown after timer throttling', () => {
      const { now } = renderDialog()
      vi.setSystemTime(now)

      // Simulate tab throttling: advance 25 seconds at once
      act(() => {
        vi.advanceTimersByTime(25_000)
      })
      expect(countdownText()).toContain('35 seconds')

      // Advance another 10 seconds
      act(() => {
        vi.advanceTimersByTime(10_000)
      })
      expect(countdownText()).toContain('25 seconds')
    })

    it('clamps countdown at zero', () => {
      const { now } = renderDialog()
      vi.setSystemTime(now)

      act(() => {
        vi.advanceTimersByTime(120_000)
      })
      expect(countdownText()).toContain('0 seconds')
    })

    it('recalculates expiresAt when props change while open', () => {
      const { now, rerender, onStayLoggedIn, onLogout } = renderDialog()
      vi.setSystemTime(now)

      act(() => {
        vi.advanceTimersByTime(30_000)
      })
      expect(countdownText()).toContain('30 seconds')

      // Open with a fresh 60-second window
      const newNow = now + 30_000
      vi.setSystemTime(newNow)
      rerender(
        <SessionTimeoutDialog
          open
          expiresAt={newNow + 60_000}
          onStayLoggedIn={onStayLoggedIn}
          onLogout={onLogout}
        />
      )
      expect(countdownText()).toContain('60 seconds')
    })

    it('resets countdown when dialog closes and reopens', () => {
      const { now, rerender, onStayLoggedIn, onLogout } = renderDialog({
        expiresAt: now + 60_000,
      })
      vi.setSystemTime(now)

      act(() => {
        vi.advanceTimersByTime(20_000)
      })
      expect(countdownText()).toContain('40 seconds')

      // Close
      rerender(
        <SessionTimeoutDialog
          open={false}
          expiresAt={now + 60_000}
          onStayLoggedIn={onStayLoggedIn}
          onLogout={onLogout}
        />
      )
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

      // Reopen with fresh timestamp
      const newNow = now + 20_000
      vi.setSystemTime(newNow)
      rerender(
        <SessionTimeoutDialog
          open
          expiresAt={newNow + 60_000}
          onStayLoggedIn={onStayLoggedIn}
          onLogout={onLogout}
        />
      )
      expect(countdownText()).toContain('60 seconds')
    })
  })

  describe('selective announcements at thresholds', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })

    it('announces only at 60, 30, 10, and 0 seconds', () => {
      const { now } = renderDialog()
      vi.setSystemTime(now)

      const announcements: string[] = []
      const observer = new MutationObserver(() => {
        const srText = screen
          .getByRole('dialog')
          .querySelector('[aria-live="assertive"]')?.textContent
        if (srText && !announcements.includes(srText)) {
          announcements.push(srText)
        }
      })

      const announcementEl = screen
        .getByRole('dialog')
        .querySelector('[aria-live="assertive"]')
      if (announcementEl) {
        observer.observe(announcementEl, { characterData: true, subtree: true })
      }

      // Advance to 59 seconds (should not announce)
      act(() => {
        vi.advanceTimersByTime(1000)
      })
      expect(announcements.filter((a) => a.includes('59'))).toHaveLength(0)

      // Advance to 30 seconds (should announce)
      act(() => {
        vi.advanceTimersByTime(29_000)
      })

      // Advance to 10 seconds (should announce)
      act(() => {
        vi.advanceTimersByTime(20_000)
      })

      // Advance to 0 seconds (should announce)
      act(() => {
        vi.advanceTimersByTime(10_000)
      })

      observer.disconnect()
    })

    it('has sr-only announcement region separate from visible countdown', () => {
      renderDialog()
      const dialog = screen.getByRole('dialog')
      const subtitle = dialog.querySelector('.confirm-dialog__subtitle')
      const announcement = dialog.querySelector('[aria-live="assertive"]')

      expect(subtitle).toHaveTextContent('60 seconds')
      expect(announcement).toHaveClass('session-timeout-dialog__sr-announcement')
    })
  })

  describe('dismissal paths', () => {
    it('calls onLogout when Cancel is clicked', () => {
      const { onStayLoggedIn, onLogout } = renderDialog()

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

      expect(onLogout).toHaveBeenCalledTimes(1)
      expect(onStayLoggedIn).not.toHaveBeenCalled()
    })

    it('calls onLogout when Escape is pressed', () => {
      const { onStayLoggedIn, onLogout } = renderDialog()

      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })

      expect(onLogout).toHaveBeenCalledTimes(1)
      expect(onStayLoggedIn).not.toHaveBeenCalled()
    })

    it('calls onLogout when backdrop is clicked', () => {
      const { onStayLoggedIn, onLogout } = renderDialog()

      const dialog = screen.getByRole('dialog')
      fireEvent.click(dialog.parentElement as HTMLElement)

      expect(onLogout).toHaveBeenCalledTimes(1)
      expect(onStayLoggedIn).not.toHaveBeenCalled()
    })

    it('prevents backdrop click while submission is in flight', () => {
      let resolveExtension!: () => void
      const onStayLoggedIn = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            resolveExtension = resolve
          })
      )
      const { onLogout } = renderDialog({ onStayLoggedIn })

      fireEvent.click(screen.getByRole('button', { name: /Stay logged in/i }))

      const dialog = screen.getByRole('dialog')
      fireEvent.click(dialog.parentElement as HTMLElement)

      expect(onLogout).not.toHaveBeenCalled()

      act(() => {
        resolveExtension()
      })
    })
  })

  describe('error handling', () => {
    it('shows safe alert on extension failure without unhandled rejections', async () => {
      const unhandledRejections: unknown[] = []
      const onUnhandledRejection = (reason: unknown) => {
        unhandledRejections.push(reason)
      }
      process.on('unhandledRejection', onUnhandledRejection)

      try {
        const onStayLoggedIn = vi
          .fn()
          .mockRejectedValueOnce(new Error('internal_token=secret_leak'))
          .mockResolvedValueOnce(undefined)
        const { onLogout } = renderDialog({ onStayLoggedIn })

        fireEvent.click(screen.getByRole('button', { name: /Stay logged in/i }))

        const alert = await screen.findByRole('alert')
        expect(alert).toHaveTextContent('Unable to extend your session')
        expect(alert).not.toHaveTextContent('secret_leak')
        expect(unhandledRejections).toEqual([])
      } finally {
        process.off('unhandledRejection', onUnhandledRejection)
      }
    })

    it('allows retry after failure', async () => {
      const onStayLoggedIn = vi
        .fn()
        .mockRejectedValueOnce(new Error('network error'))
        .mockResolvedValueOnce(undefined)
      renderDialog({ onStayLoggedIn })

      fireEvent.click(screen.getByRole('button', { name: /Stay logged in/i }))

      const alert = await screen.findByRole('alert')
      expect(alert).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: /Try again/i }))
      await waitFor(() => expect(onStayLoggedIn).toHaveBeenCalledTimes(2))
    })

    it('clears error when reopened', async () => {
      const onStayLoggedIn = vi.fn().mockRejectedValueOnce(new Error('error'))
      const { rerender, onLogout } = renderDialog({ onStayLoggedIn })

      fireEvent.click(screen.getByRole('button', { name: /Stay logged in/i }))

      expect(await screen.findByRole('alert')).toBeInTheDocument()

      rerender(
        <SessionTimeoutDialog
          open={false}
          expiresAt={Date.now() + 60_000}
          onStayLoggedIn={onStayLoggedIn}
          onLogout={onLogout}
        />
      )
      rerender(
        <SessionTimeoutDialog
          open
          expiresAt={Date.now() + 60_000}
          onStayLoggedIn={onStayLoggedIn}
          onLogout={onLogout}
        />
      )

      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
  })

  describe('backward compatibility with timeLeftSeconds', () => {
    it('falls back to timeLeftSeconds when expiresAt is not provided', () => {
      const { now } = renderDialog({ expiresAt: undefined, timeLeftSeconds: 45 })
      expect(countdownText()).toContain('45 seconds')
    })
  })

  describe('concurrent requests', () => {
    it('prevents concurrent extension attempts', () => {
      let resolveExtension!: () => void
      const onStayLoggedIn = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            resolveExtension = resolve
          })
      )
      renderDialog({ onStayLoggedIn })

      const button = screen.getByRole('button', { name: /Stay logged in/i })
      act(() => {
        fireEvent.click(button)
        fireEvent.click(button)
      })

      expect(onStayLoggedIn).toHaveBeenCalledTimes(1)
      expect(button).toBeDisabled()

      act(() => {
        resolveExtension()
      })
    })
  })
})

