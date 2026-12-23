import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import en from '../i18n/locales/en.json'
import es from '../i18n/locales/es.json'
import CreateBondFlow from './CreateBondFlow'
import { clearDraft, readDraft, writeDraft } from './createBondDraft'
import { classifyStorageKey } from '../lib/storageRegistry'
import { useWallet } from '../context/WalletContext'
import { useUsdcBalance } from '../hooks/useUsdcBalance'

vi.mock('../context/WalletContext', () => ({ useWallet: vi.fn() }))
vi.mock('../hooks/useUsdcBalance', () => ({ useUsdcBalance: vi.fn() }))
vi.mock('./ToastProvider', () => ({ useToast: () => ({ addToast: vi.fn() }) }))
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => false }))

const key = 'credence:bond-draft:v1:public:wallet-A'
let wallet: ReturnType<typeof useWallet>
let funding: ReturnType<typeof useUsdcBalance>
const i18n = createInstance()
void i18n.init({ lng: 'en', resources: { en: { translation: en }, es: { translation: es } } })
const view = (onComplete?: () => void | Promise<void>) => (
  <I18nextProvider i18n={i18n}>
    <CreateBondFlow onComplete={onComplete} />
  </I18nextProvider>
)
const next = () => fireEvent.click(screen.getByRole('button', { name: /^Next$/ }))
const tick = (ms = 300) => act(() => vi.advanceTimersByTime(ms))
const input = (amount: string) =>
  fireEvent.change(screen.getByPlaceholderText('0'), { target: { value: amount } })
const seed = (values = { amount: '100', duration: 90, step: 4 }) =>
  writeDraft('wallet-A', 'public', values)

beforeEach(() => {
  vi.useFakeTimers()
  sessionStorage.clear()
  localStorage.clear()
  void i18n.changeLanguage('en')
  wallet = {
    address: 'wallet-A',
    network: 'public',
    isConnected: true,
    isReauthRequired: vi.fn(() => false),
    requestReauth: vi.fn(async () => false),
  } as unknown as ReturnType<typeof useWallet>
  funding = {
    balance: 1000,
    status: 'ready',
    error: null,
    refetch: vi.fn(),
    isReauthRequired: false,
  }
  vi.mocked(useWallet).mockImplementation(() => wallet)
  vi.mocked(useUsdcBalance).mockImplementation(() => funding)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  sessionStorage.clear()
  localStorage.clear()
})

describe('wallet-scoped bond drafts', () => {
  it('registers the draft prefix as wallet-scoped storage', () => {
    expect(classifyStorageKey(key)).toBe('wallet-scoped')
  })

  it('debounces the latest amount, duration and step into a minimal draft', () => {
    render(view())
    input('10')
    tick(299)
    expect(sessionStorage.getItem(key)).toBeNull()
    input('100')
    tick(299)
    expect(sessionStorage.getItem(key)).toBeNull()
    tick(1)
    expect(JSON.parse(sessionStorage.getItem(key)!)).toEqual({
      amount: '100',
      duration: null,
      step: 1,
      updatedAt: Date.now(),
    })
    next()
    fireEvent.click(screen.getByRole('button', { name: '90 Days' }))
    next()
    tick()
    expect(readDraft('wallet-A', 'public')).toMatchObject({ amount: '100', duration: 90, step: 3 })
  })

  it('offers a draft after remount without overwriting it before the user chooses', () => {
    const first = render(view())
    input('100')
    tick()
    first.unmount()
    render(view())
    expect(screen.getByRole('button', { name: en.bond.draft.resume })).toBeInTheDocument()
    expect(screen.getByPlaceholderText('0')).toBeDisabled()
    tick(1000)
    expect(readDraft('wallet-A', 'public')?.amount).toBe('100')
  })

  it('resumes valid fields at the saved step without restoring consent', () => {
    seed()
    render(view())
    fireEvent.click(screen.getByRole('button', { name: en.bond.draft.resume }))
    expect(screen.getByRole('heading', { name: /Step 4/ })).toBeInTheDocument()
    expect(screen.getByRole('checkbox')).not.toBeChecked()
    expect(screen.getByRole('button', { name: /Confirm & Create Bond/ })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByTestId('review-bond-amount')).toHaveTextContent('100 USDC')
    expect(screen.getByTestId('review-duration')).toHaveTextContent('90 Days')
  })

  it.each(['balance', 'loading', 'expired-session', 'invalid-amount'])(
    'returns to amount entry when %s invalidates a previous step',
    (reason) => {
      seed({ amount: reason === 'invalid-amount' ? '0' : '100', duration: 90, step: 4 })
      if (reason === 'balance') funding.balance = 50
      if (reason === 'loading') funding.status = 'loading'
      if (reason === 'expired-session') vi.mocked(wallet.isReauthRequired).mockReturnValue(true)
      render(view())
      fireEvent.click(screen.getByRole('button', { name: en.bond.draft.resume }))
      expect(screen.getByRole('heading', { name: /Step 1/ })).toBeInTheDocument()
      expect(screen.getByPlaceholderText('0')).toHaveValue(
        reason === 'invalid-amount' ? '0.00' : '100.00'
      )
    }
  )

  it('returns to duration selection when a saved later step lacks a duration', () => {
    writeDraft('wallet-A', 'public', { amount: '100', duration: null, step: 4 })
    render(view())
    fireEvent.click(screen.getByRole('button', { name: en.bond.draft.resume }))
    expect(screen.getByRole('heading', { name: /Step 2/ })).toBeInTheDocument()
  })

  it('starts over and does not recreate a cleared draft with empty fields', () => {
    seed()
    render(view())
    fireEvent.click(screen.getByRole('button', { name: en.bond.draft.startOver }))
    tick()
    expect(sessionStorage.getItem(key)).toBeNull()
    expect(screen.getByPlaceholderText('0')).toHaveValue('')
    expect(screen.queryByRole('button', { name: en.bond.draft.resume })).toBeNull()
  })

  it.each(['wallet', 'network'])('does not offer or overwrite a different %s draft', (scope) => {
    seed()
    if (scope === 'wallet') wallet.address = 'wallet-B'
    else wallet.network = 'test'
    render(view())
    expect(screen.queryByRole('button', { name: en.bond.draft.resume })).toBeNull()
    input('200')
    tick()
    expect(readDraft('wallet-A', 'public')?.amount).toBe('100')
    expect(readDraft(wallet.address, wallet.network!)?.amount).toBe('200')
  })

  it('cancels an old wallet debounce before initializing the new wallet', () => {
    const tree = render(view())
    input('100')
    wallet = { ...wallet, address: 'wallet-B' }
    tree.rerender(view())
    tick()
    expect(readDraft('wallet-B', 'public')).toBeNull()
    expect(screen.getByPlaceholderText('0')).toHaveValue('')
  })

  it('cancels pending saves while disconnected without deleting a re-auth draft', () => {
    const tree = render(view())
    input('100')
    tick()
    input('200')
    wallet = { ...wallet, isConnected: false, address: '' }
    tree.rerender(view())
    tick()
    expect(readDraft('wallet-A', 'public')?.amount).toBe('100')
  })

  it('freezes saves while signing and clears the original draft on late success', async () => {
    seed()
    let resolve!: () => void
    const complete = vi.fn(
      () =>
        new Promise<void>((yes) => {
          resolve = yes
        })
    )
    const tree = render(view(complete))
    fireEvent.click(screen.getByRole('button', { name: en.bond.draft.resume }))
    fireEvent.click(screen.getByRole('checkbox'))
    const before = sessionStorage.getItem(key)
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Create Bond/ }))
    tick(1000)
    expect(complete).toHaveBeenCalledOnce()
    expect(sessionStorage.getItem(key)).toBe(before)
    tree.unmount()
    writeDraft('wallet-B', 'public', { amount: '500', duration: 30, step: 2 })
    await act(async () => resolve())
    expect(sessionStorage.getItem(key)).toBeNull()
    expect(readDraft('wallet-B', 'public')?.amount).toBe('500')
  })

  it('does not recreate the draft after a successful mounted submission', async () => {
    seed()
    render(view(async () => {}))
    fireEvent.click(screen.getByRole('button', { name: en.bond.draft.resume }))
    fireEvent.click(screen.getByRole('checkbox'))
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: /Confirm & Create Bond/ }))
    )
    tick()
    expect(sessionStorage.getItem(key)).toBeNull()
    expect(screen.getByPlaceholderText('0')).toHaveValue('')
  })

  it('retains a retryable draft after a rejected submission', async () => {
    seed()
    render(
      view(async () => {
        throw new Error('rejected')
      })
    )
    fireEvent.click(screen.getByRole('button', { name: en.bond.draft.resume }))
    fireEvent.click(screen.getByRole('checkbox'))
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: /Confirm & Create Bond/ }))
    )
    tick()
    expect(readDraft('wallet-A', 'public')).toMatchObject({ amount: '100', duration: 90, step: 4 })
  })

  it('renders the resume actions in Spanish', () => {
    seed()
    void i18n.changeLanguage('es')
    render(view())
    expect(screen.getByRole('button', { name: es.bond.draft.resume })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: es.bond.draft.startOver })).toBeInTheDocument()
  })

  it.each(['expired', 'corrupt', 'bad-shape', 'future'])(
    'removes a %s draft without offering it',
    (kind) => {
      const record = { amount: '100', duration: 90, step: 3, updatedAt: Date.now() }
      if (kind === 'expired') record.updatedAt -= 24 * 60 * 60 * 1000
      if (kind === 'future') record.updatedAt += 1
      if (kind === 'bad-shape') record.step = 9
      sessionStorage.setItem(key, kind === 'corrupt' ? '{' : JSON.stringify(record))
      render(view())
      expect(screen.queryByRole('button', { name: en.bond.draft.resume })).toBeNull()
      expect(sessionStorage.getItem(key)).toBeNull()
    }
  )

  it('rechecks expiry when a user leaves the resume banner open', () => {
    seed()
    render(view())
    tick(24 * 60 * 60 * 1000)
    fireEvent.click(screen.getByRole('button', { name: en.bond.draft.resume }))
    expect(screen.getByPlaceholderText('0')).toHaveValue('')
    expect(sessionStorage.getItem(key)).toBeNull()
  })

  it('tolerates unavailable storage for read, write and cleanup', () => {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error('storage denied')
      })
    }
    expect(() => {
      expect(readDraft('wallet-A', 'public')).toBeNull()
      seed()
      clearDraft('wallet-A', 'public')
    }).not.toThrow()
  })
})
