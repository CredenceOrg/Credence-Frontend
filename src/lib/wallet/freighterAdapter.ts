import {
  WALLET_CONNECT_TIMEOUT_MS,
  WALLET_READ_TIMEOUT_MS,
  WALLET_SIGN_TIMEOUT_MS,
} from '../../config/constants'
import {
  checkFreighterInstalled,
  createWalletWatcher,
  fetchFreighterAddress,
  fetchFreighterNetwork,
  requestFreighterAccess,
  signFreighterTransaction,
} from '../freighterClient'
import {
  withAdapterTimeout,
  type SignTransactionOptions,
  type WalletAdapter,
  type WalletChangeEvent,
  type WalletConnectResult,
  type WalletSignResult,
  type WalletWatcherHandle,
} from './adapter'

export const FREIGHTER_ADAPTER_ID = 'freighter'
const FREIGHTER_ADAPTER_INSTALL_URL = 'https://www.freighter.app/'

/**
 * WalletAdapter implementation backed by the Freighter browser extension.
 *
 * Delegates to `freighterClient` so existing mocks and tests continue to work unchanged.
 * Every call is time-bounded so a hung extension cannot leave the UI pending.
 */
export const freighterAdapter: WalletAdapter = {
  id: FREIGHTER_ADAPTER_ID,
  name: 'Freighter',
  installUrl: FREIGHTER_ADAPTER_INSTALL_URL,

  isInstalled: () =>
    withAdapterTimeout(checkFreighterInstalled(), WALLET_READ_TIMEOUT_MS, () => false),

  connect: (): Promise<WalletConnectResult> =>
    withAdapterTimeout<WalletConnectResult>(
      requestFreighterAccess(),
      WALLET_CONNECT_TIMEOUT_MS,
      () => ({
        ok: false,
        code: 'timeout',
        message: 'Freighter did not respond in time. Please try again.',
      })
    ),

  getAddress: () => withAdapterTimeout(fetchFreighterAddress(), WALLET_READ_TIMEOUT_MS, () => null),

  getNetwork: () => withAdapterTimeout(fetchFreighterNetwork(), WALLET_READ_TIMEOUT_MS, () => null),

  signTransaction: (xdr: string, opts?: SignTransactionOptions): Promise<WalletSignResult> =>
    withAdapterTimeout<WalletSignResult>(
      signFreighterTransaction(xdr, opts),
      WALLET_SIGN_TIMEOUT_MS,
      () => ({
        ok: false,
        code: 'timeout',
        message: 'Freighter did not respond in time. Please try again.',
      })
    ),

  disconnect: () => {
    // Freighter does not expose a programmatic disconnect API.
  },

  watchChanges: (
    onChange: (event: WalletChangeEvent) => void
  ): Promise<WalletWatcherHandle | null> =>
    withAdapterTimeout(createWalletWatcher(onChange), WALLET_READ_TIMEOUT_MS, () => null),
}
