import { test as base, expect, type Page, type Route } from '@playwright/test'
import { API_BASE_URL } from '../../src/api/client'
import type {
  ActivityItem,
  ActivityList,
  ApiMessageResponse,
  Attestation,
  AttestationList,
  Bond,
  BondList,
  SubmitAttestationRequest,
  Transaction,
  TransactionList,
  TrustScore,
  TrustScoreHistory,
  TrustScoreHistoryPoint,
} from '../../src/api/types'
import {
  buildActivityList,
  buildApiMessage,
  buildAttestation,
  buildAttestationList,
  buildBondList,
  buildHorizonAccount,
  buildHorizonOperationsResponse,
  buildTrustScoreHistory,
  buildTransactionList,
  DEFAULT_WALLET_ADDRESS,
  type HorizonOperationRecord,
  type HorizonTransactionRecord,
} from './builders'

export interface RouteRequestContext {
  cursor: string | null
  limit: string | null
  url: URL
}

export interface ApiScenario {
  bonds?: BondList | Bond[] | ((request: RouteRequestContext) => BondList)
  bondById?: Record<string, Bond | null>
  trustScore?: TrustScore | null | ((address: string) => TrustScore | null)
  history?:
    | TrustScoreHistory
    | TrustScoreHistoryPoint[]
    | ((address: string) => TrustScoreHistory | null)
  transactions?:
    | TransactionList
    | Transaction[]
    | ((request: RouteRequestContext) => TransactionList)
  activity?: ActivityList | ActivityItem[] | ((address: string) => ActivityList)
  attestations?:
    | AttestationList
    | Attestation[]
    | ((request: RouteRequestContext) => AttestationList)
  onAttestationSubmit?: (payload: SubmitAttestationRequest) => Attestation
  horizonBalance?: string | null
  horizonTransactions?: Record<string, HorizonTransactionRecord | null>
  horizonOperations?: Record<string, HorizonOperationRecord[]>
}

export interface FailOptions {
  method?: string
  body?: ApiMessageResponse
  once?: boolean
}

export interface DelayOptions {
  method?: string
  once?: boolean
}

interface FailureRule {
  pattern: string | RegExp
  status: number
  method?: string
  body: ApiMessageResponse
  once: boolean
}

interface DelayRule {
  pattern: string | RegExp
  ms: number
  method?: string
  once: boolean
}

export interface ApiFixture {
  /** Merge typed API and Horizon response builders into the active scenario. */
  use(scenario: ApiScenario): void
  /** Force requests matching `path` (relative to API_BASE_URL, or RegExp) to fail. */
  fail(path: string | RegExp, status: number, options?: FailOptions): void
  /** Delay requests matching `path` (relative to API_BASE_URL, or RegExp) by `ms`. */
  delay(path: string | RegExp, ms: number, options?: DelayOptions): void
  /** Clear registered `fail` and `delay` overrides. */
  clearOverrides(): void
  /** Configure the Horizon account USDC balance stub (`null` returns no balances). */
  mockHorizonBalance(balance?: string | null): void
  /** Configure Horizon transaction detail and operations stubs for a transaction hash. */
  mockHorizonTransaction(
    hash: string,
    transaction: HorizonTransactionRecord | null,
    operations?: HorizonOperationRecord[]
  ): void
  /** Recorded mutation payloads captured by the fixture. */
  readonly submissions: {
    attestations: SubmitAttestationRequest[]
  }
}

const API_BASE = API_BASE_URL || '/api'
const HORIZON_ORIGIN = 'https://horizon.stellar.org'

function normalizeApiPath(path: string): string {
  const withoutQuery = path.split('?')[0] ?? path
  if (withoutQuery.startsWith(API_BASE)) {
    const stripped = withoutQuery.slice(API_BASE.length)
    return stripped.startsWith('/') ? stripped : `/${stripped}`
  }
  return withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function matchesPattern(pathname: string, pattern: string | RegExp): boolean {
  if (pattern instanceof RegExp) {
    return pattern.test(pathname)
  }
  const normalized = normalizeApiPath(pattern)
  if (!normalized.includes('*')) {
    return pathname === normalized
  }
  const regexSource = normalized
    .split('**')
    .map((segment) => segment.split('*').map(escapeRegex).join('[^/]*'))
    .join('.*')
  return new RegExp(`^${regexSource}$`).test(pathname)
}

function defaultErrorMessage(status: number): string {
  if (status === 404) return 'Resource not found.'
  if (status === 401) return 'Unauthorized.'
  if (status === 429) return 'Too many requests.'
  if (status >= 500) return 'Internal server error'
  return `Request failed with status ${status}`
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function extractRequestContext(url: URL): RouteRequestContext {
  return {
    cursor: url.searchParams.get('cursor'),
    limit: url.searchParams.get('limit'),
    url,
  }
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function toListResponse<T, L extends { items: T[] }>(
  source: L | T[] | ((ctx: RouteRequestContext) => L) | undefined,
  ctx: RouteRequestContext,
  wrap: (items: T[]) => L
): L {
  if (typeof source === 'function') {
    return source(ctx)
  }
  if (Array.isArray(source)) {
    return wrap(source)
  }
  if (source !== undefined) {
    return source
  }
  return wrap([])
}

function findBondById(
  scenario: ApiScenario,
  id: string
): Bond | null {
  if (scenario.bondById && Object.prototype.hasOwnProperty.call(scenario.bondById, id)) {
    return scenario.bondById[id] ?? null
  }
  if (Array.isArray(scenario.bonds)) {
    return scenario.bonds.find((bond) => bond.id === id) ?? null
  }
  if (scenario.bonds && typeof scenario.bonds !== 'function') {
    return scenario.bonds.items.find((bond) => bond.id === id) ?? null
  }
  return null
}

function createApiController(page: Page): {
  api: ApiFixture
  install: () => Promise<void>
} {
  let scenario: ApiScenario = {
    horizonBalance: null,
  }
  const failureRules: FailureRule[] = []
  const delayRules: DelayRule[] = []
  const submissions: ApiFixture['submissions'] = {
    attestations: [],
  }

  const consumeDelay = (apiPath: string, method: string): number => {
    let totalMs = 0
    for (let index = delayRules.length - 1; index >= 0; index -= 1) {
      const rule = delayRules[index]
      if (rule.method && rule.method !== method) continue
      if (!matchesPattern(apiPath, rule.pattern)) continue
      totalMs += rule.ms
      if (rule.once) delayRules.splice(index, 1)
    }
    return totalMs
  }

  const consumeFailure = (apiPath: string, method: string): FailureRule | null => {
    for (let index = failureRules.length - 1; index >= 0; index -= 1) {
      const rule = failureRules[index]
      if (rule.method && rule.method !== method) continue
      if (!matchesPattern(apiPath, rule.pattern)) continue
      if (rule.once) failureRules.splice(index, 1)
      return rule
    }
    return null
  }

  const handleApiRoute = async (route: Route) => {
    const request = route.request()
    const url = new URL(request.url())
    const apiPath = normalizeApiPath(url.pathname)
    const method = request.method().toUpperCase()
    const ctx = extractRequestContext(url)

    const delayMs = consumeDelay(apiPath, method)
    if (delayMs > 0) {
      await wait(delayMs)
    }

    const failure = consumeFailure(apiPath, method)
    if (failure) {
      await route.fulfill({
        status: failure.status,
        contentType: 'application/json',
        json: failure.body,
      })
      return
    }

    if (apiPath === '/bonds' && method === 'GET') {
      await route.fulfill({
        json: toListResponse(scenario.bonds, ctx, buildBondList),
      })
      return
    }

    const bondDetailMatch = /^\/bonds\/([^/]+)$/.exec(apiPath)
    if (bondDetailMatch && method === 'GET') {
      const id = safeDecode(bondDetailMatch[1])
      const bond = findBondById(scenario, id)
      if (!bond) {
        await route.fulfill({
          status: 404,
          json: buildApiMessage('Bond not found.'),
        })
        return
      }
      await route.fulfill({ json: bond })
      return
    }

    const historyMatch = /^\/trust-score\/([^/]+)\/history$/.exec(apiPath)
    if (historyMatch && method === 'GET') {
      const address = safeDecode(historyMatch[1])
      let history: TrustScoreHistory | null
      if (typeof scenario.history === 'function') {
        history = scenario.history(address)
      } else if (Array.isArray(scenario.history)) {
        history = buildTrustScoreHistory({ address, points: scenario.history })
      } else if (scenario.history !== undefined) {
        history = scenario.history
      } else {
        history = buildTrustScoreHistory({ address, points: [] })
      }
      if (!history) {
        await route.fulfill({
          status: 404,
          json: buildApiMessage('Trust score history not found.'),
        })
        return
      }
      await route.fulfill({ json: history })
      return
    }

    const trustScoreMatch = /^\/trust-score\/([^/]+)$/.exec(apiPath)
    if (trustScoreMatch && method === 'GET') {
      const address = safeDecode(trustScoreMatch[1])
      const trustScore =
        typeof scenario.trustScore === 'function'
          ? scenario.trustScore(address)
          : scenario.trustScore
      if (!trustScore) {
        await route.fulfill({
          status: 404,
          json: buildApiMessage('Trust score not found.'),
        })
        return
      }
      await route.fulfill({ json: trustScore })
      return
    }

    if (apiPath === '/transactions' && method === 'GET') {
      await route.fulfill({
        json: toListResponse(scenario.transactions, ctx, buildTransactionList),
      })
      return
    }

    const activityMatch = /^\/activity\/([^/]+)$/.exec(apiPath)
    if (activityMatch && method === 'GET') {
      const address = safeDecode(activityMatch[1])
      let activity: ActivityList
      if (typeof scenario.activity === 'function') {
        activity = scenario.activity(address)
      } else if (Array.isArray(scenario.activity)) {
        activity = buildActivityList(scenario.activity)
      } else if (scenario.activity !== undefined) {
        activity = scenario.activity
      } else {
        activity = buildActivityList([])
      }
      await route.fulfill({ json: activity })
      return
    }

    if (apiPath === '/attestations' && method === 'GET') {
      await route.fulfill({
        json: toListResponse(scenario.attestations, ctx, buildAttestationList),
      })
      return
    }

    if (apiPath === '/attestations' && method === 'POST') {
      const payload = request.postDataJSON() as SubmitAttestationRequest
      submissions.attestations.push(payload)
      const created = scenario.onAttestationSubmit
        ? scenario.onAttestationSubmit(payload)
        : buildAttestation({
            id: `attestation-created-${submissions.attestations.length}`,
            subject: payload.subject,
            type: payload.type,
            evidence: payload.evidence,
            actor: DEFAULT_WALLET_ADDRESS,
            status: 'accepted',
          })
      await route.fulfill({
        status: 201,
        json: created,
      })
      return
    }

    if (apiPath === '/settings' && method === 'PATCH') {
      await route.fulfill({ status: 204 })
      return
    }

    await route.fulfill({
      status: 404,
      json: buildApiMessage(`No mock handler for ${method} ${apiPath}`),
    })
  }

  const handleHorizonRoute = async (route: Route) => {
    const url = new URL(route.request().url())
    const pathname = url.pathname

    if (pathname.startsWith('/accounts/')) {
      await route.fulfill({
        json: buildHorizonAccount(scenario.horizonBalance ?? null),
      })
      return
    }

    const opsMatch = /^\/transactions\/([^/]+)\/operations$/.exec(pathname)
    if (opsMatch) {
      const hash = safeDecode(opsMatch[1])
      const records = scenario.horizonOperations?.[hash] ?? []
      await route.fulfill({
        json: buildHorizonOperationsResponse(records),
      })
      return
    }

    const txMatch = /^\/transactions\/([^/]+)$/.exec(pathname)
    if (txMatch) {
      const hash = safeDecode(txMatch[1])
      const tx = scenario.horizonTransactions?.[hash] ?? null
      if (!tx) {
        await route.fulfill({ status: 404, body: 'not found' })
        return
      }
      await route.fulfill({ json: tx })
      return
    }

    await route.fulfill({ status: 404, body: 'not found' })
  }

  const api: ApiFixture = {
    use(nextScenario) {
      scenario = {
        ...scenario,
        ...nextScenario,
        bondById: nextScenario.bondById
          ? { ...scenario.bondById, ...nextScenario.bondById }
          : scenario.bondById,
        horizonTransactions: nextScenario.horizonTransactions
          ? { ...scenario.horizonTransactions, ...nextScenario.horizonTransactions }
          : scenario.horizonTransactions,
        horizonOperations: nextScenario.horizonOperations
          ? { ...scenario.horizonOperations, ...nextScenario.horizonOperations }
          : scenario.horizonOperations,
      }
    },

    fail(path, status, options = {}) {
      failureRules.push({
        pattern: path,
        status,
        method: options.method?.toUpperCase(),
        body: options.body ?? buildApiMessage(defaultErrorMessage(status)),
        once: options.once ?? false,
      })
    },

    delay(path, ms, options = {}) {
      delayRules.push({
        pattern: path,
        ms,
        method: options.method?.toUpperCase(),
        once: options.once ?? false,
      })
    },

    clearOverrides() {
      failureRules.length = 0
      delayRules.length = 0
    },

    mockHorizonBalance(balance = '5000.0000000') {
      scenario = { ...scenario, horizonBalance: balance }
    },

    mockHorizonTransaction(hash, transaction, operations = []) {
      scenario = {
        ...scenario,
        horizonTransactions: {
          ...scenario.horizonTransactions,
          [hash]: transaction,
        },
        horizonOperations: {
          ...scenario.horizonOperations,
          [hash]: operations,
        },
      }
    },

    submissions,
  }

  const install = async () => {
    await page.route(
      (url) => url.pathname === API_BASE || url.pathname.startsWith(`${API_BASE}/`),
      handleApiRoute
    )
    await page.route(
      (url) => url.origin === HORIZON_ORIGIN,
      handleHorizonRoute
    )
  }

  return { api, install }
}

export const test = base.extend<{ api: ApiFixture }>({
  api: async ({ page }, provide) => {
    const controller = createApiController(page)
    await controller.install()
    await provide(controller.api)
  },
})

export { expect }
export type { Page }
export * from './builders'
