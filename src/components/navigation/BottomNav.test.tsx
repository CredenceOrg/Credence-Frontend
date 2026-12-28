import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import i18n, { loadLocale } from '../../i18n/config'
import { PRELOADS_BY_PATH } from '../../config/routes'
import BottomNav from './BottomNav'

const mockIsConnected = { current: false }
vi.mock('../../context/WalletContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../context/WalletContext')>()
  return {
    ...actual,
    useWallet: () => ({
      address: mockIsConnected.current ? 'GABC1234567890' : '',
      isConnected: mockIsConnected.current,
      connected: mockIsConnected.current,
      isConnecting: false,
      isRestoring: false,
      error: null,
      network: null,
      adapterId: undefined,
      availableAdapters: undefined,
      lastReauthTime: null,
      connect: vi.fn(),
      disconnect: vi.fn(),
      selectAdapter: undefined,
      signTransaction: undefined,
      reauth: vi.fn(),
      requestReauth: vi.fn(),
      isReauthRequired: () => false,
    }),
  }
})

beforeAll(() => {
  // JSDOM does not implement matchMedia; stub it so useMediaQuery-style hooks don't throw.
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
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

function renderBottomNav(initialPath = '/dashboard') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <BottomNav />
    </MemoryRouter>
  )
}

describe('BottomNav', () => {
  beforeEach(() => {
    mockIsConnected.current = false
  })

  // --- structure ---

  it('renders a nav element with aria-label "Bottom navigation"', () => {
    renderBottomNav()
    expect(screen.getByRole('navigation', { name: /bottom navigation/i })).toBeInTheDocument()
  })

  it('renders exactly 5 tab items', () => {
    renderBottomNav()
    const links = screen.getAllByRole('link')
    expect(links).toHaveLength(5)
  })

  // --- routing ---

  it('each tab links to the correct href', () => {
    renderBottomNav('/dashboard')
    const hrefs = screen.getAllByRole('link').map((l) => l.getAttribute('href'))
    expect(hrefs).toEqual(['/dashboard', '/bond', '/trust', '/attestations', '/transactions'])
  })

  // --- active state ---

  it('marks the active route tab with aria-current="page"', () => {
    renderBottomNav('/bond')
    // React Router NavLink sets aria-current="page" on the active <a>
    expect(screen.getByRole('link', { name: /bond/i })).toHaveAttribute('aria-current', 'page')
  })

  it('does not set aria-current on inactive tabs', () => {
    renderBottomNav('/bond')
    const inactiveNames = [/dashboard/i, /trust score/i, /attestations/i, /transactions/i]
    for (const name of inactiveNames) {
      expect(screen.getByRole('link', { name })).not.toHaveAttribute('aria-current')
    }
  })

  it('active tab has the bottomNav-tab--active CSS class', () => {
    renderBottomNav('/trust')
    expect(screen.getByRole('link', { name: /trust score/i })).toHaveClass('bottomNav-tab--active')
  })

  it('inactive tabs do not have the bottomNav-tab--active CSS class', () => {
    renderBottomNav('/trust')
    expect(screen.getByRole('link', { name: /dashboard/i })).not.toHaveClass(
      'bottomNav-tab--active'
    )
    expect(screen.getByRole('link', { name: /bond/i })).not.toHaveClass('bottomNav-tab--active')
  })

  // --- labels ---

  it('renders the Dashboard tab label', () => {
    renderBottomNav()
    expect(screen.getByRole('link', { name: /dashboard/i })).toBeInTheDocument()
  })

  it('renders the Bond tab label', () => {
    renderBottomNav()
    expect(screen.getByRole('link', { name: /bond/i })).toBeInTheDocument()
  })

  it('renders the Trust Score tab label', () => {
    renderBottomNav()
    expect(screen.getByRole('link', { name: /trust score/i })).toBeInTheDocument()
  })

  it('renders the Attestations tab label', () => {
    renderBottomNav()
    expect(screen.getByRole('link', { name: /attestations/i })).toBeInTheDocument()
  })

  it('renders the Transactions tab label', () => {
    renderBottomNav()
    expect(screen.getByRole('link', { name: /transactions/i })).toBeInTheDocument()
  })

  // --- active state updates when route changes ---

  it('marks /dashboard tab active when on /dashboard', () => {
    renderBottomNav('/dashboard')
    expect(screen.getByRole('link', { name: /dashboard/i })).toHaveAttribute('aria-current', 'page')
  })

  it('marks /attestations tab active when on /attestations', () => {
    renderBottomNav('/attestations')
    expect(screen.getByRole('link', { name: /attestations/i })).toHaveAttribute(
      'aria-current',
      'page'
    )
  })

  it('marks /transactions tab active when on /transactions', () => {
    renderBottomNav('/transactions')
    expect(screen.getByRole('link', { name: /transactions/i })).toHaveAttribute(
      'aria-current',
      'page'
    )
  })

  // --- i18n, prefetch, and no runtime style injection ---

  afterEach(async () => {
    vi.restoreAllMocks()
    await i18n.changeLanguage('en')
  })

  it('uses translated visible labels as accessible names and translates the nav landmark', async () => {
    mockIsConnected.current = true
    await loadLocale('es')
    await i18n.changeLanguage('es')
    renderBottomNav('/dashboard')

    expect(screen.getByRole('navigation', { name: 'Navegación inferior' })).toBeInTheDocument()
    const dashboardLink = screen.getByRole('link', { name: 'Panel' })
    expect(dashboardLink).toBeInTheDocument()
    expect(dashboardLink).not.toHaveAttribute('aria-label')
    expect(screen.getByRole('link', { name: 'Bono' })).toBeInTheDocument()
  })

  it('shows lock icon, sr-only suffix, and title on private tabs only when disconnected', () => {
    mockIsConnected.current = false
    renderBottomNav('/dashboard')

    const privatePaths = ['/dashboard', '/bond', '/attestations', '/transactions']
    for (const link of screen.getAllByRole('link')) {
      const href = link.getAttribute('href') ?? ''
      const lockIcon = link.querySelector('svg.bottomNav-lockIcon')
      const srSuffix = link.querySelector('.sr-only')

      if (privatePaths.includes(href)) {
        expect(lockIcon).toBeInTheDocument()
        expect(lockIcon).toHaveAttribute('aria-hidden', 'true')
        expect(srSuffix).toHaveTextContent('(requires wallet)')
        expect(link.getAttribute('title')).toMatch(/\(requires wallet\)$/)
      } else {
        expect(lockIcon).not.toBeInTheDocument()
        expect(srSuffix).not.toBeInTheDocument()
        expect(link).not.toHaveAttribute('title')
      }
    }
  })

  it('shows no lock icon, sr-only suffix, or title on any tab when connected', () => {
    mockIsConnected.current = true
    renderBottomNav('/dashboard')

    for (const link of screen.getAllByRole('link')) {
      expect(link.querySelector('svg.bottomNav-lockIcon')).not.toBeInTheDocument()
      expect(link.querySelector('.sr-only')).not.toBeInTheDocument()
      expect(link).not.toHaveAttribute('title')
    }
  })

  it('preloads route chunks on touch and hover', () => {
    const bondPreloadSpy = vi.spyOn(PRELOADS_BY_PATH, '/bond').mockResolvedValue({
      default: () => null,
    })
    const trustPreloadSpy = vi.spyOn(PRELOADS_BY_PATH, '/trust').mockResolvedValue({
      default: () => null,
    })

    renderBottomNav('/dashboard')

    fireEvent.touchStart(screen.getByRole('link', { name: /bond/i }))
    expect(bondPreloadSpy).toHaveBeenCalledTimes(1)

    fireEvent.mouseEnter(screen.getByRole('link', { name: /trust score/i }))
    expect(trustPreloadSpy).toHaveBeenCalledTimes(1)
  })

  it('does not inject a #bottomNav-breakpoint style element', () => {
    renderBottomNav('/dashboard')
    expect(document.getElementById('bottomNav-breakpoint')).toBeNull()
  })
})
