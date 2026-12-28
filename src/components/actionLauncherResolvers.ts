import { explorerUrl } from '../lib/explorerUrl'
import type { CredenceNetwork } from '../lib/networkLabels'
import {
  isValidStellarAddress,
  sanitizeAddressInput,
  truncateAddress,
} from '../lib/stellar'

export type ActionLauncherResolverKind = 'trust-profile' | 'explorer-tx' | 'bond'

export interface ActionLauncherResolvedResult {
  id: string
  kind: ActionLauncherResolverKind
  label: string
  description: string
  to?: string
  href?: string
}

export type ActionLauncherTranslate = (
  key: string,
  options?: Record<string, unknown>
) => string

export interface ResolveQueryContext {
  network: CredenceNetwork
  t?: ActionLauncherTranslate
}

const TX_HASH_REGEX = /^[0-9a-f]{64}$/i
const HASH_BOND_ID_REGEX = /^#(\d{1,12})$/
const NUMERIC_BOND_ID_REGEX = /^(\d{1,12})$/
const PREFIXED_BOND_ID_REGEX = /^(bond-[a-z0-9][a-z0-9_-]{0,63})$/i
const WORD_HASH_BOND_ID_REGEX = /^bond\s*#(\d{1,12})$/i

function translateOrFallback(
  t: ActionLauncherTranslate | undefined,
  key: string,
  fallback: string,
  options?: Record<string, unknown>
): string {
  if (t) {
    const translated = t(key, options)
    if (translated && translated !== key) {
      return translated
    }
  }
  return fallback
}

function truncateTxHash(hash: string): string {
  if (hash.length <= 16) return hash
  return `${hash.slice(0, 8)}…${hash.slice(-6)}`
}

function extractBondId(trimmed: string): string | null {
  const hashMatch = HASH_BOND_ID_REGEX.exec(trimmed)
  if (hashMatch) return hashMatch[1]

  const wordHashMatch = WORD_HASH_BOND_ID_REGEX.exec(trimmed)
  if (wordHashMatch) return wordHashMatch[1]

  const prefixedMatch = PREFIXED_BOND_ID_REGEX.exec(trimmed)
  if (prefixedMatch) return prefixedMatch[1]

  const numericMatch = NUMERIC_BOND_ID_REGEX.exec(trimmed)
  if (numericMatch) return numericMatch[1]

  return null
}

/**
 * Resolves a raw ActionLauncher query into dynamic lookup actions for:
 * - Stellar G... account addresses (including `stellar:` prefix & whitespace)
 * - 64-character hex transaction hashes
 * - Bond IDs (e.g. `42`, `#42`, `bond #42`, `bond-101`)
 */
export function resolveQuery(
  query: string,
  ctx: ResolveQueryContext
): ActionLauncherResolvedResult[] {
  const trimmed = query.trim()
  if (!trimmed) return []

  const results: ActionLauncherResolvedResult[] = []

  // 1. Stellar address lookup
  const sanitizedAddress = sanitizeAddressInput(trimmed)
  if (sanitizedAddress.ok) {
    const candidate = sanitizedAddress.value.trim()
    if (isValidStellarAddress(candidate)) {
      const displayAddress = truncateAddress(candidate)
      results.push({
        id: `lookup-trust-${candidate}`,
        kind: 'trust-profile',
        label: translateOrFallback(
          ctx.t,
          'actionLauncher.lookup.trustScoreLabel',
          `View trust score for ${displayAddress}`,
          { address: displayAddress }
        ),
        description: translateOrFallback(
          ctx.t,
          'actionLauncher.lookup.trustScoreDescription',
          'Open trust profile'
        ),
        to: `/trust/${encodeURIComponent(candidate)}`,
      })
      return results
    }
  }

  // 2. 64-character hex transaction hash lookup
  if (TX_HASH_REGEX.test(trimmed)) {
    const normalizedHash = trimmed.toLowerCase()
    const displayHash = truncateTxHash(normalizedHash)
    const networkName = ctx.network === 'test' ? 'Testnet' : 'Public'
    results.push({
      id: `lookup-tx-${normalizedHash}`,
      kind: 'explorer-tx',
      label: translateOrFallback(
        ctx.t,
        'actionLauncher.lookup.transactionLabel',
        `Open transaction ${displayHash} in explorer`,
        { hash: displayHash }
      ),
      description: translateOrFallback(
        ctx.t,
        'actionLauncher.lookup.transactionDescription',
        `Inspect on Stellar Expert (${networkName})`,
        { network: networkName }
      ),
      href: explorerUrl(ctx.network, normalizedHash, 'tx'),
    })
    return results
  }

  // 3. Bond ID lookup
  const bondId = extractBondId(trimmed)
  if (bondId) {
    results.push({
      id: `lookup-bond-${bondId}`,
      kind: 'bond',
      label: translateOrFallback(
        ctx.t,
        'actionLauncher.lookup.bondLabel',
        `Open bond #${bondId}`,
        { id: bondId }
      ),
      description: translateOrFallback(
        ctx.t,
        'actionLauncher.lookup.bondDescription',
        'View bond details'
      ),
      to: `/bond/${encodeURIComponent(bondId)}`,
    })
  }

  return results
}
