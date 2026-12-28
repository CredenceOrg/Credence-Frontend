import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useWallet } from '../context/WalletContext'
import { useAddressBook } from '../hooks/useAddressBook'
import { useRecentLookups } from '../hooks/useRecentLookups'
import { useTrustScore } from '../hooks/useTrustScore'
import { useTrustHistory } from '../hooks/useTrustHistory'
import AddressInput from '../components/AddressInput'
import Button from '../components/Button'
import Badge from '../components/Badge'
import TrustGauge from '../components/TrustGauge'
import { ErrorState, LoadingSkeleton } from '../components/states'
import { isValidStellarAddress, sanitizeAddressInput } from '../lib/stellar'
import { useSeo } from '../hooks/useSeo'
import { MAX_SCORE } from '../lib/tiers'
import './TrustCompare.css'

const MAX_COMPARE = 3
const COLORS = ['#5b8def', '#2fbf71', '#f59e0b']

function formatDate(value: string): string {
  const d = new Date(value)
  return Number.isNaN(d.getTime())
    ? value
    : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

function cleanAddress(raw: string): string {
  const res = sanitizeAddressInput(raw)
  return res.ok ? res.value : res.fallbackValue
}

function parseAddressesParam(raw: string | null): string[] {
  if (!raw) return []
  const parts = raw
    .split(',')
    .map((p) => cleanAddress(p))
    .filter(Boolean)
  const out: string[] = []
  for (const p of parts) {
    if (!isValidStellarAddress(p)) continue
    if (out.includes(p)) continue
    out.push(p)
    if (out.length >= MAX_COMPARE) break
  }
  return out
}

function toParam(addresses: string[]) {
  return addresses.join(',')
}

function CompareCard({
  address,
  index,
  onRemove,
}: {
  address: string
  index: number
  onRemove: (a: string) => void
}) {
  const { data: score, isLoading, error, refetch } = useTrustScore(address)
  useEffect(() => {
    refetch()
  }, [address, refetch])
  return (
    <article className="trustCompare__card">
      <div className="trustCompare__cardHeader">
        <div>
          <p className="trustCompare__cardIndex" style={{ color: COLORS[index % COLORS.length] }}>
            Address {index + 1}
          </p>
          <p className="trustCompare__address" title={address}>
            {address}
          </p>
        </div>
        <button
          type="button"
          className="trustCompare__remove"
          onClick={() => onRemove(address)}
          aria-label={`Remove ${address}`}
        >
          Remove
        </button>
      </div>
      {isLoading && <LoadingSkeleton variant="card" aria-label={`Loading ${address}`} />}
      {error && !isLoading && (
        <ErrorState title="Couldn't load this address" message={error.message} />
      )}
      {!isLoading && !error && score && (
        <div className="trustCompare__metrics">
          <div className="trustCompare__gauge">
            <TrustGauge score={score.score} tier={score.tier} />
          </div>
          <dl className="trustCompare__dl">
            <div>
              <dt>Score</dt>
              <dd>
                {score.score} / {MAX_SCORE}
              </dd>
            </div>
            <div>
              <dt>Tier</dt>
              <dd>
                <Badge variant={score.tier} />
              </dd>
            </div>
            <div>
              <dt>Attestations</dt>
              <dd>{score.attestations}</dd>
            </div>
            <div>
              <dt>Last update</dt>
              <dd>{score.updatedAt ? formatDate(String(score.updatedAt)) : '�'}</dd>
            </div>
          </dl>
        </div>
      )}
    </article>
  )
}

export default function TrustCompare() {
  useSeo({
    title: 'Compare trust scores',
    description: 'Compare trust scores side by side for up to three Stellar addresses.',
  })
  const { address: connectedAddress } = useWallet()
  const { entries: addressBook } = useAddressBook()
  const [recentLookups] = useRecentLookups()
  const [searchParams, setSearchParams] = useSearchParams()
  const [draft, setDraft] = useState('')
  const [draftError, setDraftError] = useState<string | null>(null)

  const addresses = useMemo(
    () => parseAddressesParam(searchParams.get('addresses')),
    [searchParams]
  )

  function updateAddresses(next: string[]) {
    const uniq: string[] = []
    for (const a of next.map((v) => cleanAddress(v))) {
      if (!a || !isValidStellarAddress(a) || uniq.includes(a)) continue
      uniq.push(a)
      if (uniq.length >= MAX_COMPARE) break
    }
    setSearchParams(uniq.length ? { addresses: toParam(uniq) } : {})
  }

  function addAddress(raw: string) {
    const value = cleanAddress(raw)
    if (!value) {
      setDraftError('Enter a Stellar public address.')
      return
    }
    if (!isValidStellarAddress(value)) {
      setDraftError('Enter a valid Stellar public address (starts with G, 56 chars).')
      return
    }
    if (addresses.includes(value)) {
      setDraftError('This address is already in the comparison.')
      return
    }
    if (addresses.length >= MAX_COMPARE) {
      setDraftError(`You can compare up to ${MAX_COMPARE} addresses.`)
      return
    }
    setDraftError(null)
    setDraft('')
    updateAddresses([...addresses, value])
  }

  function removeAddress(address: string) {
    updateAddresses(addresses.filter((a) => a !== address))
  }

  const quickPicks = [
    ...(connectedAddress ? [{ label: 'Connected wallet', address: connectedAddress }] : []),
    ...addressBook.map((e: any) => ({ label: e.label, address: e.address })),
    ...recentLookups.map((r: any) => ({ label: r.label || 'Recent lookup', address: r.address })),
  ]
    .filter(
      (p: any, i: number, arr: any[]) =>
        isValidStellarAddress(p.address) && arr.findIndex((x) => x.address === p.address) === i
    )
    .slice(0, 8)

  return (
    <main className="trustCompare" aria-label="Compare trust scores">
      <div className="trustCompare__header">
        <div>
          <p className="trustCompare__eyebrow">Trust comparison</p>
          <h1 className="trustCompare__title">Compare trust scores</h1>
          <p className="trustCompare__lede">
            Compare up to {MAX_COMPARE} Stellar addresses side by side. The URL is shareable.
          </p>
        </div>
        <Link className="trustCompare__back" to="/trust">
          Back to single lookup
        </Link>
      </div>

      <section className="trustCompare__controls" aria-label="Choose addresses">
        <div className="trustCompare__addRow">
          <AddressInput
            id="compare-address"
            label="Add address"
            value={draft}
            onChange={(v) => {
              setDraft(v)
              setDraftError(null)
            }}
            error={draftError ?? undefined}
          />
          <Button
            type="button"
            onClick={() => addAddress(draft)}
            disabled={addresses.length >= MAX_COMPARE}
          >
            Add
          </Button>
        </div>
        {quickPicks.length > 0 && (
          <div className="trustCompare__picks" aria-label="Quick picks">
            <span className="trustCompare__picksLabel">Quick picks:</span>
            {quickPicks.map((p: any) => (
              <button
                key={p.address}
                type="button"
                className="trustCompare__pick"
                onClick={() => addAddress(p.address)}
                disabled={addresses.includes(p.address) || addresses.length >= MAX_COMPARE}
              >
                {p.label}
              </button>
            ))}
          </div>
        )}
        {addresses.length === 0 && (
          <p className="trustCompare__empty">Add an address to start comparing.</p>
        )}
      </section>

      <section className="trustCompare__grid" aria-label="Comparison results">
        {addresses.map((address, index) => (
          <CompareCard key={address} address={address} index={index} onRemove={removeAddress} />
        ))}
      </section>

      <section className="trustCompare__history" aria-label="Score history comparison">
        <h2 className="trustCompare__sectionTitle">History comparison</h2>
        <CompareHistoryChart key={addresses.join('|')} addresses={addresses} />
      </section>
    </main>
  )
}

function CompareHistoryChart({ addresses }: { addresses: string[] }) {
  const s0 = useTrustHistory(addresses[0] ?? '', Boolean(addresses[0]))
  const s1 = useTrustHistory(addresses[1] ?? '', Boolean(addresses[1]))
  const s2 = useTrustHistory(addresses[2] ?? '', Boolean(addresses[2]))
  const series = [s0, s1, s2]
    .slice(0, addresses.length)
    .map((s, i) => ({ address: addresses[i], history: (s.data ?? []) as any[] }))
  const chartSeries = series.filter((s) => s.history.length > 0)
  const allPoints = chartSeries.flatMap((s) => s.history)
  if (chartSeries.length === 0)
    return (
      <p className="trustCompare__empty">
        History lines will appear when selected addresses have history data.
      </p>
    )

  const width = 720
  const height = 280
  const padding = { top: 20, right: 24, bottom: 40, left: 48 }
  const innerW = width - padding.left - padding.right
  const innerH = height - padding.top - padding.bottom
  const times = allPoints
    .map((p: any) => new Date(p.recordedAt).getTime())
    .filter((n: number) => Number.isFinite(n))
  const minT = Math.min(...times)
  const maxT = Math.max(...times)
  const spanT = maxT - minT || 1
  const xFor = (iso: string) => padding.left + ((new Date(iso).getTime() - minT) / spanT) * innerW
  const yFor = (score: number) =>
    padding.top + innerH - (Math.max(0, Math.min(MAX_SCORE, score)) / MAX_SCORE) * innerH

  return (
    <>
      <div className="trustCompare__chartWrap">
        <svg
          className="trustCompare__chart"
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label="Line chart comparing trust score history for selected addresses"
        >
          <title>Trust score history comparison</title>
          <desc>
            Overlaid lines showing trust score history for each selected address. See the data table
            below for exact values.
          </desc>
          <line
            x1={padding.left}
            y1={padding.top}
            x2={padding.left}
            y2={height - padding.bottom}
            stroke="currentColor"
            strokeOpacity="0.25"
          />
          <line
            x1={padding.left}
            y1={height - padding.bottom}
            x2={width - padding.right}
            y2={height - padding.bottom}
            stroke="currentColor"
            strokeOpacity="0.25"
          />
          {[0, 25, 50, 75, 100].map((tick) => {
            const y = yFor(tick)
            return (
              <g key={tick}>
                <line
                  x1={padding.left}
                  x2={width - padding.right}
                  y1={y}
                  y2={y}
                  stroke="currentColor"
                  strokeOpacity="0.08"
                />
                <text
                  x={padding.left - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="11"
                  fill="currentColor"
                >
                  {tick}
                </text>
              </g>
            )
          })}
          {series.map((slot, index) => {
            const points = (slot.history ?? [])
              .slice()
              .sort(
                (a: any, b: any) =>
                  new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime()
              )
            if (points.length === 0) return null
            const d = points
              .map(
                (p: any, i: number) =>
                  `${i === 0 ? 'M' : 'L'} ${xFor(String(p.recordedAt))} ${yFor(p.score)}`
              )
              .join(' ')
            const color = COLORS[index % COLORS.length]
            return (
              <g key={slot.address || index}>
                <path d={d} fill="none" stroke={color} strokeWidth="2.5" />
                {points.map((p: any) => (
                  <circle
                    key={String(p.recordedAt) + p.score}
                    cx={xFor(String(p.recordedAt))}
                    cy={yFor(p.score)}
                    r="3"
                    fill={color}
                  >
                    <title>
                      {slot.address}: {p.score} on {formatDate(String(p.recordedAt))}
                    </title>
                  </circle>
                ))}
              </g>
            )
          })}
        </svg>
      </div>
      <div className="trustCompare__legend" aria-label="Chart legend">
        {series.map((slot, idx) =>
          slot.history.length > 0 ? (
            <span key={slot.address} className="trustCompare__legendItem">
              <span
                className="trustCompare__swatch"
                style={{ backgroundColor: COLORS[idx % COLORS.length] }}
              />
              {slot.address.slice(0, 6)}�{slot.address.slice(-4)}
            </span>
          ) : null
        )}
      </div>
      <details className="trustCompare__tableWrap">
        <summary>Show data table</summary>
        <table className="trustCompare__table">
          <thead>
            <tr>
              <th>Address</th>
              <th>Date</th>
              <th>Score</th>
            </tr>
          </thead>
          <tbody>
            {series.flatMap((slot) =>
              (slot.history ?? []).map((p: any) => (
                <tr key={slot.address + String(p.recordedAt)}>
                  <td className="trustCompare__mono">{slot.address}</td>
                  <td>{formatDate(String(p.recordedAt))}</td>
                  <td>{p.score}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </details>
    </>
  )
}
