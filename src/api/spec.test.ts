import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, expectTypeOf, it } from 'vitest'
import type { components, operations } from './generated'

/** Wallet-scoped operations must additionally declare a 401 response (#1691). */
const WALLET_SCOPED_OPERATION_IDS = ['listTransactions', 'listBonds', 'getBond', 'updateSettings']

/**
 * Indentation-aware extraction of each operation's response status keys from
 * `openapi.yaml` (no YAML dependency): find every `operationId`, then collect
 * the keys directly under its `responses:` block until the block dedents.
 */
function extractOperationResponses(yamlSource: string): Map<string, string[]> {
  const byOperation = new Map<string, string[]>()
  let currentOperation: string | null = null
  let responsesIndent: number | null = null

  for (const line of yamlSource.split(/\r?\n/)) {
    const operationMatch = /^\s*operationId:\s*([A-Za-z0-9_]+)\s*$/.exec(line)
    if (operationMatch) {
      currentOperation = operationMatch[1]
      byOperation.set(currentOperation, [])
      responsesIndent = null
      continue
    }
    if (!currentOperation) continue

    const trimmed = line.trim()
    if (responsesIndent === null) {
      if (/^responses:\s*$/.test(trimmed)) {
        responsesIndent = line.length - line.trimStart().length
      }
      continue
    }
    if (trimmed === '') continue

    const indent = line.length - line.trimStart().length
    if (indent <= responsesIndent) {
      responsesIndent = null
      currentOperation = null
      continue
    }
    if (indent === responsesIndent + 2) {
      const statusMatch = /^"?(\d{3}|5XX)"?:/.exec(trimmed)
      if (statusMatch) {
        byOperation.get(currentOperation)?.push(statusMatch[1])
      }
    }
  }
  return byOperation
}

function loadSpecResponses(): Map<string, string[]> {
  const specPath = path.resolve(process.cwd(), 'openapi.yaml')
  return extractOperationResponses(fs.readFileSync(specPath, 'utf8'))
}

describe('openapi.yaml error response coverage (#1691)', () => {
  it('declares 429 and 5XX responses on every operation', () => {
    const responsesByOperation = loadSpecResponses()
    expect(responsesByOperation.size).toBeGreaterThan(0)

    const missing = [...responsesByOperation.entries()]
      .filter(([, statuses]) => !statuses.includes('429') || !statuses.includes('5XX'))
      .map(([operationId]) => operationId)

    expect(
      missing,
      `Operation(s) missing 429/5XX responses in openapi.yaml: ${missing.join(', ')}. ` +
        'Reference components/responses/TooManyRequests and components/responses/ServerError.',
    ).toEqual([])
  })

  it('declares 401 responses on wallet-scoped operations', () => {
    const responsesByOperation = loadSpecResponses()

    const missing = WALLET_SCOPED_OPERATION_IDS.filter(
      (operationId) => !responsesByOperation.get(operationId)?.includes('401'),
    )

    expect(
      missing,
      `Wallet-scoped operation(s) missing a 401 response in openapi.yaml: ${missing.join(', ')}. ` +
        'Reference components/responses/Unauthorized.',
    ).toEqual([])
  })

  it('declares the reusable RetryAfter header for 429 responses', () => {
    const specSource = fs
      .readFileSync(path.resolve(process.cwd(), 'openapi.yaml'), 'utf8')
      .replace(/\r\n/g, '\n')

    expect(specSource).toContain('headers:\n\n    RetryAfter:')
    expect(specSource).toContain('TooManyRequests:')
    expect(specSource).toContain('$ref: "#/components/headers/RetryAfter"')
    expect(specSource).toContain('$ref: "#/components/responses/Unauthorized"')
    expect(specSource).toContain('$ref: "#/components/responses/TooManyRequests"')
    expect(specSource).toContain('$ref: "#/components/responses/ServerError"')
  })

  it('regenerated types expose the declared error responses', () => {
    expectTypeOf<operations['listTransactions']['responses'][429]>().toEqualTypeOf<
      components['responses']['TooManyRequests']
    >()
    expectTypeOf<operations['listTransactions']['responses']['5XX']>().toEqualTypeOf<
      components['responses']['ServerError']
    >()
    expectTypeOf<operations['updateSettings']['responses'][401]>().toEqualTypeOf<
      components['responses']['Unauthorized']
    >()
    expectTypeOf<components['headers']['RetryAfter']>().toEqualTypeOf<string>()
  })

  it('detects an operation that drops the error responses', () => {
    const fakeSpec = `
paths:
  /things:
    get:
      operationId: listThings
      responses:
        "200":
          description: ok
        "400":
          description: bad
`
    const responses = extractOperationResponses(fakeSpec)
    expect(responses.get('listThings')).toEqual(['200', '400'])
    expect(responses.get('listThings')).not.toContain('429')
  })
})
