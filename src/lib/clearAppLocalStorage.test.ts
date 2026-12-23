import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAppLocalStorage } from './clearAppLocalStorage'

describe('clearAppLocalStorage (deprecated alias of purgeSessionStorage)', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('removes session keys but keeps device preferences and foreign keys', () => {
    localStorage.setItem('credence:settings', JSON.stringify({ theme: 'dark' }))
    localStorage.setItem('credence:onboarding:step', '3')
    localStorage.setItem('credence:wallet-session', '{}')
    localStorage.setItem('other-key', 'keep-me')
    clearAppLocalStorage()
    expect(localStorage.getItem('credence:settings')).toBe(JSON.stringify({ theme: 'dark' }))
    expect(localStorage.getItem('credence:onboarding:step')).toBe('3')
    expect(localStorage.getItem('credence:wallet-session')).toBeNull()
    expect(localStorage.getItem('other-key')).toBe('keep-me')
  })

  it('never wipes all of localStorage', () => {
    const clear = vi.spyOn(Storage.prototype, 'clear')
    clearAppLocalStorage()
    expect(clear).not.toHaveBeenCalled()
  })

  it('does not throw when storage removal throws', () => {
    localStorage.setItem('credence:wallet-session', '{}')
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('Storage unavailable')
    })
    expect(() => clearAppLocalStorage()).not.toThrow()
  })

  it('does nothing when window is undefined (SSR)', () => {
    vi.stubGlobal('window', undefined)
    expect(() => clearAppLocalStorage()).not.toThrow()
  })
})
