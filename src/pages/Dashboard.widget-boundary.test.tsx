import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Dashboard from './Dashboard'

const { activityShouldThrow, captureExceptionMock, togglePinMock } = vi.hoisted(() => ({
  activityShouldThrow: { value: true },
  captureExceptionMock: vi.fn(),
  togglePinMock: vi.fn(),
}))

vi.mock('../components/ActivityTimeline', () => ({
  default: () => {
    if (activityShouldThrow.value) {
      throw new Error('activity render failed')
    }
    return <div>Recovered activity timeline</div>
  },
}))

vi.mock('../lib/errorReporting', () => ({
  captureException: captureExceptionMock,
}))

vi.mock('../components/ToastProvider', () => ({
  useToast: () => ({
    addToast: vi.fn(),
    removeToast: vi.fn(),
    removeAllToasts: vi.fn(),
    announce: vi.fn(),
  }),
}))

vi.mock('../hooks/useCopyToClipboard', () => ({
  default: () => ({ copy: vi.fn().mockResolvedValue(true), copied: false, reset: vi.fn() }),
}))

vi.mock('../context/WalletContext', () => ({
  useWallet: () => ({
    connected: true,
    isConnected: true,
    isConnecting: false,
    address: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    connect: vi.fn(),
    disconnect: vi.fn(),
    error: null,
    network: 'test',
  }),
}))

vi.mock('../hooks/useTrustScore', () => ({
  useTrustScore: () => ({
    data: { score: 684 },
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
}))

vi.mock('../hooks/useBonds', () => ({
  useBonds: () => ({
    data: [],
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
}))

vi.mock('../hooks/useActivity', () => ({
  useActivity: () => ({
    data: [{ id: 'activity-1', label: 'Activity item' }],
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
}))

vi.mock('../hooks/usePinnedWidgets', () => ({
  usePinnedWidgets: () => ({
    pinned: [],
    togglePin: togglePinMock,
    isPinned: () => false,
    move: vi.fn(),
  }),
}))

vi.mock('../hooks/useReducedMotion', () => ({
  useReducedMotion: () => false,
}))

vi.mock('../hooks/useSeo', () => ({
  useSeo: vi.fn(),
}))

function renderDashboard() {
  return render(
    <MemoryRouter>
      <Dashboard />
    </MemoryRouter>
  )
}

describe('Dashboard widget error boundaries', () => {
  beforeEach(() => {
    localStorage.clear()
    activityShouldThrow.value = true
    captureExceptionMock.mockReset()
    togglePinMock.mockReset()
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('isolates a widget crash, reports its slug, and retries only that widget', async () => {
    const user = userEvent.setup()
    renderDashboard()

    expect(screen.getByText('Gold Tier')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Active Bonds' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Shortcuts' })).toBeInTheDocument()

    const widgetFallback = screen.getByRole('alert')
    expect(widgetFallback).toHaveTextContent("This widget couldn't load. Try again.")
    expect(widgetFallback.closest('[data-widget-slug="recent-activity"]')).toBeInTheDocument()
    expect(
      screen.getByRole('group', { name: 'Recent Activity widget controls' })
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Pin Recent Activity' }))
    expect(togglePinMock).toHaveBeenCalledWith('recent-activity')

    await waitFor(() => {
      expect(captureExceptionMock).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({ widget: 'recent-activity' })
      )
    })
    const reportContext = captureExceptionMock.mock.calls[0][1]
    expect(reportContext).not.toHaveProperty('address')
    expect(JSON.stringify(reportContext)).not.toContain(
      'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
    )

    activityShouldThrow.value = false
    await user.click(screen.getByRole('button', { name: 'Retry' }))

    expect(await screen.findByText('Recovered activity timeline')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Active Bonds' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Shortcuts' })).toBeInTheDocument()
  })
})
