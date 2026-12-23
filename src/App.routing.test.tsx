import type { ReactNode } from 'react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { createAppRoutes } from './App'
import type { WalletContextValue } from './context/WalletContext'

let mockWalletState: WalletContextValue

vi.mock('./context/WalletContext', () => ({
  useWallet: () => mockWalletState,
  useWalletContext: () => mockWalletState,
  WalletProvider: ({ children }: { children: ReactNode }) => children,
}))

function createWalletState(overrides: Partial<WalletContextValue> = {}): WalletContextValue {
  return {
    address: '',
    isConnected: false,
    connected: false,
    isConnecting: false,
    isRestoring: false,
    error: null,
    connect: vi.fn().mockResolvedValue(undefined),
    disconnect: vi.fn(),
    network: null,
    lastReauthTime: null,
    reauth: vi.fn().mockResolvedValue(false),
    requestReauth: vi.fn().mockResolvedValue(false),
    isReauthRequired: vi.fn().mockReturnValue(false),
    ...overrides,
  }
}

const { mockRefetch } = vi.hoisted(() => ({ mockRefetch: vi.fn() }))

vi.mock('./hooks/useTrustScore', () => ({
  useTrustScore: () => ({
    data: null,
    isLoading: false,
    error: null,
    refetch: mockRefetch,
  }),
}))

const VALID_ADDRESS = 'GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H'

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })
})

beforeEach(() => {
  mockWalletState = createWalletState()
})

function renderRoutes(initialEntries: string[]) {
  const router = createMemoryRouter(createAppRoutes(), { initialEntries })
  return { router, ...render(<RouterProvider router={router} />) }
}

function getDesktopNavLink(name: RegExp) {
  const links = screen.getAllByRole('link', { name })
  return links.find((link) => link.classList.contains('appNav-link')) ?? links[0]
}

describe('App routing integration', () => {
  it.each([
    ['/', 'Credence — Economic Trust'],
    ['/trust', 'Trust Score'],
  ])('renders public route %s when disconnected', async (path, expectedHeading) => {
    renderRoutes([path])

    expect(
      await screen.findByRole('heading', { name: expectedHeading }, { timeout: 5_000 })
    ).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /page not found/i })).not.toBeInTheDocument()
  })

  it('resolves trailing slash routes to the same page', async () => {
    renderRoutes(['/trust/'])

    expect(await screen.findByRole('heading', { name: 'Trust Score' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /page not found/i })).not.toBeInTheDocument()
  })

  it('loads a valid trust profile route and keeps the summary route distinct', async () => {
    mockRefetch.mockClear()
    const { unmount } = renderRoutes([`/trust/${VALID_ADDRESS}`])

    expect(await screen.findByRole('heading', { name: 'Trust Score' })).toBeInTheDocument()
    expect(screen.getByRole('textbox')).toHaveValue(VALID_ADDRESS)
    expect(mockRefetch).toHaveBeenCalledOnce()

    unmount()
    renderRoutes(['/trust/summary'])
    expect(await screen.findByRole('heading', { name: 'No address supplied' })).toBeInTheDocument()
  })

  it('renders NotFound for a deep unknown route', async () => {
    renderRoutes(['/some/deep/unknown'])

    expect(await screen.findByRole('heading', { name: /page not found/i })).toBeInTheDocument()
    expect(screen.getByText('404')).toBeInTheDocument()
  })

  it('renders RouteErrorPage when a route loader throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const routes = createAppRoutes()
    const layoutRoute = routes[0].children?.[0]
    if (!layoutRoute?.children) throw new Error('Expected the app layout route')
    layoutRoute.children.push({
      path: 'test-loader-error',
      loader: () => {
        throw new Error('Test loader failure')
      },
      element: <div>Unreachable route</div>,
    })
    const router = createMemoryRouter(routes, { initialEntries: ['/test-loader-error'] })

    render(<RouterProvider router={router} />)

    expect(
      await screen.findByText('An unexpected router error occurred. Try again in a moment.')
    ).toBeInTheDocument()
    expect(screen.getByRole('alert', { name: 'Router error' })).toBeInTheDocument()
  })

  it('redirects disconnected visits on private routes to /signin?next=... without flashing private content', async () => {
    const { router } = renderRoutes(['/bond?tab=active'])

    await waitFor(() => {
      expect(router.state.location.pathname + router.state.location.search).toBe(
        '/signin?next=%2Fbond%3Ftab%3Dactive'
      )
    })
    expect(screen.queryByRole('heading', { name: 'Bond USDC' })).not.toBeInTheDocument()
  })

  it('shows a loading state while wallet session is restoring with no flash of private content', () => {
    mockWalletState = createWalletState({ isRestoring: true })
    const { router } = renderRoutes(['/settings'])

    expect(screen.getByText('Restoring wallet session...')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Settings' })).not.toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/settings')
  })

  it.each([
    ['/bond', 'Bond USDC'],
    ['/settings', 'Settings'],
  ])('renders private route %s when connected', async (path, expectedHeading) => {
    mockWalletState = createWalletState({
      address: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
      isConnected: true,
      connected: true,
    })
    renderRoutes([path])

    expect(await screen.findByRole('heading', { name: expectedHeading })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /page not found/i })).not.toBeInTheDocument()
  })

  it('navigates via header links and updates active-link state when connected', async () => {
    mockWalletState = createWalletState({
      address: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
      isConnected: true,
      connected: true,
    })
    renderRoutes(['/'])

    const bondLink = getDesktopNavLink(/bond/i)
    fireEvent.click(bondLink)
    expect(await screen.findByRole('heading', { name: 'Bond USDC' })).toBeInTheDocument()
    expect(bondLink).toHaveAttribute('aria-current', 'page')

    const trustLink = getDesktopNavLink(/trust score/i)
    fireEvent.click(trustLink)
    expect(await screen.findByRole('heading', { name: 'Trust Score' })).toBeInTheDocument()
    expect(trustLink).toHaveAttribute('aria-current', 'page')
    expect(bondLink).not.toHaveAttribute('aria-current')

    const settingsLink = getDesktopNavLink(/settings/i)
    fireEvent.click(settingsLink)
    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument()
    expect(settingsLink).toHaveAttribute('aria-current', 'page')
  })

  it('redirects back to the original private route after connecting on /signin', async () => {
    const { router, rerender } = renderRoutes(['/bond?tab=active'])

    await waitFor(() => {
      expect(router.state.location.pathname + router.state.location.search).toBe(
        '/signin?next=%2Fbond%3Ftab%3Dactive'
      )
    })

    mockWalletState = createWalletState({
      address: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
      isConnected: true,
      connected: true,
    })

    rerender(<RouterProvider router={router} key="wallet-connected" />)

    expect(await screen.findByRole('heading', { name: 'Bond USDC' })).toBeInTheDocument()
    expect(router.state.location.pathname + router.state.location.search).toBe(
      '/bond?tab=active'
    )
  })

  it.each(['https://evil.com', '//evil.com'])(
    'ignores malicious next=%s and redirects to /dashboard after connect',
    async (maliciousNext) => {
      mockWalletState = createWalletState({
        address: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
        isConnected: true,
        connected: true,
      })

      const { router } = renderRoutes([`/signin?next=${encodeURIComponent(maliciousNext)}`])

      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/dashboard')
      })
    }
  )

  it('renders NotFound for /test-amount-input when DEV is false', async () => {
    vi.stubEnv('DEV', false)
    vi.resetModules()
    window.history.pushState({}, '', '/test-amount-input')

    try {
      const { default: App } = await import('./App')
      render(<App />)

      expect(await screen.findByRole('heading', { name: /page not found/i })).toBeInTheDocument()
      expect(screen.getByText('404')).toBeInTheDocument()
    } finally {
      vi.unstubAllEnvs()
      window.history.pushState({}, '', '/')
    }
  })
})
