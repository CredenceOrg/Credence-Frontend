import { useMemo } from 'react'
import { useAddressBook } from './useAddressBook'

/**
 * Returns the address book label for a given address, if it exists.
 * Returns undefined if the address is not in the address book.
 * Memoized for performance.
 */
export function useAddressLabel(address: string | null | undefined): string | undefined {
  const { entries } = useAddressBook()

  return useMemo(() => {
    if (!address) return undefined
    const entry = entries.find((e) => e.address === address)
    return entry?.label
  }, [address, entries])
}
