import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { useSettings } from '../context/SettingsContext'
import { useFocusTrap } from '../hooks/useFocusTrap'
import { useLocalStorage } from '../hooks/useLocalStorage'
import { readRecentLookups, type RecentLookupItem } from '../lib/recentLookupsStorage'
import { safeOpenExternal } from '../lib/safeOpenExternal'
import { truncateAddress } from '../lib/stellar'
import { resolveQuery } from './actionLauncherResolvers'
import Button from './Button'
import VirtualizedList from './VirtualizedList'
import {
  ACTION_LAUNCHER_ITEMS,
  ACTION_LAUNCHER_RECENT_ACTIONS_KEY,
  type ActionLauncherItem,
} from '../config/navigation'
import './ActionLauncher.css'

const MAX_RECENT_ACTIONS = 5
const MAX_RECENT_LOOKUPS = 5

function fuzzyScore(text: string, query: string): number | null {
  const normalizedText = text.toLowerCase()
  const normalizedQuery = query.toLowerCase().trim()
  if (!normalizedQuery) return 0

  let score = 0
  let index = 0

  for (const char of normalizedQuery) {
    const found = normalizedText.indexOf(char, index)
    if (found === -1) return null

    score += 1
    if (found === index) score += 2
    if (found === 0) score += 3
    index = found + 1
  }

  score -= normalizedText.length * 0.01
  return score
}

function getItemScore(item: ActionLauncherItem, query: string): number | null {
  const haystack = `${item.label} ${item.description}`
  return fuzzyScore(haystack, query)
}

export function sortResults(
  items: ActionLauncherItem[],
  query: string,
  recentOrder: string[]
) {
  return [...items].sort((left, right) => {
    const leftScore = getItemScore(left, query) ?? 0
    const rightScore = getItemScore(right, query) ?? 0
    if (leftScore !== rightScore) return rightScore - leftScore

    const leftRecent = recentOrder.indexOf(left.id)
    const rightRecent = recentOrder.indexOf(right.id)

    if (leftRecent !== rightRecent) {
      if (leftRecent === -1) return 1
      if (rightRecent === -1) return -1
      return leftRecent - rightRecent
    }

    return left.label.localeCompare(right.label)
  })
}

function filterResults(items: ActionLauncherItem[], query: string) {
  const trimmed = query.trim()
  if (!trimmed) return items
  return items.filter((item) => getItemScore(item, trimmed) !== null)
}

function clampRecentActions(recent: string[]) {
  return recent.slice(0, MAX_RECENT_ACTIONS)
}

interface LauncherSelectableItem {
  id: string
  label: string
  description: string
  to?: string
  href?: string
  action?: 'open-keyboard-shortcuts'
  isStaticAction?: boolean
}

type LauncherRow =
  | { type: 'heading'; id: string; label: string }
  | { type: 'item'; id: string; item: LauncherSelectableItem; selectableIndex: number }

export interface ActionLauncherProps {
  open: boolean
  onClose: () => void
  returnFocusRef?: React.RefObject<HTMLElement | null>
  onOpenKeyboardShortcuts: () => void
}

export default function ActionLauncher({
  open,
  onClose,
  returnFocusRef,
  onOpenKeyboardShortcuts,
}: ActionLauncherProps) {
  const { t } = useTranslation()
  const { network } = useSettings()
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [recentLookups, setRecentLookups] = useState<RecentLookupItem[]>([])
  const [recentActionIds, setRecentActionIds] = useLocalStorage<string[]>(
    ACTION_LAUNCHER_RECENT_ACTIONS_KEY,
    []
  )
  const navigate = useNavigate()
  const inputRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const descId = useId()

  useEffect(() => {
    if (!open) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional reset when launcher opens
    setQuery('')
    setActiveIndex(0)
    setRecentLookups(readRecentLookups().slice(0, MAX_RECENT_LOOKUPS))
  }, [open])

  const lookupResults = useMemo(
    () => resolveQuery(query, { network, t }),
    [network, query, t]
  )

  const filteredRecentLookups = useMemo(() => {
    const trimmed = query.trim().toLowerCase()
    const resolvedRoutes = new Set(lookupResults.map((item) => item.to).filter(Boolean))

    return recentLookups
      .filter((entry) => !resolvedRoutes.has(`/trust/${encodeURIComponent(entry.address)}`))
      .filter((entry) => !trimmed || entry.address.toLowerCase().includes(trimmed))
      .slice(0, MAX_RECENT_LOOKUPS)
      .map<LauncherSelectableItem>((entry) => {
        const displayAddress = truncateAddress(entry.address)
        return {
          id: `recent-lookup-${entry.address}`,
          label: t('actionLauncher.lookup.trustScoreLabel', {
            address: displayAddress,
            defaultValue: `View trust score for ${displayAddress}`,
          }),
          description: t('actionLauncher.lookup.recentTrustDescription', {
            defaultValue: 'Recent trust lookup',
          }),
          to: `/trust/${encodeURIComponent(entry.address)}`,
        }
      })
  }, [lookupResults, query, recentLookups, t])

  const pageResults = useMemo(() => {
    const filtered = filterResults(ACTION_LAUNCHER_ITEMS, query)
    return sortResults(filtered, query, recentActionIds).map<LauncherSelectableItem>((item) => ({
      ...item,
      isStaticAction: true,
    }))
  }, [query, recentActionIds])

  const { rows, selectableItems } = useMemo(() => {
    const nextRows: LauncherRow[] = []
    const nextSelectable: LauncherSelectableItem[] = []

    const pushSection = (id: string, heading: string, items: LauncherSelectableItem[]) => {
      if (items.length === 0) return
      nextRows.push({ type: 'heading', id: `heading-${id}`, label: heading })
      for (const item of items) {
        const selectableIndex = nextSelectable.length
        nextSelectable.push(item)
        nextRows.push({ type: 'item', id: item.id, item, selectableIndex })
      }
    }

    pushSection(
      'lookup',
      t('actionLauncher.lookup.sectionLookup', { defaultValue: 'Lookup' }),
      lookupResults
    )
    pushSection(
      'recent-lookups',
      t('actionLauncher.lookup.sectionRecentLookups', { defaultValue: 'Recent lookups' }),
      filteredRecentLookups
    )
    pushSection(
      'pages',
      t('actionLauncher.lookup.sectionPages', { defaultValue: 'Pages' }),
      pageResults
    )

    return { rows: nextRows, selectableItems: nextSelectable }
  }, [filteredRecentLookups, lookupResults, pageResults, t])

  const clampedActiveIndex =
    selectableItems.length === 0 ? -1 : Math.min(activeIndex, selectableItems.length - 1)

  const updateRecent = useCallback(
    (id: string) => {
      setRecentActionIds(
        clampRecentActions([id, ...recentActionIds.filter((existing: string) => existing !== id)])
      )
    },
    [recentActionIds, setRecentActionIds]
  )

  const handleSelect = useCallback(
    (item: LauncherSelectableItem) => {
      onClose()
      if (item.isStaticAction) {
        updateRecent(item.id)
      }

      if (item.action === 'open-keyboard-shortcuts') {
        onOpenKeyboardShortcuts()
        return
      }
      if (item.action === 'open-whats-new') {
        onOpenWhatsNew?.()
        return
      }
      if (item.href) {
        safeOpenExternal(item.href)
        return
      }
      if (item.to) {
        navigate(item.to)
      }
    },
    [navigate, onClose, onOpenKeyboardShortcuts, onOpenWhatsNew, updateRecent]
  )

  const handleInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (selectableItems.length === 0) return

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((prev) => (prev + 1) % selectableItems.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((prev) => (prev - 1 + selectableItems.length) % selectableItems.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const selected = selectableItems[clampedActiveIndex] ?? selectableItems[0]
      if (selected) {
        handleSelect(selected)
      }
    }
  }

  const handleBackdropClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) {
      onClose()
    }
  }

  useFocusTrap({
    containerRef: dialogRef,
    isActive: open,
    initialFocusRef: inputRef,
    returnFocusRef,
    onEscape: onClose,
  })

  if (!open) return null

  return createPortal(
    // The backdrop is aria-hidden; keyboard close is owned by useFocusTrap's Escape handler
    <div className="action-launcher__backdrop" onClick={handleBackdropClick} aria-hidden={true}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="action-launcher"
      >
        <header className="action-launcher__header">
          <div>
            <h2 id={titleId} className="action-launcher__title">
              Command launcher
            </h2>
            <p id={descId} className="action-launcher__description">
              Navigate instantly with fuzzy search.
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            className="action-launcher__close"
            aria-label="Close command launcher"
            onClick={onClose}
          >
            <span aria-hidden="true">×</span>
          </Button>
        </header>

        <div className="action-launcher__body">
          <label htmlFor="action-launcher-search" className="sr-only">
            Search actions
          </label>
          <input
            ref={inputRef}
            id="action-launcher-search"
            type="search"
            autoComplete="off"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setActiveIndex(0)
            }}
            onKeyDown={handleInputKeyDown}
            placeholder="Search pages, paste a G… address, tx hash, or bond ID…"
            className="action-launcher__input"
          />

          <section className="action-launcher__section">
            {rows.length > 0 ? (
              <VirtualizedList
                items={rows}
                itemHeight={72}
                height={360}
                role="listbox"
                ariaLabel="Command launcher results"
                className="action-launcher__list"
                containerClassName="action-launcher__list-container"
                getKey={(row) => row.id}
                renderItem={(row) => {
                  if (row.type === 'heading') {
                    return (
                      <div role="presentation">
                        <h3 className="action-launcher__section-heading">{row.label}</h3>
                      </div>
                    )
                  }
                  const isActive = row.selectableIndex === clampedActiveIndex
                  return (
                    <div role="option" aria-selected={isActive}>
                      <button
                        type="button"
                        className={`action-launcher__item${isActive ? ' action-launcher__item--active' : ''}`}
                        onMouseEnter={() => setActiveIndex(row.selectableIndex)}
                        onClick={() => handleSelect(row.item)}
                      >
                        <span className="action-launcher__item-label">{row.item.label}</span>
                        <span className="action-launcher__item-description">
                          {row.item.description}
                        </span>
                      </button>
                    </div>
                  )
                }}
                emptyMessage={<p className="action-launcher__empty">No matching actions</p>}
              />
            ) : (
              <p className="action-launcher__empty">No matching actions</p>
            )}
          </section>
        </div>
      </div>
    </div>,
    document.body
  )
}


