import { describe, expect, it } from 'vitest'
import { resolveQuery } from './actionLauncherResolvers'

const VALID_ADDRESS = 'GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H'
// Same length and format as VALID_ADDRESS, but last char altered so CRC-16 checksum fails
const INVALID_CHECKSUM_ADDRESS = 'GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2A'
const LOWERCASE_TX_HASH = 'a'.repeat(64)
const UPPERCASE_TX_HASH = 'ABCDEF0123456789'.repeat(4)

describe('resolveQuery', () => {
  it('resolves a valid Stellar address to a trust profile route', () => {
    const results = resolveQuery(VALID_ADDRESS, { network: 'public' })

    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({
      kind: 'trust-profile',
      to: `/trust/${VALID_ADDRESS}`,
    })
    expect(results[0].label).toContain('View trust score for')
  })

  it('resolves a stellar:-prefixed and whitespace-padded valid address', () => {
    const results = resolveQuery(`   stellar:${VALID_ADDRESS}  `, { network: 'test' })

    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({
      kind: 'trust-profile',
      to: `/trust/${VALID_ADDRESS}`,
    })
  })

  it('rejects a Stellar address with an invalid checksum', () => {
    const results = resolveQuery(INVALID_CHECKSUM_ADDRESS, { network: 'public' })
    expect(results).toEqual([])
  })

  it('resolves lowercase and uppercase 64-char hex transaction hashes on the active network', () => {
    const lowerResults = resolveQuery(LOWERCASE_TX_HASH, { network: 'public' })
    expect(lowerResults).toHaveLength(1)
    expect(lowerResults[0]).toMatchObject({
      kind: 'explorer-tx',
      href: `https://stellar.expert/explorer/public/tx/${LOWERCASE_TX_HASH}`,
    })
    expect(lowerResults[0].label).toContain('Open transaction')

    const upperResults = resolveQuery(`  ${UPPERCASE_TX_HASH}  `, { network: 'test' })
    expect(upperResults).toHaveLength(1)
    expect(upperResults[0]).toMatchObject({
      kind: 'explorer-tx',
      href: `https://stellar.expert/explorer/testnet/tx/${UPPERCASE_TX_HASH.toLowerCase()}`,
    })
  })

  it('resolves numeric, #-prefixed, and bond-prefixed bond IDs', () => {
    expect(resolveQuery('42', { network: 'public' })[0]).toMatchObject({
      kind: 'bond',
      label: 'Open bond #42',
      to: '/bond/42',
    })

    expect(resolveQuery('#108', { network: 'public' })[0]).toMatchObject({
      kind: 'bond',
      label: 'Open bond #108',
      to: '/bond/108',
    })

    expect(resolveQuery('bond #7', { network: 'public' })[0]).toMatchObject({
      kind: 'bond',
      label: 'Open bond #7',
      to: '/bond/7',
    })

    expect(resolveQuery('bond-101', { network: 'public' })[0]).toMatchObject({
      kind: 'bond',
      label: 'Open bond #bond-101',
      to: '/bond/bond-101',
    })
  })

  it('returns empty results for empty strings, normal words, and junk', () => {
    expect(resolveQuery('', { network: 'public' })).toEqual([])
    expect(resolveQuery('   ', { network: 'public' })).toEqual([])
    expect(resolveQuery('dashboard', { network: 'public' })).toEqual([])
    expect(resolveQuery('bond', { network: 'public' })).toEqual([])
    expect(resolveQuery('zzzz', { network: 'public' })).toEqual([])
    expect(resolveQuery('a'.repeat(63), { network: 'public' })).toEqual([])
    expect(resolveQuery('g'.repeat(64), { network: 'public' })).toEqual([])
  })
})
