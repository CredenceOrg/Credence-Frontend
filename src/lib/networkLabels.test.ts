import { describe, expect, it } from 'vitest'
import {
  NETWORK_LABELS,
  getNetworkLabel,
  getNetworkPassphrase,
  networkFromPassphrase,
} from './networkLabels'

describe('getNetworkPassphrase', () => {
  it('returns the Stellar public network passphrase', () => {
    expect(getNetworkPassphrase('public')).toBe('Public Global Stellar Network ; September 2015')
  })

  it('returns the Stellar test network passphrase', () => {
    expect(getNetworkPassphrase('test')).toBe('Test SDF Network ; September 2015')
  })
})

describe('networkFromPassphrase', () => {
  it('resolves known passphrases exactly', () => {
    expect(networkFromPassphrase('Public Global Stellar Network ; September 2015')).toBe('public')
    expect(networkFromPassphrase('Test SDF Network ; September 2015')).toBe('test')
  })

  it('returns null for unknown or missing passphrases', () => {
    expect(networkFromPassphrase('Standalone Network ; February 2017')).toBeNull()
    expect(networkFromPassphrase('')).toBeNull()
    expect(networkFromPassphrase(undefined)).toBeNull()
  })
})

describe('networkLabels', () => {
  it('defines labels for both public and test networks', () => {
    expect(NETWORK_LABELS).toEqual({
      public: 'Public (Mainnet)',
      test: 'Test (Testnet)',
    })
  })

  it('returns the public network label from getNetworkLabel', () => {
    expect(getNetworkLabel('public')).toBe('Public (Mainnet)')
  })

  it('returns the test network label from getNetworkLabel', () => {
    expect(getNetworkLabel('test')).toBe('Test (Testnet)')
  })
})
