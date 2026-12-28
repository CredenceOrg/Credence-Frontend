import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SessionTimeoutDialog, { type SessionTimeoutDialogProps } from './SessionTimeoutDialog'

function renderDialog(overrides: Partial<SessionTimeoutDialogProps> = {}) {
  const onStayLoggedIn = overrides.onStayLoggedIn ?? vi.fn()
  const onLogout = overrides.onLogout ?? vi.fn()
  const now = Date.now()

  const props: SessionTimeoutDialogProps = {
    open: true,
    expiresAt: now + 60_000,
    ...overrides,
    onStayLoggedIn,
    onLogout,
  }

  const result = render(<SessionTimeoutDialog {...props} />)
  return { ...result, onStayLoggedIn, onLogout, now }
}

function countdownText() {
  return screen.getByRole('dialog').querySelector('.confirm-dialog__subtitle')?.textContent
}

describe('SessionTimeoutDialog', () => {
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

  describe('rendering', () => {
    it('renders nothing when closed', () => {
      renderDialog({ open: false })
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('shows the initial countdown when opened', () => {
      renderDialog()
      expect(countdownText()).toContain('60 seconds')
    })

    it('displays the stay button enabled by default (no phrase required)', () => {
      renderDialog()
      const button = screen.getByRole('button', { name: /Stay logged in/i })
      expect(button).toBeEnabled()
    })

    it('has no text input element', () => {
      renderDialog()
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    })
  })

  describe('countdown', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    })

    it('decrements the countdown by exactly one every second', () => {
      const { now } = renderDialog()
      vi.setSystemTime(now)

      for (const expected of [59, 58, 57, 56, 55]) {
        act(() => {
          vi.advanceTimersByTime(1000)
        })
        expect(countdownText()).toContain(`${expected} seconds`)
      }
    })

    it('clamps at zero and never goes negative', () => {
      const { now } = renderDialog()
      vi.setSystemTime(now)

      act(() => {
        vi.advanceTimersByTime(120_000)
      })
      expect(countdownText()).toContain('0 seconds')
    })

    it('displays accurate countdown after timer throttling (25s advance)', () => {
      const { now } = renderDialog()
      vi.setSystemTime(now)

      act(() => {
        vi.advanceTimersByTime(25_000)
      })
      expect(countdownText()).toContain('35 seconds')
    })

    it('resets the countdown when expiresAt changes while open', () => {
      const { now, rerender, onStayLoggedIn, onLogout } = renderDialog()
      vi.setSystemTime(now)

      act(() => {
        vi.advanceTimersByTime(30_000)
      })
      expect(countdownText()).toContain('30 seconds')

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

    it('resets the countdown when the dialog is reopened', () => {
      const { now, rerender, onStayLoggedIn, onLogout } = renderDialog()
      vi.setSystemTime(now)

      act(() => {
        vi.advanceTimersByTime(20_000)
      })
      expect(countdownText()).toContain('40 seconds')

      rerender(
        <SessionTimeoutDialog
          open={false}
          expiresAt={now + 60_000}
          onStayLoggedIn={onStayLoggedIn}
          onLogout={onLogout}
        />
      )
      rerender(
        <SessionTimeoutDialog
          open
          expiresAt={now + 60_000}
          onStayLoggedIn={onStayLoggedIn}
          onLogout={onLogout}
        />
      )

      expect(countdownText()).toContain('60 seconds')
    })

    it('clears the countdown interval when unmounted', () => {
      renderDialog()
      expect(vi.getTimerCount()).toBe(1)
      screen.getByRole('dialog').parentElement?.remove()
      expect(vi.getTimerCount()).toBe(0)
    })

    it('stops counting down once closed', () => {
      const { now, rerender, onStayLoggedIn, onLogout } = renderDialog()
      vi.setSystemTime(now)

      act(() => {
        vi.advanceTimersByTime(20_000)
      })
      rerender(
        <SessionTimeoutDialog
          open={false}
          expiresAt={now + 60_000}
          onStayLoggedIn={onStayLoggedIn}
          onLogout={onLogout}
        />
      )

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

      act(() => {
        vi.advanceTimersByTime(10_000)
      })
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
  })

  describe('recovery and concurrency', () => {
    it('shows a safe retry after extension failure', async () => {
      const user = userEvent.setup()
      const onStayLoggedIn = vi
        .fn()
        .mockRejectedValueOnce(new Error('access_token=secret permission denied'))
        .mockResolvedValueOnce(undefined)
      renderDialog({ onStayLoggedIn })

      await user.click(screen.getByRole('button', { name: /Stay logged in/i }))

      const alert = await screen.findByRole('alert')
      expect(alert).toHaveTextContent('Unable to extend your session')
      expect(alert).not.toHaveTextContent('access_token=secret')

      await user.click(screen.getByRole('button', { name: /Try again/i }))
      await waitFor(() => expect(onStayLoggedIn).toHaveBeenCalledTimes(2))
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('renders a visible alert in the dialog body without unhandled rejections', async () => {
      const unhandledRejections: unknown[] = []
      const onUnhandledRejection = (reason: unknown) => {
        unhandledRejections.push(reason)
      }
      process.on('unhandledRejection', onUnhandledRejection)

      try {
        const user = userEvent.setup()
        const onStayLoggedIn = vi.fn().mockRejectedValueOnce(new Error('provider 500'))
        const onLogout = vi.fn()
        renderDialog({ onStayLoggedIn, onLogout })

        await user.click(screen.getByRole('button', { name: /Stay logged in/i }))

        const dialogBody = screen.getByRole('dialog').querySelector('.confirm-dialog__body')
        expect(dialogBody).not.toBeNull()

        const alert = await screen.findByRole('alert')
        expect(dialogBody).toContainElement(alert)
        expect(alert).toHaveTextContent('Unable to extend your session')
        expect(unhandledRejections).toEqual([])

        const stayButton = screen.getByRole('button', { name: /Stay logged in/i })
        const cancelButton = screen.getByRole('button', { name: 'Cancel' })
        expect(stayButton).toBeEnabled()
        expect(cancelButton).toBeEnabled()

        await user.click(cancelButton)
        expect(onLogout).toHaveBeenCalledTimes(1)
      } finally {
        process.off('unhandledRejection', onUnhandledRejection)
      }
    })

    it('clears the error alert when retrying via the primary CTA', async () => {
      let resolveRetry!: () => void
      const onStayLoggedIn = vi
        .fn()
        .mockRejectedValueOnce(new Error('timeout'))
        .mockImplementationOnce(
          () =>
            new Promise<void>((resolve) => {
              resolveRetry = resolve
            })
        )

      const user = userEvent.setup()
      renderDialog({ onStayLoggedIn })

      await user.click(screen.getByRole('button', { name: /Stay logged in/i }))

      expect(await screen.findByRole('alert')).toHaveTextContent('Unable to extend your session')

      // Next attempt clears the error immediately while in flight
      await user.click(screen.getByRole('button', { name: /Stay logged in/i }))
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()

      await act(async () => {
        resolveRetry()
      })
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('shows loading and prevents concurrent session extension attempts', async () => {
      let resolveExtension!: () => void
      const onStayLoggedIn = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            resolveExtension = resolve
          })
      )
      const user = userEvent.setup()
      renderDialog({ onStayLoggedIn })

      const stayButton = screen.getByRole('button', { name: /Stay logged in/i })
      act(() => {
        fireEvent.click(stayButton)
        fireEvent.click(stayButton)
      })

      expect(onStayLoggedIn).toHaveBeenCalledTimes(1)
      expect(stayButton).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()

      await act(async () => {
        resolveExtension()
      })
      expect(stayButton).toBeEnabled()
    })
  })

  describe('CTA behaviour', () => {
    it('calls onStayLoggedIn when the stay button is clicked', async () => {
      const user = userEvent.setup()
      const { onStayLoggedIn, onLogout } = renderDialog()

      await user.click(screen.getByRole('button', { name: /Stay logged in/i }))

      expect(onStayLoggedIn).toHaveBeenCalledTimes(1)
      expect(onLogout).not.toHaveBeenCalled()
    })

    it('calls onLogout when Cancel is clicked', async () => {
      const user = userEvent.setup()
      const { onStayLoggedIn, onLogout } = renderDialog()

      await user.click(screen.getByRole('button', { name: 'Cancel' }))

      expect(onLogout).toHaveBeenCalledTimes(1)
      expect(onStayLoggedIn).not.toHaveBeenCalled()
    })
  })

  describe('backward compatibility', () => {
    it('falls back to timeLeftSeconds when expiresAt is omitted', () => {
      renderDialog({ expiresAt: undefined, timeLeftSeconds: 45 })
      expect(countdownText()).toContain('45 seconds')
    })
  })
})

