// Browser-safe stand-in for @stellar/freighter-api, used only by the Playwright
// dev server when E2E_MOCK_WALLET=true (see vite.config.ts). Mirrors the shape of
// src/test/__mocks__/freighter-api.stub.ts but simulates a *connectable* wallet
// instead of an always-disconnected one, so e2e specs can drive the real
// "Connect wallet" button through src/hooks/useWallet.ts without a browser
// extension installed. Never bundled into a production build.
export const MOCK_WALLET_ADDRESS = 'GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H'

export const isConnected = async () => ({ isConnected: true })
// False so the silent session-restore effect in useWallet doesn't auto-populate
// the address on mount — tests exercise the explicit "Connect wallet" click.
export const isAllowed = async () => ({ isAllowed: false })
export const requestAccess = async () => ({ address: MOCK_WALLET_ADDRESS, error: null })
export const getAddress = async () => ({ address: MOCK_WALLET_ADDRESS, error: null })
export const getNetwork = async () => ({
  network: 'PUBLIC',
  networkPassphrase: 'Public Global Stellar Network ; September 2015',
  error: null,
})

// --- Network / Account switching controls for tests ---
let mockNetwork: 'PUBLIC' | 'TESTNET' = 'PUBLIC'
let mockAddress: string = MOCK_WALLET_ADDRESS

export const setMockNetwork = (network: 'PUBLIC' | 'TESTNET') => {
  mockNetwork = network
}

export const setMockAddress = (address: string) => {
  mockAddress = address
}

export const requestAccess = async () => ({
  address: mockAddress,
  error: null,
})

export const getNetwork = async () => ({
  network: mockNetwork,
  networkPassphrase:
    mockNetwork === 'PUBLIC'
      ? 'Public Global Stellar Network ; September 2015'
      : 'Test Global Stellar Network ; March 2015',
  error: null,
})

export const signTransaction = async () => ({ signedTxXdr: '', error: null })

export class WatchWalletChanges {
  watch(_cb: unknown) {}
  stop() {}
}
