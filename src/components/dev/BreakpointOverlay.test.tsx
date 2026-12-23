import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import BreakpointOverlay from './BreakpointOverlay'
import { LOCAL_STORAGE_KEYS } from '../../config/constants'

describe('BreakpointOverlay', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('renders nothing and does not touch localStorage in production', () => {
    vi.stubEnv('DEV', false)
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem')
    const { container } = render(<BreakpointOverlay />)
    expect(container.innerHTML).toBe('')
    expect(localStorage.getItem(LOCAL_STORAGE_KEYS.DEV_BREAKPOINTS)).toBeNull()
    expect(setItemSpy).not.toHaveBeenCalled()
    setItemSpy.mockRestore()
  })

  it('renders the overlay by default in dev mode', () => {
    render(<BreakpointOverlay />)
    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /hide breakpoints/i })).toBeInTheDocument()
  })

  it('toggles visibility and saves to localStorage', () => {
    render(<BreakpointOverlay />)

    // Default is visible
    expect(screen.getByRole('status')).toBeInTheDocument()

    // Click close button
    const closeBtn = screen.getByRole('button', { name: /hide breakpoints/i })
    fireEvent.click(closeBtn)

    // Now the toggle button should be visible
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /show breakpoints/i })).toBeInTheDocument()
    expect(localStorage.getItem(LOCAL_STORAGE_KEYS.DEV_BREAKPOINTS)).toBe('false')

    // Click toggle button to show again
    const showBtn = screen.getByRole('button', { name: /show breakpoints/i })
    fireEvent.click(showBtn)

    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(localStorage.getItem(LOCAL_STORAGE_KEYS.DEV_BREAKPOINTS)).toBe('true')
  })

  it('respects initial localStorage value', () => {
    localStorage.setItem(LOCAL_STORAGE_KEYS.DEV_BREAKPOINTS, 'false')
    render(<BreakpointOverlay />)

    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /show breakpoints/i })).toBeInTheDocument()
  })
})
