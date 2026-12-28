import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  REPLAY_MAX_ENTRIES,
  REPLAY_TTL_MS,
  advanceIdentityEpoch,
  apiFetch,
  resetApiRateLimiter,
  resetIdentityEpoch,
  resetReplayEntries,
} from './client'

const fetchMock = vi.fn<typeof fetch>()

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    headers: { 'Content-Type': 'application/json' },
  })
}

beforeEach(() => {
  resetIdentityEpoch()
  resetReplayEntries()
  resetApiRateLimiter()
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.useRealTimers()
  fetchMock.mockReset()
  vi.unstubAllGlobals()
})

describe('apiFetch replay cache bounds', () => {
  it('expires successful replay entries after the TTL', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))

    fetchMock
      .mockResolvedValueOnce(jsonResponse({ count: 1 }))
      .mockResolvedValueOnce(jsonResponse({ count: 2 }))

    const options = { method: 'POST', idempotencyKey: 'ttl-key', body: { amount: '10.00' } }

    await expect(apiFetch('/bonds', options)).resolves.toEqual({ count: 1 })
    await expect(apiFetch('/bonds', options)).resolves.toEqual({ count: 1 })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(REPLAY_TTL_MS)

    await expect(apiFetch('/bonds', options)).resolves.toEqual({ count: 2 })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('evicts the oldest entry when the cap is reached', async () => {
    fetchMock.mockImplementation(async (_url, init) => {
      const headers = init?.headers as Headers
      return jsonResponse({ key: headers.get('Idempotency-Key') })
    })

    for (let i = 0; i < REPLAY_MAX_ENTRIES; i += 1) {
      await apiFetch('/bonds', { method: 'POST', idempotencyKey: `key-${i}` })
    }
    expect(fetchMock).toHaveBeenCalledTimes(REPLAY_MAX_ENTRIES)

    // Adding one more evicts the oldest entry (key-0).
    await apiFetch('/bonds', { method: 'POST', idempotencyKey: 'key-extra' })
    expect(fetchMock).toHaveBeenCalledTimes(REPLAY_MAX_ENTRIES + 1)

    // key-1 is still cached within the cap.
    await apiFetch('/bonds', { method: 'POST', idempotencyKey: 'key-1' })
    expect(fetchMock).toHaveBeenCalledTimes(REPLAY_MAX_ENTRIES + 1)

    // key-0 was evicted, so it triggers a fresh fetch.
    await apiFetch('/bonds', { method: 'POST', idempotencyKey: 'key-0' })
    expect(fetchMock).toHaveBeenCalledTimes(REPLAY_MAX_ENTRIES + 2)
  })

  it('dedupes same-epoch replay within the TTL', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true }))
    const options = { method: 'POST', idempotencyKey: 'same-epoch', body: { amount: '10.00' } }

    await expect(apiFetch('/bonds', options)).resolves.toEqual({ ok: true })
    await expect(apiFetch('/bonds', options)).resolves.toEqual({ ok: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('triggers a fresh fetch after an identity epoch advance', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ identity: 'first' }))
      .mockResolvedValueOnce(jsonResponse({ identity: 'second' }))
    const options = { method: 'POST', idempotencyKey: 'epoch-key', body: { amount: '10.00' } }

    await expect(apiFetch('/bonds', options)).resolves.toEqual({ identity: 'first' })

    advanceIdentityEpoch()

    await expect(apiFetch('/bonds', options)).resolves.toEqual({ identity: 'second' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('still raises a 409 conflict on a fingerprint mismatch', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true }))

    await apiFetch('/bonds', {
      method: 'POST',
      idempotencyKey: 'conflict-key',
      body: { amount: '10.00' },
    })

    await expect(
      apiFetch('/bonds', {
        method: 'POST',
        idempotencyKey: 'conflict-key',
        body: { amount: '20.00' },
      })
    ).rejects.toMatchObject({
      status: 409,
      payload: { code: 'idempotency_key_conflict' },
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
