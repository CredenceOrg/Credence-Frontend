import { useId, useState } from 'react'
import { useTranslation, Trans } from 'react-i18next'
import type { TrustScoreHistoryPoint } from '../api/types'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { useLocaleFormatters } from '../i18n/useLocaleFormatters'
import { MAX_SCORE } from '../lib/tiers'
import { TIER_THRESHOLDS, tierForScore } from '../lib/tier'
import './TrustHistoryChart.css'

interface TrustHistoryChartProps {
  points: TrustScoreHistoryPoint[]
  isLoading?: boolean
  error?: string
}

const WIDTH = 720
const HEIGHT = 260
const PADDING = { top: 20, right: 24, bottom: 40, left: 48 }

export default function TrustHistoryChart({
  points,
  isLoading = false,
  error,
}: TrustHistoryChartProps) {
  const { t } = useTranslation()
  const [showTable, setShowTable] = useState(false)
  const [activePoint, setActivePoint] = useState<number | null>(null)
  const reducedMotion = useReducedMotion()
  const { date: formatLocaleDate } = useLocaleFormatters()
  const formatDate = (value: string): string => {
    const formatted = formatLocaleDate(value, 'medium')
    return formatted === 'Invalid Date' ? value : formatted
  }
  const titleId = useId()
  const descriptionId = useId()
  const tableId = useId()

  if (isLoading) {
    return (
      <section
        className="trustHistory"
        aria-label={t('trustHistoryChart.sectionAriaLabel')}
        aria-busy="true"
      >
        <p role="status">{t('trustHistoryChart.loadingStatus')}</p>
      </section>
    )
  }

  if (error) {
    return (
      <section className="trustHistory" aria-label={t('trustHistoryChart.sectionAriaLabel')}>
        <p role="alert">{error}</p>
      </section>
    )
  }

  if (points.length === 0) {
    return (
      <section className="trustHistory" aria-label={t('trustHistoryChart.sectionAriaLabel')}>
        <h3 className="trustHistory__title">{t('trustHistoryChart.title')}</h3>
        <p>{t('trustHistoryChart.empty')}</p>
      </section>
    )
  }

  if (points.length === 1) {
    const point = points[0]
    return (
      <section className="trustHistory" aria-label={t('trustHistoryChart.sectionAriaLabel')}>
        <h3 className="trustHistory__title">{t('trustHistoryChart.title')}</h3>
        <p>
          <Trans
            i18nKey="trustHistoryChart.singlePoint"
            values={{ score: point.score, date: formatDate(point.recordedAt) }}
            components={{ strong: <strong /> }}
          />
        </p>
        <table className="trustHistory__table">
          <caption>{t('trustHistoryChart.tableCaption')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('trustHistoryChart.colDate')}</th>
              <th scope="col">{t('trustHistoryChart.colScore')}</th>
              <th scope="col">{t('trustHistoryChart.colTier')}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{formatDate(point.recordedAt)}</td>
              <td>{point.score}</td>
              <td>{tierForScore(point.score)}</td>
            </tr>
          </tbody>
        </table>
      </section>
    )
  }

  const plotWidth = WIDTH - PADDING.left - PADDING.right
  const plotHeight = HEIGHT - PADDING.top - PADDING.bottom
  const x = (index: number) => PADDING.left + (index / (points.length - 1)) * plotWidth
  const y = (score: number) => PADDING.top + (1 - score / MAX_SCORE) * plotHeight
  const coords = points.map((point, index) => ({ x: x(index), y: y(point.score), point }))
  const linePath = coords
    .map((coord, index) => `${index === 0 ? 'M' : 'L'} ${coord.x} ${coord.y}`)
    .join(' ')

  const bands = [
    {
      name: 'Bronze',
      min: TIER_THRESHOLDS.bronze.min,
      max: TIER_THRESHOLDS.bronze.max,
      className: 'bronze',
    },
    {
      name: 'Silver',
      min: TIER_THRESHOLDS.silver.min,
      max: TIER_THRESHOLDS.silver.max,
      className: 'silver',
    },
    {
      name: 'Gold',
      min: TIER_THRESHOLDS.gold.min,
      max: TIER_THRESHOLDS.gold.max,
      className: 'gold',
    },
    { name: 'Platinum', min: TIER_THRESHOLDS.platinum.min, max: 1000, className: 'platinum' },
  ]

  return (
    <section className="trustHistory" aria-labelledby={titleId}>
      <div className="trustHistory__header">
        <h3 id={titleId} className="trustHistory__title">
          {t('trustHistoryChart.title')}
        </h3>
        <button
          type="button"
          className="trustHistory__tableToggle"
          aria-expanded={showTable}
          aria-controls={tableId}
          onClick={() => setShowTable((visible) => !visible)}
        >
          {showTable ? t('trustHistoryChart.hideTable') : t('trustHistoryChart.showTable')}
        </button>
      </div>

      <svg
        className="trustHistory__chart"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-labelledby={`${titleId} ${descriptionId}`}
        aria-describedby={descriptionId}
      >
        <desc id={descriptionId}>{t('trustHistoryChart.chartDesc')}</desc>
        {bands.map((band) => {
          const top = y(band.max)
          const bottom = y(band.min)
          return (
            <rect
              key={band.name}
              className={`trustHistory__band trustHistory__band--${band.className}`}
              x={PADDING.left}
              y={top}
              width={plotWidth}
              height={Math.max(0, bottom - top)}
              aria-label={t('trustHistoryChart.bandAriaLabel', { name: band.name })}
            />
          )
        })}
        {[0, 250, 500, 750, 1000].map((tick) => (
          <g key={tick} className="trustHistory__tick">
            <line x1={PADDING.left} x2={WIDTH - PADDING.right} y1={y(tick)} y2={y(tick)} />
            <text x={PADDING.left - 8} y={y(tick) + 4} textAnchor="end">
              {tick}
            </text>
          </g>
        ))}
        <path
          className={`trustHistory__line${reducedMotion ? ' trustHistory__line--noMotion' : ''}`}
          d={linePath}
          fill="none"
        />
        {coords.map(({ x: cx, y: cy, point }, index) => (
          <g key={`${point.recordedAt}-${index}`}>
            <circle
              className="trustHistory__point"
              cx={cx}
              cy={cy}
              r="7"
              tabIndex={0}
              role="button"
              aria-label={t('trustHistoryChart.pointAriaLabel', {
                date: formatDate(point.recordedAt),
                score: point.score,
                tier: tierForScore(point.score),
              })}
              onFocus={() => setActivePoint(index)}
              onBlur={() => setActivePoint(null)}
              onMouseEnter={() => setActivePoint(index)}
              onMouseLeave={() => setActivePoint(null)}
            />
            {activePoint === index && (
              <g className="trustHistory__tooltip" role="tooltip" aria-hidden="true">
                <rect
                  x={Math.min(WIDTH - 170, Math.max(PADDING.left, cx - 75))}
                  y={Math.max(4, cy - 58)}
                  width="150"
                  height="44"
                  rx="6"
                />
                <text
                  x={Math.min(WIDTH - 95, Math.max(PADDING.left + 75, cx))}
                  y={Math.max(26, cy - 36)}
                  textAnchor="middle"
                >
                  {point.score} · {formatDate(point.recordedAt)}
                </text>
              </g>
            )}
          </g>
        ))}
      </svg>

      {showTable && (
        <table id={tableId} className="trustHistory__table">
          <caption>{t('trustHistoryChart.tableDataCaption')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('trustHistoryChart.colDate')}</th>
              <th scope="col">{t('trustHistoryChart.colScore')}</th>
              <th scope="col">{t('trustHistoryChart.colTier')}</th>
            </tr>
          </thead>
          <tbody>
            {points.map((point, index) => (
              <tr key={`${point.recordedAt}-${index}`}>
                <td>{formatDate(point.recordedAt)}</td>
                <td>{point.score}</td>
                <td>{tierForScore(point.score)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
