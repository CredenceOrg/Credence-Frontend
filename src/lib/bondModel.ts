import { parseAmount } from '../api/amount'

export interface ApiBond {
  id: number | string
  amount: string
  status?: string
  apiStatus?: string
  maturesAt?: string
  [key: string]: unknown
}

export interface BondView {
  id: number | string
  amountUnits: bigint
  status: string
  apiStatus: string
  maturesAt: string | null
  [key: string]: unknown
}

export type BondViewResult = { ok: true; value: BondView } | { ok: false; reason: string }

export function toBondView(apiBond: ApiBond): BondViewResult {
  try {
    const units = parseAmount(apiBond.amount)
    const amountUnits = typeof units === 'bigint' ? units : BigInt(units)
    return {
      ok: true,
      value: {
        ...apiBond,
        id: apiBond.id,
        amountUnits,
        status: apiBond.status ?? 'active',
        apiStatus: apiBond.apiStatus ?? apiBond.status ?? 'active',
        maturesAt: apiBond.maturesAt ?? null,
      },
    }
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : 'invalid bond' }
  }
}
EOF
