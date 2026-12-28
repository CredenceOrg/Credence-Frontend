import type { CredenceNetwork } from '../lib/networkLabels'
import type {
  SignTransactionOptions,
  WalletAdapter,
  WalletConnectResult,
  WalletSignResult,
  WalletWatcherHandle,
  WalletChangeEvent,
} from '../lib/wallet/adapter'

export function createWalletAdapterStub(args: {
  id: string
  name?: string
  address?: string | null
  network?: CredenceNetwork | null
  signResult?: WalletSignResult
}): WalletAdapter & { signCalls: Array<{ xdr: string; opts?: SignTransactionOptions }> } {
  const signCalls: Array<{ xdr: string; opts?: SignTransactionOptions }> = []
  return {
    id: args.id,
    name: args.name ?? args.id,
    installUrl: 'https://example.com',
    signCalls,
    isInstalled: async () => true,
    connect: async (): Promise<WalletConnectResult> => ({
      ok: true,
      address: args.address ?? 'GADDR',
    }),
    getAddress: async () => args.address ?? 'GADDR',
    getNetwork: async () => args.network ?? 'public',
    signTransaction: async (
      xdr: string,
      opts?: SignTransactionOptions
    ): Promise<WalletSignResult> => {
      signCalls.push({ xdr, opts })
      return args.signResult ?? { ok: true, signedTxXdr: 'SIGNED_XDR' }
    },
    disconnect: async () => undefined,
    watchChanges: async (
      _onChange: (event: WalletChangeEvent) => void
    ): Promise<WalletWatcherHandle | null> => null,
  }
}
