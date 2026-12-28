import {
  ApiError,
  ApiRateLimitError,
  ApiSessionConflictError,
  ApiResponseShapeError,
  ApiBodyTooLargeError,
} from './client'

export type ClassifiedApiError =
  | { kind: 'offline' }
  | { kind: 'rateLimited'; retryAt: number }
  | { kind: 'sessionConflict' }
  | { kind: 'notFound' }
  | { kind: 'validation' }
  | { kind: 'contract' }
  | { kind: 'server' }
  | { kind: 'unknown' }

export function classifyApiError(error: unknown): ClassifiedApiError {
  if (error instanceof ApiRateLimitError) {
    return { kind: 'rateLimited', retryAt: Date.now() + error.retryAfterMs }
  }
  if (error instanceof ApiSessionConflictError) {
    return { kind: 'sessionConflict' }
  }
  if (error instanceof ApiResponseShapeError) {
    return { kind: 'contract' }
  }
  if (error instanceof ApiBodyTooLargeError) {
    return { kind: 'validation' }
  }
  if (error instanceof ApiError) {
    const status = error.status
    if (status === 0) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return { kind: 'offline' }
      }
      return { kind: 'unknown' }
    }
    if (status === 404) return { kind: 'notFound' }
    if (status === 400 || status === 422) return { kind: 'validation' }
    if (status >= 500) return { kind: 'server' }
    return { kind: 'unknown' }
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { kind: 'offline' }
  }
  return { kind: 'unknown' }
}
EOF
