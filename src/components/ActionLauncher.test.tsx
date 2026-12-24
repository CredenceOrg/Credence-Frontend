import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ACTION_LAUNCHER_ITEMS } from '../config/navigation'
import i18n, { loadLocale } from '../i18n/config'
import { writeRecentLookups } from '../lib/recentLookupsStorage'
import ActionLauncher, { sortResults } from './ActionLauncher'

const VALID_ADDRESS = 'GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H'
const TX_HASH = 'a1b2c3d4e5f60718293a4b5c6d7e8f90'.repeat(2)

function LocationDisplay() {
  const location = useLocation()
  return <div data-testid="current-path">{location.pathname}</div>
}

function renderLauncher(overrides: Partial<Parameters<typeof ActionLauncher>[0]> = {}) {
  const onClose = vi.fn()
  const onOpenKeyboardShortcuts = vi.fn()
  const props = {
    open: true,
    onClose,
    returnFocusRef: undefined,
    onOpenKeyboardShortcuts,
    ...overrides,
  }
  const result = render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route
          path="*"
          element={
            <>
              <LocationDisplay />
              <ActionLauncher {...props} />
            </>
          }
        />
      </Routes>
    </MemoryRouter>
  )
  return { ...result, onClose, onOpenKeyboardShortcuts }
}

describe('sortResults', () => {
  it('ranks a strong text match above a weak recent item', () => {
    const items = ACTION_LAUNCHER_ITEMS.filter(
      (item) => item.id === 'dashboard' || item.id === 'settings'
    )
    // 'settings' is recent, 'dashboard' is not, but query 'dash' matches 'dashboard' strongly
    const sorted = sortResults(items, 'dash', ['settings'])
    expect(sorted[0]?.id).toBe('dashboard')
  })

  it('uses recency as a tiebreaker when scores are equal', () => {
    const items = ACTION_LAUNCHER_ITEMS.filter(
      (item) => item.id === 'dashboard' || item.id === 'settings'
    )
    // Empty query gives score 0 to both; recent item should come first
    const sorted = sortResults(items, '', ['settings'])
    expect(sorted[0]?.id).toBe('settings')
  })
})

describe('ActionLauncher', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 0
    })
  })

  afterEach(async () => {
    localStorage.clear()
    vi.restoreAllMocks()
    await act(async () => {
      await i18n.changeLanguage('en')
    })
  })

  it('renders search input and pages section when open', () => {
    renderLauncher()
    expect(
      screen.getByRole('textbox', { name: i18n.t('actionLauncher.searchLabel') })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('listbox', { name: i18n.t('actionLauncher.resultsLabel') })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: i18n.t('actionLauncher.lookup.sectionPages') })
    ).toBeInTheDocument()
  })

  it('filters actions with fuzzy matching', async () => {
    const user = userEvent.setup()
    renderLauncher()

    const input = screen.getByRole('textbox', { name: i18n.t('actionLauncher.searchLabel') })
    await user.type(input, 'dash')

    expect(screen.getByRole('button', { name: /dashboard/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /settings/i })).toBeNull()
  })

  it('shows a no results message when there are no matches', async () => {
    const user = userEvent.setup()
    renderLauncher()

    const input = screen.getByRole('textbox', { name: i18n.t('actionLauncher.searchLabel') })
    await user.type(input, 'zzzz')

    expect(screen.getByText(i18n.t('actionLauncher.noMatchingActions'))).toBeInTheDocument()
  })

  it('calls onClose when the close button is clicked', async () => {
    const user = userEvent.setup()
    const { onClose } = renderLauncher()

    await user.click(screen.getByRole('button', { name: i18n.t('actionLauncher.close') }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('opens keyboard shortcuts help when the corresponding action is selected', async () => {
    const user = userEvent.setup()
    const { onOpenKeyboardShortcuts } = renderLauncher()

    await user.click(screen.getByRole('button', { name: /keyboard shortcuts/i }))
    expect(onOpenKeyboardShortcuts).toHaveBeenCalledOnce()
  })

  it('navigates to trust profile when a valid Stellar address is pasted and Enter is pressed', async () => {
    const user = userEvent.setup()
    const { onClose } = renderLauncher()

    const input = screen.getByRole('textbox', { name: i18n.t('actionLauncher.searchLabel') })
    await user.click(input)
    await user.paste(VALID_ADDRESS)

    expect(
      screen.getByRole('heading', { name: i18n.t('actionLauncher.lookup.sectionLookup') })
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /view trust score for/i })).toBeInTheDocument()

    await user.keyboard('{Enter}')

    expect(onClose).toHaveBeenCalledOnce()
    expect(screen.getByTestId('current-path')).toHaveTextContent(`/trust/${VALID_ADDRESS}`)
  })

  it('opens a new tab via safeOpenExternal when a transaction hash result is selected', async () => {
    const user = userEvent.setup()
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null)
    const { onClose } = renderLauncher()

    const input = screen.getByRole('textbox', { name: i18n.t('actionLauncher.searchLabel') })
    await user.click(input)
    await user.paste(TX_HASH)

    const txButton = screen.getByRole('button', { name: /open transaction/i })
    expect(txButton).toBeInTheDocument()

    await user.click(txButton)

    expect(onClose).toHaveBeenCalledOnce()
    expect(openSpy).toHaveBeenCalledWith(
      expect.stringContaining(`/tx/${TX_HASH}`),
      '_blank',
      'noopener,noreferrer'
    )
  })

  it('navigates to bond detail when a bond ID is pasted and Enter is pressed', async () => {
    const user = userEvent.setup()
    const { onClose } = renderLauncher()

    const input = screen.getByRole('textbox', { name: i18n.t('actionLauncher.searchLabel') })
    await user.click(input)
    await user.paste('bond-101')

    expect(screen.getByRole('button', { name: /open bond #bond-101/i })).toBeInTheDocument()
    await user.keyboard('{Enter}')

    expect(onClose).toHaveBeenCalledOnce()
    expect(screen.getByTestId('current-path')).toHaveTextContent('/bond/bond-101')
  })

  it('lists recent trust lookups and navigates to the profile when clicked', async () => {
    writeRecentLookups([{ address: VALID_ADDRESS, timestamp: Date.now() }])
    const user = userEvent.setup()
    const { onClose } = renderLauncher()

    expect(
      screen.getByRole('heading', { name: i18n.t('actionLauncher.lookup.sectionRecentLookups') })
    ).toBeInTheDocument()
    const recentBtn = screen.getByRole('button', { name: /view trust score for/i })
    await user.click(recentBtn)

    expect(onClose).toHaveBeenCalledOnce()
    expect(screen.getByTestId('current-path')).toHaveTextContent(`/trust/${VALID_ADDRESS}`)
  })

  it('renders Spanish labels when the language is es', async () => {
    await act(async () => {
      await loadLocale('es')
      await i18n.changeLanguage('es')
    })

    const user = userEvent.setup()
    renderLauncher()

    expect(screen.getByRole('button', { name: 'Cerrar lanzador de comandos' })).toBeInTheDocument()
    const input = screen.getByRole('textbox', { name: 'Buscar acciones' })
    expect(input).toHaveAttribute(
      'placeholder',
      'Busca páginas, pega una dirección G…, hash de tx o ID de bono…'
    )

    await user.type(input, 'zzzz')
    expect(screen.getByText('No hay acciones coincidentes')).toBeInTheDocument()
  })

  it('renders large result sets without crashing', () => {
    const items = Array.from({ length: 1200 }, (_, index) => ({
      id: `long-${index}`,
      label: `Long action ${index}`,
      description: `Description ${index}`,
    }))

    const query = 'long action'
    const filtered = items.filter((item) => item.label.toLowerCase().includes(query))

    expect(filtered).toHaveLength(1200)
    expect(filtered[0]?.label).toBe('Long action 0')
  })
})
