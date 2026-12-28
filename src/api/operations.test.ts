import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apiFetch } from './client'
import * as operationsModule from './operations'
import {
  apiOperationValidators,
  apiOperations,
  getActivity,
  getBond,
  getTrustScore,
  getTrustScoreHistory,
  listAttestations,
  listBonds,
  listTransactions,
  submitAttestation,
  updateSettings,
} from './operations'
import {
  validateActivityList,
  validateAttestation,
  validateAttestationList,
  validateBond,
  validateBondList,
  validateTransactionList,
  validateTrustScore,
  validateTrustScoreHistory,
} from './validators'
import type {
  ActivityList,
  Attestation,
  AttestationList,
  Bond,
  BondList,
  TransactionList,
  TrustScore,
  TrustScoreHistory,
} from './types'

vi.mock('./client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./client')>()
  return {
    ...actual,
    apiFetch: vi.fn(),
  }
})

const apiFetchMock = vi.mocked(apiFetch)

const OPERATION_ID_PATTERN = /^\s*operationId:\s*([A-Za-z0-9_]+)\s*$/gm

function extractOperationIds(yamlSource: string): string[] {
  const ids: string[] = []
  for (const match of yamlSource.matchAll(OPERATION_ID_PATTERN)) {
    ids.push(match[1])
  }
  return ids
}

function extractResponseBearingOperationIds(yamlSource: string): string[] {
  const matches = [...yamlSource.matchAll(OPERATION_ID_PATTERN)]
  const ids: string[] = []
  matches.forEach((match, index) => {
    const start = match.index ?? 0
    const end =
      index + 1 < matches.length
        ? (matches[index + 1].index ?? yamlSource.length)
        : yamlSource.length
    const block = yamlSource.slice(start, end)
    if (/["']?200["']?:/.test(block) && /application\/json:/.test(block)) {
      ids.push(match[1])
    }
  })
  return ids
}

describe('openapi.yaml operation coverage', () => {
  it('wraps every operationId declared in openapi.yaml', () => {
    const specPath = path.resolve(process.cwd(), 'openapi.yaml')
    const specSource = fs.readFileSync(specPath, 'utf8')
    const specOperationIds = extractOperationIds(specSource)

    expect(specOperationIds.length).toBeGreaterThan(0)

    const exportedMap = operationsModule as Record<string, unknown>
    const registryMap = apiOperations as Record<string, unknown>

    const unwrapped = specOperationIds.filter(
      (id) => typeof exportedMap[id] !== 'function' || typeof registryMap[id] !== 'function'
    )

    expect(
      unwrapped,
      `Unwrapped OpenAPI operation(s) found: ${unwrapped.join(', ')}. Add typed wrappers in src/api/operations.ts.`
    ).toEqual([])

    const extraWrappers = Object.keys(registryMap).filter((id) => !specOperationIds.includes(id))
    expect(extraWrappers).toEqual([])
  })

  it('registers a runtime validator for every response-bearing operation', () => {
    const specPath = path.resolve(process.cwd(), 'openapi.yaml')
    const specSource = fs.readFileSync(specPath, 'utf8')
    const responseBearing = extractResponseBearingOperationIds(specSource)

    expect(responseBearing.length).toBeGreaterThan(0)

    const registryMap = apiOperations as Record<string, unknown>
    const validatorMap = apiOperationValidators as Record<string, unknown>
    const missing = responseBearing.filter(
      (id) => typeof registryMap[id] === 'function' && typeof validatorMap[id] !== 'function'
    )

    expect(
      missing,
      `Response-bearing operation(s) without a validator: ${missing.join(', ')}. Add a validator to apiOperationValidators in src/api/operations.ts.`
    ).toEqual([])

    const stray = Object.keys(validatorMap).filter((id) => !responseBearing.includes(id))
    expect(stray).toEqual([])
  })

  it('detects a response-bearing operation that has no validator', () => {
    const fakeSpec = `
paths:
  /new-endpoint:
    get:
      operationId: createSomethingNew
      responses:
        "200":
          content:
            application/json:
              schema:
                type: object
`
    const ids = extractResponseBearingOperationIds(fakeSpec)
    const validatorMap = apiOperationValidators as Record<string, unknown>
    const missing = ids.filter((id) => typeof validatorMap[id] !== 'function')
    expect(missing).toEqual(['createSomethingNew'])
  })

  it('detects when a spec contains an unwrapped operationId', () => {
    const fakeSpec = `
paths:
  /trust-score/{address}:
    get:
      operationId: getTrustScore
  /new-endpoint:
    post:
      operationId: createSomethingNew
`
    const ids = extractOperationIds(fakeSpec)
    const registryMap = apiOperations as Record<string, unknown>
    const unwrapped = ids.filter((id) => typeof registryMap[id] !== 'function')
    expect(unwrapped).toEqual(['createSomethingNew'])
  })
})

describe('typed API operation wrappers', () => {
  beforeEach(() => {
    apiFetchMock.mockReset()
  })

  describe('getTrustScore', () => {
    it('builds the encoded path and forwards options', async () => {
      const score: TrustScore = {
        address: 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWNA',
        score: 840,
        tier: 'gold',
        attestations: 12,
        updatedAt: '2026-06-29T10:00:00Z',
      }
      apiFetchMock.mockResolvedValueOnce(score)
      const controller = new AbortController()

      const result = await getTrustScore(
        { address: 'GABC/123?x=1#frag' },
        { signal: controller.signal }
      )

      expect(result).toEqual(score)
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/trust-score/${encodeURIComponent('GABC/123?x=1#frag')}`,
        { signal: controller.signal, validate: validateTrustScore }
      )
    })
  })

  describe('getTrustScoreHistory', () => {
    it('builds the encoded history path and forwards options', async () => {
      const history: TrustScoreHistory = {
        address: 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWNA',
        points: [{ score: 720, recordedAt: '2026-06-29T10:00:00Z' }],
      }
      apiFetchMock.mockResolvedValueOnce(history)
      const controller = new AbortController()

      const result = await getTrustScoreHistory(
        { address: 'GABC/with space' },
        { signal: controller.signal }
      )

      expect(result).toEqual(history)
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/trust-score/${encodeURIComponent('GABC/with space')}/history`,
        { signal: controller.signal, validate: validateTrustScoreHistory }
      )
    })
  })

  describe('listTransactions', () => {
    it('calls /transactions without a query string when no params are provided', async () => {
      const list: TransactionList = { items: [] }
      apiFetchMock.mockResolvedValueOnce(list)

      const result = await listTransactions()

      expect(result).toEqual(list)
      expect(apiFetchMock).toHaveBeenCalledWith('/transactions', {
        validate: validateTransactionList,
      })
    })

    it('encodes limit and cursor query params and omits undefined or empty values', async () => {
      const list: TransactionList = { items: [], nextCursor: 'next-1' }
      apiFetchMock.mockResolvedValueOnce(list).mockResolvedValueOnce(list)

      await listTransactions({ limit: 20, cursor: undefined })
      expect(apiFetchMock).toHaveBeenNthCalledWith(1, '/transactions?limit=20', {
        validate: validateTransactionList,
      })

      await listTransactions({ limit: 50, cursor: 'cur+1/2=3' }, { identityEpoch: 7 })
      expect(apiFetchMock).toHaveBeenNthCalledWith(
        2,
        '/transactions?limit=50&cursor=cur%2B1%2F2%3D3',
        { identityEpoch: 7, validate: validateTransactionList }
      )

      await listTransactions({ limit: 50, cursor: '' })
      expect(apiFetchMock).toHaveBeenNthCalledWith(3, '/transactions?limit=50', {
        validate: validateTransactionList,
      })
    })
  })

  describe('listBonds', () => {
    it('calls /bonds with optional encoded query params', async () => {
      const list: BondList = { items: [] }
      apiFetchMock.mockResolvedValueOnce(list).mockResolvedValueOnce(list)

      await listBonds()
      expect(apiFetchMock).toHaveBeenNthCalledWith(1, '/bonds', { validate: validateBondList })

      await listBonds({ limit: 100, cursor: 'bond-cursor' })
      expect(apiFetchMock).toHaveBeenNthCalledWith(2, '/bonds?limit=100&cursor=bond-cursor', {
        validate: validateBondList,
      })

      await listBonds({})
      expect(apiFetchMock).toHaveBeenNthCalledWith(3, '/bonds', { validate: validateBondList })
    })
  })

  describe('getBond', () => {
    it('encodes the bond id path parameter and forwards options', async () => {
      const bond: Bond = {
        id: 'bond/42',
        borrower: 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWNA',
        amount: '1000.00',
        asset: 'USDC',
        status: 'active',
        createdAt: '2026-01-01T00:00:00Z',
      }
      apiFetchMock.mockResolvedValueOnce(bond)
      const controller = new AbortController()

      const result = await getBond({ id: 'bond/42?evil=1' }, { signal: controller.signal })

      expect(result).toEqual(bond)
      expect(apiFetchMock).toHaveBeenCalledWith(`/bonds/${encodeURIComponent('bond/42?evil=1')}`, {
        signal: controller.signal,
        validate: validateBond,
      })
    })
  })

  describe('listAttestations', () => {
    it('calls /attestations without a query string when no params are provided', async () => {
      const list: AttestationList = { items: [] }
      apiFetchMock.mockResolvedValueOnce(list)

      const result = await listAttestations()

      expect(result).toEqual(list)
      expect(apiFetchMock).toHaveBeenCalledWith('/attestations', {
        validate: validateAttestationList,
      })
    })

    it('encodes limit and cursor query params and omits undefined or empty values', async () => {
      const list: AttestationList = { items: [], nextCursor: 'next-1' }
      apiFetchMock.mockResolvedValueOnce(list).mockResolvedValueOnce(list)

      await listAttestations({ limit: 100, cursor: undefined })
      expect(apiFetchMock).toHaveBeenNthCalledWith(1, '/attestations?limit=100', {
        validate: validateAttestationList,
      })

      await listAttestations({ limit: 100, cursor: 'cur+1/2=3' }, { identityEpoch: 7 })
      expect(apiFetchMock).toHaveBeenNthCalledWith(
        2,
        '/attestations?limit=100&cursor=cur%2B1%2F2%3D3',
        { identityEpoch: 7, validate: validateAttestationList }
      )

      await listAttestations({ limit: 50, cursor: '' })
      expect(apiFetchMock).toHaveBeenNthCalledWith(3, '/attestations?limit=50', {
        validate: validateAttestationList,
      })
    })
  })

  describe('submitAttestation', () => {
    it('sends POST /attestations with the typed body and forwards the idempotency key', async () => {
      const created: Attestation = {
        id: 'att-1',
        subject: 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWNA',
        type: 'identity',
        evidence: 'Proof document hash',
        actor: 'Validator Node 12',
        status: 'accepted',
        createdAt: '2026-06-29T10:00:00Z',
      }
      apiFetchMock.mockResolvedValueOnce(created)
      const controller = new AbortController()
      const body = {
        subject: created.subject,
        type: 'identity' as const,
        evidence: created.evidence,
      }

      const result = await submitAttestation(body, {
        idempotencyKey: 'att-key-1',
        signal: controller.signal,
      })

      expect(result).toEqual(created)
      expect(apiFetchMock).toHaveBeenCalledWith('/attestations', {
        idempotencyKey: 'att-key-1',
        signal: controller.signal,
        method: 'POST',
        body,
        validate: validateAttestation,
      })
    })
  })

  describe('getActivity', () => {
    it('encodes the address path parameter and attaches the activity validator', async () => {
      const activity: ActivityList = { items: [] }
      apiFetchMock.mockResolvedValueOnce(activity)
      const controller = new AbortController()

      const result = await getActivity(
        { address: 'GABC/with space' },
        { signal: controller.signal }
      )

      expect(result).toEqual(activity)
      expect(apiFetchMock).toHaveBeenCalledWith(
        `/activity/${encodeURIComponent('GABC/with space')}`,
        { signal: controller.signal, validate: validateActivityList }
      )
    })
  })

  describe('updateSettings', () => {
    it('sends PATCH /settings with the typed settings body and forwards options', async () => {
      apiFetchMock.mockResolvedValueOnce(undefined)
      const controller = new AbortController()
      const settings = {
        themeMode: 'dark' as const,
        network: 'public',
        addressDisplay: 'short',
        toastsEnabled: true,
        autoDismiss: '5s',
        quietHoursEnabled: false,
        quietHoursStart: '22:00',
        quietHoursEnd: '07:00',
      }

      const result = await updateSettings(settings, { signal: controller.signal })

      expect(result).toBeUndefined()
      expect(apiFetchMock).toHaveBeenCalledWith('/settings', {
        signal: controller.signal,
        method: 'PATCH',
        body: settings,
      })
    })
  })
})
