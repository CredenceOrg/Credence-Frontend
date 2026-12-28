/**
 * Structured logger for application lifecycle and recoverable events.
 *
 * Output is one key=value line per call, suitable for `grep` and machine parsing.
 * Never logs secret-like fields; if a caller passes a forbidden field name,
 * the entry is silently dropped from the line so a misuse cannot leak a token.
 *
 * Use `info` for lifecycle events (a locale switched, a session started),
 * `warn` for recoverable conditions (a stale cache, a retry), and `error`
 * only when the caller cannot proceed.
 */

import { scrubDiagnosticText } from './piiScrub'

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export type LogFields = Record<string, string | number | boolean | null | undefined>

/** Field names that must never appear in a log line. Matched by substring. */
const FORBIDDEN_KEYS = [
  'secret',
  'token',
  'password',
  'authorization',
  'cookie',
  'session',
  'apikey',
  'privatekey',
  'seed',
  'mnemonic',
]

const escape = (raw: string): string => raw.replace(/([\\\n\r=])/g, '\\$1')

const renderValue = (value: string | number | boolean | null | undefined): string => {
  if (value === null || value === undefined) return '-'
  const str = typeof value === 'string' ? value : String(value)
  if (str === '') return '-'
  return escape(str)
}

const isForbiddenKey = (key: string): boolean => {
  const normalized = key.toLowerCase().replace(/[_-]/g, '')
  return FORBIDDEN_KEYS.some((needle) => normalized.includes(needle))
}

const isDebugEnabled = (): boolean => {
  if (import.meta.env.DEV) return true
  try {
    return localStorage.getItem('credence:debug-logs') === '1'
  } catch {
    return false
  }
}

const emit = (level: LogLevel, event: string, fields: LogFields): void => {
  if (level === 'debug' && !isDebugEnabled()) return

  const safeFields: Array<[string, string]> = []
  for (const [key, value] of Object.entries(fields)) {
    if (isForbiddenKey(key)) continue
    if (typeof value === 'string' && /^(bearer\s|sk_|pk_|ghp_|xox[a-z]-)/i.test(value)) continue
    const scrubbedValue = typeof value === 'string' ? scrubDiagnosticText(value) : value
    safeFields.push([
      escape(key),
      renderValue(scrubbedValue as string | number | boolean | null | undefined),
    ])
  }
  const ts = new Date().toISOString()
  const parts = [
    `ts=${ts}`,
    `level=${level}`,
    `event=${escape(scrubDiagnosticText(event))}`,
    ...safeFields.map(([k, v]) => `${k}=${v}`),
  ]
  const line = parts.join(' ')
  const sink =
    level === 'error'
      ? console.error
      : level === 'warn'
        ? console.warn
        : level === 'debug'
          ? console.debug
          : console.info
  try {
    sink(line)
  } catch {
    /* never throw from logging */
  }
}

export const logInfo = (event: string, fields: LogFields = {}): void => emit('info', event, fields)
export const logWarn = (event: string, fields: LogFields = {}): void => emit('warn', event, fields)
export const logError = (event: string, fields: LogFields = {}): void =>
  emit('error', event, fields)
export const logDebug = (event: string, fields: LogFields = {}): void =>
  emit('debug', event, fields)
