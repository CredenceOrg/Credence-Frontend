/** A draft never includes consent, signatures, or transaction results. */
export interface BondDraft {
  amount: string
  duration: number | null
  step: number
  updatedAt: number
}

const MAX_AGE_MS = 24 * 60 * 60 * 1000
const key = (address: string, network: string) => `credence:bond-draft:v1:${network}:${address}`

function isDraft(value: unknown): value is BondDraft {
  if (!value || typeof value !== 'object') return false
  const draft = value as Partial<BondDraft>
  return (
    typeof draft.amount === 'string' &&
    (draft.duration === null || [30, 90, 180].includes(draft.duration as number)) &&
    Number.isInteger(draft.step) &&
    Number(draft.step) >= 1 &&
    Number(draft.step) <= 4 &&
    typeof draft.updatedAt === 'number' &&
    Number.isFinite(draft.updatedAt) &&
    draft.updatedAt <= Date.now() &&
    Date.now() - draft.updatedAt < MAX_AGE_MS
  )
}

/** Remove this wallet/network's draft, including when browser storage is denied. */
export function clearDraft(address: string, network: string): void {
  try {
    sessionStorage.removeItem(key(address, network))
  } catch {
    // Draft persistence is optional when storage is unavailable.
  }
}

/** Read a valid, unexpired draft; discard corrupt and expired records. */
export function readDraft(address: string, network: string): BondDraft | null {
  try {
    const raw = sessionStorage.getItem(key(address, network))
    if (raw === null) return null
    const value: unknown = JSON.parse(raw)
    if (isDraft(value)) {
      const { amount, duration, step, updatedAt } = value
      return { amount, duration, step, updatedAt }
    }
  } catch {
    // Invalid JSON and disabled storage must not prevent creating a bond.
  }
  clearDraft(address, network)
  return null
}

/** Save only editable wizard fields, with a fresh timestamp. */
export function writeDraft(
  address: string,
  network: string,
  values: Omit<BondDraft, 'updatedAt'>
): void {
  if (!address || !network) return
  const draft = {
    amount: values.amount,
    duration: values.duration,
    step: values.step,
    updatedAt: Date.now(),
  }
  if (!isDraft(draft)) return
  try {
    sessionStorage.setItem(key(address, network), JSON.stringify(draft))
  } catch {
    // Quota or privacy settings must not block the wizard.
  }
}
