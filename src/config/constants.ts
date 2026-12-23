export const LOCAL_STORAGE_KEYS = {
  DEV_BREAKPOINTS: 'credence:dev:breakpoints',
} as const

export const BETA_RIBBON_LABEL = 'Beta'

/** Timeouts for wallet adapter calls, in milliseconds. */
export const WALLET_CONNECT_TIMEOUT_MS = 60_000
export const WALLET_READ_TIMEOUT_MS = 5_000
export const WALLET_SIGN_TIMEOUT_MS = 120_000
