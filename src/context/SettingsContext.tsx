import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createTypedCustomEvent, SETTINGS_EVENTS } from '../events/schema'
import { useLocalStorage } from '../hooks/useLocalStorage'
import { QUIET_HOURS_DEFAULTS, parseHHmm } from '../lib/quietHours'
import { updateSettings } from '../api/settings'
import {
  clearOutbox,
  flushOutbox,
  getOutboxPendingCount,
  subscribeOutbox,
} from '../lib/offlineOutbox'
import { defaultSettings } from '../lib/settingsSchema'
import { useLocale } from '../hooks/useLocale'
import { isPseudoLocale, isSupportedLocale, type SupportedLocale } from '../i18n/config'

export type ThemeMode = 'light' | 'dark' | 'system'
/** Network option literal union */
export type NetworkOption = 'public' | 'test'
/** Address display option literal union */
export type AddressDisplayOption = 'full' | 'short' | 'friendly'
/** Auto dismiss option literal union */
export type AutoDismissOption = 'off' | '3s' | '5s' | '8s'
/** Re-export so consumers can import from one place. */
export type { SupportedLocale }

/** The persisted settings payload (the subset of state written to localStorage). */
export interface SettingsPayload {
  themeMode: ThemeMode
  network: NetworkOption
  addressDisplay: AddressDisplayOption
  toastsEnabled: boolean
  autoDismiss: AutoDismissOption
  quietHoursEnabled: boolean
  quietHoursStart: string
  quietHoursEnd: string
  unlockRemindersEnabled: boolean
  locale: SupportedLocale
}

export interface SettingsStateValue {
  themeMode: ThemeMode
  network: NetworkOption
  addressDisplay: AddressDisplayOption
  toastsEnabled: boolean
  autoDismiss: AutoDismissOption
  quietHoursEnabled: boolean
  quietHoursStart: string
  quietHoursEnd: string
  unlockRemindersEnabled: boolean
  locale: SupportedLocale
  /** True while a locale bundle is being fetched. */
  isLocaleLoading: boolean
  hasUnsavedChanges: boolean
  /** True when at least one settings PATCH is queued in the offline outbox. */
  hasPendingOfflineSave: boolean
  /** Number of settings PATCHes currently queued in the offline outbox. */
  pendingOfflineSaveCount: number
}

export interface SettingsActionsValue {
  setThemeMode: (m: ThemeMode) => void
  setNetwork: (n: NetworkOption) => void
  setAddressDisplay: (s: AddressDisplayOption) => void
  setToastsEnabled: (b: boolean) => void
  setAutoDismiss: (s: AutoDismissOption) => void
  setQuietHoursEnabled: (b: boolean) => void
  setQuietHoursStart: (value: string) => void
  setQuietHoursEnd: (value: string) => void
  setUnlockRemindersEnabled: (b: boolean) => void
  setLocale: (l: SupportedLocale) => Promise<void>
  /**
   * Persist settings. Pass an explicit payload to save immediately (avoids the
   * stale-state race when called right after the individual setters); omit it to
   * persist the current context state.
   */
  saveSettings: (next?: SettingsPayload) => void
  /**
   * Apply and persist only the theme mode (e.g. from the `T` shortcut), leaving any
   * other unsaved edits in the settings form untouched.
   */
  applyThemeMode: (m: ThemeMode) => void
  resetToDefaults: () => void
  cancelSettings: () => void
  /** Manually attempt to replay queued settings PATCHes (e.g. on reconnect). */
  flushPendingOfflineSaves: () => void
}

export interface SettingsState extends SettingsStateValue, SettingsActionsValue {}

type PersistedSettings = {
  themeMode: ThemeMode
  network: NetworkOption
  addressDisplay: AddressDisplayOption
  toastsEnabled: boolean
  autoDismiss: AutoDismissOption
  quietHoursEnabled: boolean
  quietHoursStart: string
  quietHoursEnd: string
  unlockRemindersEnabled: boolean
  locale: SupportedLocale
}

const STORAGE_KEY = 'credence:settings'
const LEGACY_THEME_KEY = 'theme'

const VALID_THEMES: ThemeMode[] = ['light', 'dark', 'system']

const schemaDefaults = defaultSettings()

export const DEFAULT_SETTINGS: Readonly<SettingsPayload> = {
  themeMode: schemaDefaults.themeMode,
  network: schemaDefaults.network as NetworkOption,
  addressDisplay: schemaDefaults.addressDisplay as AddressDisplayOption,
  toastsEnabled: schemaDefaults.toastsEnabled,
  autoDismiss: schemaDefaults.autoDismiss as AutoDismissOption,
  quietHoursEnabled: schemaDefaults.quietHoursEnabled,
  quietHoursStart: QUIET_HOURS_DEFAULTS.start,
  quietHoursEnd: QUIET_HOURS_DEFAULTS.end,
  unlockRemindersEnabled: false,
  locale: 'en',
}

const defaultPersistedSettings: PersistedSettings = { ...DEFAULT_SETTINGS }

const defaultSettingsStateValue: SettingsStateValue = {
  ...defaultPersistedSettings,
  isLocaleLoading: false,
  hasUnsavedChanges: false,
  hasPendingOfflineSave: false,
  pendingOfflineSaveCount: 0,
}

const defaultSettingsActionsValue: SettingsActionsValue = {
  setThemeMode: () => {},
  setNetwork: () => {},
  setAddressDisplay: () => {},
  setToastsEnabled: () => {},
  setAutoDismiss: () => {},
  setQuietHoursEnabled: () => {},
  setQuietHoursStart: () => {},
  setQuietHoursEnd: () => {},
  setUnlockRemindersEnabled: () => {},
  setLocale: async () => {},
  saveSettings: (_payload?: SettingsPayload) => {},
  applyThemeMode: (_m: ThemeMode) => {},
  resetToDefaults: () => {},
  cancelSettings: () => {},
  flushPendingOfflineSaves: () => {},
}

const SettingsStateContext = createContext<SettingsStateValue>(defaultSettingsStateValue)
const SettingsActionsContext = createContext<SettingsActionsValue>(defaultSettingsActionsValue)

/**
 * Read settings state values only without subscribing to action callbacks.
 * Must be used within `SettingsProvider`.
 */
export function useSettingsState(): SettingsStateValue {
  return useContext(SettingsStateContext)
}

/**
 * Read stable settings action callbacks (`setThemeMode`, `setNetwork`,
 * `applyThemeMode`, `saveSettings`, `resetToDefaults`, `cancelSettings`, etc.)
 * without subscribing to settings state updates.
 * Must be used within `SettingsProvider`.
 */
export function useSettingsActions(): SettingsActionsValue {
  return useContext(SettingsActionsContext)
}

/**
 * Read combined settings state and actions.
 * Compatible facade over `useSettingsState()` and `useSettingsActions()`.
 * Prefer `useSettingsActions()` in dispatch-only components to avoid re-renders
 * when settings state changes. Must be used within `SettingsProvider`.
 */
export function useSettings(): SettingsState {
  const state = useContext(SettingsStateContext)
  const actions = useContext(SettingsActionsContext)
  return useMemo(() => ({ ...state, ...actions }), [state, actions])
}

/**
 * One-time migration hook: reads the legacy standalone `theme` key (if present), removes
 * it, and — when no `credence:settings` record exists yet — bootstraps that record with
 * the legacy value so that `useLocalStorage` picks it up on the very next read.
 *
 * Uses a `useState` lazy initializer so the migration runs exactly once per mount,
 * synchronously, before `useLocalStorage` reads from storage.
 */
function useMigrateLegacyTheme(): void {
  useState<null>(() => {
    if (typeof window === 'undefined') return null

    const legacyTheme = localStorage.getItem(LEGACY_THEME_KEY)
    if (!legacyTheme) return null

    // Always clean up the orphaned key regardless of whether we use its value.
    localStorage.removeItem(LEGACY_THEME_KEY)

    if (!VALID_THEMES.includes(legacyTheme as ThemeMode)) return null

    // credence:settings already exists — it is the source of truth; legacy key wins nothing.
    if (localStorage.getItem(STORAGE_KEY) !== null) return null

    // Bootstrap credence:settings so useLocalStorage reads the migrated theme.
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...defaultPersistedSettings, themeMode: legacyTheme as ThemeMode })
    )

    return null
  })
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

/**
 * Provides memoized settings state (`SettingsStateContext`) and stable
 * settings action callbacks (`SettingsActionsContext`) to the component tree.
 *
 * Hooks:
 * - `useSettings()` — combined state + actions facade
 * - `useSettingsState()` — settings state only
 * - `useSettingsActions()` — stable action callbacks only (no re-render on state changes)
 */
export function SettingsProvider({ children }: { children: React.ReactNode }) {
  // Migrate legacy 'theme' key before useLocalStorage reads from storage.
  useMigrateLegacyTheme()

  // Single localStorage read — replaces five individual JSON.parse calls on every mount.
  const [persistedSettingsRaw, setPersistedSettings] = useLocalStorage<PersistedSettings>(
    STORAGE_KEY,
    defaultPersistedSettings
  )

  // Validation helpers for persisted values
  const VALID_NETWORKS: NetworkOption[] = ['public', 'test']
  const VALID_ADDRESS_DISPLAYS: AddressDisplayOption[] = ['full', 'short', 'friendly']
  const VALID_AUTO_DISMISSES: AutoDismissOption[] = ['off', '3s', '5s', '8s']

  const coerceThemeMode = (v: string): ThemeMode =>
    (VALID_THEMES.includes(v as ThemeMode) ? v : defaultPersistedSettings.themeMode) as ThemeMode
  const coerceNetwork = (v: string): NetworkOption =>
    (VALID_NETWORKS.includes(v as NetworkOption)
      ? v
      : defaultPersistedSettings.network) as NetworkOption
  const coerceAddressDisplay = (v: string): AddressDisplayOption =>
    (VALID_ADDRESS_DISPLAYS.includes(v as AddressDisplayOption)
      ? v
      : defaultPersistedSettings.addressDisplay) as AddressDisplayOption
  const coerceAutoDismiss = (v: string): AutoDismissOption =>
    (VALID_AUTO_DISMISSES.includes(v as AutoDismissOption)
      ? v
      : defaultPersistedSettings.autoDismiss) as AutoDismissOption
  /**
   * Coerce an `HH:mm` value from storage back to a canonical string. Falls back
   * to the configured default when the persisted value is missing, malformed, or
   * not a string — this is the recovery path for legacy payloads (no quiet hours
   * field) without throwing.
   */
  const coerceHHmm = (v: unknown, fallback: string): string => {
    const parsed = parseHHmm(v)
    return parsed.ok ? `${pad2(parsed.hours)}:${pad2(parsed.minutes)}` : fallback
  }
  const coerceLocale = (v: unknown): SupportedLocale =>
    isSupportedLocale(v) ? v : defaultPersistedSettings.locale

  const hasPersistedSettings = (
    value: Partial<PersistedSettings> | undefined
  ): value is Partial<PersistedSettings> => {
    if (!value || typeof value !== 'object') return false

    const entries = Object.entries(value) as Array<[keyof PersistedSettings, unknown]>
    for (const [key, entryValue] of entries) {
      if (key === 'themeMode' && typeof entryValue === 'string') {
        if (!VALID_THEMES.includes(entryValue as ThemeMode)) return false
      }
      if (key === 'network' && typeof entryValue === 'string') {
        if (!VALID_NETWORKS.includes(entryValue as NetworkOption)) return false
      }
      if (key === 'addressDisplay' && typeof entryValue === 'string') {
        if (!VALID_ADDRESS_DISPLAYS.includes(entryValue as AddressDisplayOption)) return false
      }
      if (key === 'autoDismiss' && typeof entryValue === 'string') {
        if (!VALID_AUTO_DISMISSES.includes(entryValue as AutoDismissOption)) return false
      }
      if (key === 'toastsEnabled' && typeof entryValue !== 'boolean') return false
      if (key === 'quietHoursEnabled' && typeof entryValue !== 'boolean') return false
      if (key === 'quietHoursStart' && typeof entryValue !== 'string') return false
      if (key === 'quietHoursEnd' && typeof entryValue !== 'string') return false
      if (key === 'unlockRemindersEnabled' && typeof entryValue !== 'boolean') return false
    }

    return true
  }

  const safePersistedSettingsRaw = hasPersistedSettings(persistedSettingsRaw)
    ? persistedSettingsRaw
    : defaultPersistedSettings

  const persistedSettings: PersistedSettings = {
    ...safePersistedSettingsRaw,
    themeMode: coerceThemeMode(safePersistedSettingsRaw.themeMode as unknown as string),
    network: coerceNetwork(safePersistedSettingsRaw.network as unknown as string),
    addressDisplay: coerceAddressDisplay(
      safePersistedSettingsRaw.addressDisplay as unknown as string
    ),
    autoDismiss: coerceAutoDismiss(safePersistedSettingsRaw.autoDismiss as unknown as string),
    quietHoursStart: coerceHHmm(
      safePersistedSettingsRaw.quietHoursStart,
      defaultPersistedSettings.quietHoursStart
    ),
    quietHoursEnd: coerceHHmm(
      safePersistedSettingsRaw.quietHoursEnd,
      defaultPersistedSettings.quietHoursEnd
    ),
    locale: coerceLocale(safePersistedSettingsRaw.locale),
  }

  const [themeMode, setThemeMode] = useState<ThemeMode>(persistedSettings.themeMode)
  const [network, setNetwork] = useState<NetworkOption>(persistedSettings.network)
  const [addressDisplay, setAddressDisplay] = useState<AddressDisplayOption>(
    persistedSettings.addressDisplay
  )
  const [toastsEnabled, setToastsEnabled] = useState<boolean>(persistedSettings.toastsEnabled)
  const [autoDismiss, setAutoDismiss] = useState<AutoDismissOption>(persistedSettings.autoDismiss)
  const [quietHoursEnabled, setQuietHoursEnabled] = useState<boolean>(
    persistedSettings.quietHoursEnabled
  )
  const [quietHoursStart, setQuietHoursStart] = useState<string>(persistedSettings.quietHoursStart)
  const [quietHoursEnd, setQuietHoursEnd] = useState<string>(persistedSettings.quietHoursEnd)
  const [unlockRemindersEnabled, setUnlockRemindersEnabled] = useState<boolean>(
    persistedSettings.unlockRemindersEnabled
  )

  // useLocale owns bundle loading, i18n.changeLanguage(), and its own localStorage key.
  // We initialise it with the coerced persisted value so the two stores stay in sync.
  const { locale, setLocale, isLoading: isLocaleLoading } = useLocale()

  // Tracks the last explicitly saved state; drives unsaved-changes detection and cancel.
  const [originalSettings, setOriginalSettings] = useState<PersistedSettings>(persistedSettings)

  // Offline outbox state: number of queued settings PATCHes awaiting replay.
  const [pendingOfflineSaveCount, setPendingOfflineSaveCount] = useState<number>(() =>
    getOutboxPendingCount()
  )

  // Keep the pending count in sync with the outbox (enqueue, flush, clear).
  useEffect(() => {
    setPendingOfflineSaveCount(getOutboxPendingCount())
    return subscribeOutbox(() => {
      setPendingOfflineSaveCount(getOutboxPendingCount())
    })
  }, [])

  // Replay queued settings PATCHes whenever connectivity returns.
  useEffect(() => {
    if (typeof window === 'undefined') return

    const handleOnline = () => {
      void flushOutbox()
    }

    window.addEventListener('online', handleOnline)
    // Opportunistically flush on mount in case we came back online while unmounted.
    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      void flushOutbox()
    }

    return () => window.removeEventListener('online', handleOnline)
  }, [])

  // Drop queued writes belonging to a previous identity epoch (wallet/network change).
  useEffect(() => {
    clearOutbox()
    setPendingOfflineSaveCount(getOutboxPendingCount())
  }, [network])

  const flushPendingOfflineSaves = useCallback(() => {
    void flushOutbox()
  }, [])

  const hasUnsavedChanges =
    themeMode !== originalSettings.themeMode ||
    network !== originalSettings.network ||
    addressDisplay !== originalSettings.addressDisplay ||
    toastsEnabled !== originalSettings.toastsEnabled ||
    autoDismiss !== originalSettings.autoDismiss ||
    quietHoursEnabled !== originalSettings.quietHoursEnabled ||
    quietHoursStart !== originalSettings.quietHoursStart ||
    quietHoursEnd !== originalSettings.quietHoursEnd ||
    unlockRemindersEnabled !== originalSettings.unlockRemindersEnabled ||
    locale !== originalSettings.locale

  const latestStateRef = useRef({
    themeMode,
    network,
    addressDisplay,
    toastsEnabled,
    autoDismiss,
    quietHoursEnabled,
    quietHoursStart,
    quietHoursEnd,
    unlockRemindersEnabled,
    locale,
    persistedSettings,
    originalSettings,
    setPersistedSettings,
    setLocale,
  })
  // eslint-disable-next-line react-hooks/refs -- keep ref synced so stable action callbacks read latest state
  latestStateRef.current = {
    themeMode,
    network,
    addressDisplay,
    toastsEnabled,
    autoDismiss,
    quietHoursEnabled,
    quietHoursStart,
    quietHoursEnd,
    unlockRemindersEnabled,
    locale,
    persistedSettings,
    originalSettings,
    setPersistedSettings,
    setLocale,
  }

  const stableSetLocale = useCallback((next: SupportedLocale): Promise<void> => {
    return latestStateRef.current.setLocale(next)
  }, [])

  const saveSettings = useCallback((next?: SettingsPayload) => {
    const current = latestStateRef.current
    // A caller that just changed state in the same event handler cannot rely on
    // the render closure (React batches updates), so prefer the explicit payload
    // when one is supplied. Omitting it commits the current context state.
    const payload: SettingsPayload = next ?? {
      themeMode: current.themeMode,
      network: current.network,
      addressDisplay: current.addressDisplay,
      toastsEnabled: current.toastsEnabled,
      autoDismiss: current.autoDismiss,
      quietHoursEnabled: current.quietHoursEnabled,
      quietHoursStart: current.quietHoursStart,
      quietHoursEnd: current.quietHoursEnd,
      unlockRemindersEnabled: current.unlockRemindersEnabled,
      locale: current.locale,
    }

    setThemeMode(payload.themeMode)
    setNetwork(payload.network)
    setAddressDisplay(payload.addressDisplay)
    setToastsEnabled(payload.toastsEnabled)
    setAutoDismiss(payload.autoDismiss)
    setQuietHoursEnabled(payload.quietHoursEnabled)
    setQuietHoursStart(payload.quietHoursStart)
    setQuietHoursEnd(payload.quietHoursEnd)
    setUnlockRemindersEnabled(payload.unlockRemindersEnabled)
    current.setPersistedSettings(payload)
    setOriginalSettings(payload)
    if (typeof window !== 'undefined') {
      window.dispatchEvent(createTypedCustomEvent(SETTINGS_EVENTS.UPDATED, payload))
    }

    // Never persist development-only pseudo-locales through the settings API.
    // Fall back to the last committed real locale, or English if there is none.
    const apiLocale = isPseudoLocale(payload.locale)
      ? isPseudoLocale(current.originalSettings.locale)
        ? 'en'
        : current.originalSettings.locale
      : payload.locale
    const apiPayload: SettingsPayload = { ...payload, locale: apiLocale }

    // Persist to the backend through the outbox-aware client. Network failures are
    // queued for replay; other failures are surfaced by updateSettings itself.
    void updateSettings(apiPayload).catch(() => {
      // updateSettings already enqueues network failures; swallow here so the
      // local save still succeeds and the indicator reflects the queued state.
    })
  }, [])

  const applyThemeMode = useCallback((mode: ThemeMode) => {
    const current = latestStateRef.current
    const next: PersistedSettings = { ...current.persistedSettings, themeMode: mode }
    setThemeMode(mode)
    current.setPersistedSettings(next)
    setOriginalSettings((prev) => ({ ...prev, themeMode: mode }))
    if (typeof window !== 'undefined') {
      window.dispatchEvent(createTypedCustomEvent(SETTINGS_EVENTS.UPDATED, next))
    }
  }, [])

  const resetToDefaults = useCallback(() => {
    const defaults = {
      themeMode: defaultPersistedSettings.themeMode,
      network: defaultPersistedSettings.network,
      addressDisplay: defaultPersistedSettings.addressDisplay,
      toastsEnabled: defaultPersistedSettings.toastsEnabled,
      autoDismiss: defaultPersistedSettings.autoDismiss,
      quietHoursEnabled: defaultPersistedSettings.quietHoursEnabled,
      quietHoursStart: defaultPersistedSettings.quietHoursStart,
      quietHoursEnd: defaultPersistedSettings.quietHoursEnd,
      unlockRemindersEnabled: defaultPersistedSettings.unlockRemindersEnabled,
      locale: defaultPersistedSettings.locale,
    }

    setThemeMode(defaults.themeMode)
    setNetwork(defaults.network)
    setAddressDisplay(defaults.addressDisplay)
    setToastsEnabled(defaults.toastsEnabled)
    setAutoDismiss(defaults.autoDismiss)
    setQuietHoursEnabled(defaults.quietHoursEnabled)
    setQuietHoursStart(defaults.quietHoursStart)
    setQuietHoursEnd(defaults.quietHoursEnd)
    setUnlockRemindersEnabled(defaults.unlockRemindersEnabled)
    latestStateRef.current.setPersistedSettings(defaults)
    setOriginalSettings(defaults)

    if (typeof window !== 'undefined') {
      window.dispatchEvent(createTypedCustomEvent(SETTINGS_EVENTS.UPDATED, defaults))
    }
  }, [])

  const cancelSettings = useCallback(() => {
    const orig = latestStateRef.current.originalSettings
    setThemeMode(orig.themeMode)
    setNetwork(orig.network)
    setAddressDisplay(orig.addressDisplay)
    setToastsEnabled(orig.toastsEnabled)
    setAutoDismiss(orig.autoDismiss)
    setQuietHoursEnabled(orig.quietHoursEnabled)
    setQuietHoursStart(orig.quietHoursStart)
    setQuietHoursEnd(orig.quietHoursEnd)
    setUnlockRemindersEnabled(orig.unlockRemindersEnabled)
    void stableSetLocale(orig.locale)
  }, [stableSetLocale])

  // Apply theme to document and keep it in sync with the system preference.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const root = window.document.documentElement

    const apply = () => {
      if (themeMode === 'system') {
        const isDark = window.matchMedia('(prefers-color-scheme: dark)').matches
        root.setAttribute('data-theme', isDark ? 'dark' : 'light')
      } else {
        root.setAttribute('data-theme', themeMode)
      }
    }

    apply()

    if (themeMode !== 'system') return

    const mql = window.matchMedia('(prefers-color-scheme: dark)')
    const handler = () => apply()
    mql.addEventListener?.('change', handler)
    return () => mql.removeEventListener?.('change', handler)
  }, [themeMode])

  const stateValue = useMemo<SettingsStateValue>(
    () => ({
      themeMode,
      network,
      addressDisplay,
      toastsEnabled,
      autoDismiss,
      quietHoursEnabled,
      quietHoursStart,
      quietHoursEnd,
      unlockRemindersEnabled,
      locale,
      isLocaleLoading,
      hasUnsavedChanges,
      hasPendingOfflineSave: pendingOfflineSaveCount > 0,
      pendingOfflineSaveCount,
    }),
    [
      themeMode,
      network,
      addressDisplay,
      toastsEnabled,
      autoDismiss,
      quietHoursEnabled,
      quietHoursStart,
      quietHoursEnd,
      unlockRemindersEnabled,
      locale,
      isLocaleLoading,
      hasUnsavedChanges,
      pendingOfflineSaveCount,
    ]
  )

  const actionsValue = useMemo<SettingsActionsValue>(
    () => ({
      setThemeMode,
      setNetwork,
      setAddressDisplay,
      setToastsEnabled,
      setAutoDismiss,
      setQuietHoursEnabled,
      setQuietHoursStart,
      setQuietHoursEnd,
      setUnlockRemindersEnabled,
      setLocale: stableSetLocale,
      saveSettings,
      applyThemeMode,
      resetToDefaults,
      cancelSettings,
      flushPendingOfflineSaves,
    }),
    [
      stableSetLocale,
      saveSettings,
      applyThemeMode,
      resetToDefaults,
      cancelSettings,
      flushPendingOfflineSaves,
    ]
  )

  return (
    <SettingsActionsContext.Provider value={actionsValue}>
      <SettingsStateContext.Provider value={stateValue}>
        {children}
      </SettingsStateContext.Provider>
    </SettingsActionsContext.Provider>
  )
}
