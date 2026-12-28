import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  DEFAULT_SETTINGS,
  useSettings,
  type NetworkOption,
  type SettingsPayload,
} from '../context/SettingsContext'
import { useWallet } from '../context/WalletContext'
import { useToast } from '../components/ToastProvider'
import ConfirmDialog from '../components/ConfirmDialog'
import UnsavedChangesGuard, { UnsavedChangesDialog } from '../components/UnsavedChangesGuard'
import { FormField, Input } from '../components/forms'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { parseHHmm } from '../lib/quietHours'
import { readPendingTransactions } from '../lib/pendingTransactionsStorage'
import { getNetworkLabel } from '../lib/networkLabels'
import {
  getNotificationPermission,
  requestNotificationPermission,
  type NotificationPermissionState,
} from '../lib/unlockReminders'
import { useDebouncedAutoSave } from '../hooks/useDebouncedAutoSave'
import { useSettingsBackup } from '../hooks/useSettingsBackup'
import { AutoSaveIndicator, type AutoSaveIndicatorLabels } from '../components/indicators'
import { updateSettings } from '../api/settings'
import { AUTO_SAVE_DEFAULTS } from '../config/autoSave'
import { useAddressBook } from '../hooks/useAddressBook'
import { formatAddressForDisplay, type AddressDisplayMode } from '../lib/stellar'
import AppearanceSection from './settings/AppearanceSection'
import NetworkSection from './settings/NetworkSection'
import DisplaySection from './settings/DisplaySection'
import NotificationsSection from './settings/NotificationsSection'
import BackupSection from './settings/BackupSection'
import './Settings.css'

export default function Settings() {
  const { t } = useTranslation()
  const {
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
    saveSettings,
    resetToDefaults,
  } = useSettings()
  const { addToast } = useToast()
  const {
    entries: addressBookEntries,
    addEntry,
    updateEntry,
    removeEntry,
    maxEntries,
  } = useAddressBook()
  const { address, isConnected } = useWallet()

  useDocumentTitle(t('settings.title'))

  // Address book form state
  const [newLabel, setNewLabel] = useState('')
  const [newAddress, setNewAddress] = useState('')
  const [addressBookError, setAddressBookError] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editLabel, setEditLabel] = useState('')
  const [editAddress, setEditAddress] = useState('')
  const [editError, setEditError] = useState<string | null>(null)

  const handleAddAddressBookEntry = (e: React.FormEvent) => {
    e.preventDefault()
    const result = addEntry(newLabel, newAddress)
    if (!result.ok) {
      setAddressBookError(result.error)
      return
    }
    setAddressBookError(null)
    setNewLabel('')
    setNewAddress('')
    addToast('success', `Saved "${result.entry.label}" to address book`)
  }

  const handleStartEdit = (id: string, label: string, address: string) => {
    setEditingId(id)
    setEditLabel(label)
    setEditAddress(address)
    setEditError(null)
  }

  const handleSaveEdit = (id: string) => {
    const result = updateEntry(id, editLabel, editAddress)
    if (!result.ok) {
      setEditError(result.error)
      return
    }
    setEditingId(null)
    setEditError(null)
    addToast('success', `Updated "${result.entry.label}"`)
  }

  const handleCancelEdit = () => {
    setEditingId(null)
    setEditError(null)
  }

  const handleRemoveEntry = (id: string, label: string) => {
    removeEntry(id)
    if (editingId === id) {
      setEditingId(null)
      setEditError(null)
    }
    addToast('info', `Removed "${label}" from address book`)
  }

  // Single settings model: every control on this page edits `draft`. Nothing
  // reaches the context, localStorage or the server until Save (or import
  // confirm). The dirty check compares the draft against the committed context
  // values, which only change through `saveSettings`. The draft deliberately
  // does not auto-resync on context changes so incidental mutations elsewhere
  // cannot silently discard pending edits.
  const [draft, setDraft] = useState<SettingsPayload>(() => ({
    themeMode: themeMode as SettingsPayload['themeMode'],
    network,
    addressDisplay,
    toastsEnabled,
    autoDismiss,
    quietHoursEnabled,
    quietHoursStart,
    quietHoursEnd,
    unlockRemindersEnabled,
    locale,
  }))

  const isDirty =
    draft.themeMode !== themeMode ||
    draft.network !== network ||
    draft.addressDisplay !== addressDisplay ||
    draft.toastsEnabled !== toastsEnabled ||
    draft.autoDismiss !== autoDismiss ||
    draft.quietHoursEnabled !== quietHoursEnabled ||
    draft.quietHoursStart !== quietHoursStart ||
    draft.quietHoursEnd !== quietHoursEnd ||
    draft.unlockRemindersEnabled !== unlockRemindersEnabled ||
    draft.locale !== locale

  const updateDraft = <K extends keyof SettingsPayload>(key: K, value: SettingsPayload[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }))
  }

  const [pendingNetworkSwitch, setPendingNetworkSwitch] = useState<{
    nextNetwork: NetworkOption
    pendingCount: number
  } | null>(null)
  const [cancelDiscardOpen, setCancelDiscardOpen] = useState(false)

  const handleNetworkChange = useCallback(
    (nextNetwork: NetworkOption) => {
      if (nextNetwork === draft.network) return

      const pendingCount =
        isConnected && address
          ? readPendingTransactions(draft.network, address).filter((tx) => tx.status === 'pending')
              .length
          : 0

      if (pendingCount > 0) {
        setPendingNetworkSwitch({ nextNetwork, pendingCount })
        return
      }

      setDraft((prev) => ({ ...prev, network: nextNetwork }))
    },
    [draft.network, isConnected, address]
  )

  const handleNetworkSwitchConfirm = useCallback(() => {
    if (!pendingNetworkSwitch) return
    setDraft((prev) => ({ ...prev, network: pendingNetworkSwitch.nextNetwork }))
    setPendingNetworkSwitch(null)
  }, [pendingNetworkSwitch])

  const handleNetworkSwitchCancel = useCallback(() => {
    setPendingNetworkSwitch(null)
  }, [])

  // Validate quiet hours draft: start and end must be valid HH:mm and must
  // differ. The provider falls back to defaults for invalid values, but we
  // surface the error inline so the user can correct bad input.
  const quietHoursError = useMemo(() => {
    if (parseHHmm(draft.quietHoursStart).ok === false) {
      return t('settings.notifications.quietHours.invalidFormat')
    }
    if (parseHHmm(draft.quietHoursEnd).ok === false) {
      return t('settings.notifications.quietHours.invalidFormat')
    }
    if (draft.quietHoursStart === draft.quietHoursEnd) {
      return t('settings.notifications.quietHours.invalidRange')
    }
    return undefined
  }, [draft.quietHoursStart, draft.quietHoursEnd, t])

  // Notification permission is a browser-level grant rather than a setting, so
  // it is read from the Notification API. The button below (and enabling the
  // toggle) updates it; a denial simply leaves the feature inert.
  const [notificationPermission, setNotificationPermission] =
    useState<NotificationPermissionState>(getNotificationPermission)

  const requestUnlockReminderPermission = useCallback(async () => {
    setNotificationPermission(await requestNotificationPermission())
  }, [])

  const handleUnlockRemindersToggle = (enabled: boolean) => {
    updateDraft('unlockRemindersEnabled', enabled)
    // Ask while the click/keypress gesture is still active, otherwise browsers
    // may suppress the permission prompt.
    if (enabled && notificationPermission === 'default') {
      void requestUnlockReminderPermission()
    }
  }

  // Field-by-field equality. Memoized so reference stability keeps the auto-save
  // hook's internal effect from re-firing on every parent render.
  const draftIsEqual = useCallback(
    (a: SettingsPayload, b: SettingsPayload) =>
      a.themeMode === b.themeMode &&
      a.network === b.network &&
      a.addressDisplay === b.addressDisplay &&
      a.toastsEnabled === b.toastsEnabled &&
      a.autoDismiss === b.autoDismiss &&
      a.quietHoursEnabled === b.quietHoursEnabled &&
      a.quietHoursStart === b.quietHoursStart &&
      a.quietHoursEnd === b.quietHoursEnd &&
      a.unlockRemindersEnabled === b.unlockRemindersEnabled &&
      a.locale === b.locale,
    []
  )

  // Committed settings live in the context; they only change when the user
  // saves or imports. The auto-save hook syncs *these*, never the draft, so an
  // in-progress edit can never be PATCHed before it is committed.
  const committedSettings = useMemo<SettingsPayload>(
    () => ({
      themeMode: themeMode as SettingsPayload['themeMode'],
      network,
      addressDisplay,
      toastsEnabled,
      autoDismiss,
      quietHoursEnabled,
      quietHoursStart,
      quietHoursEnd,
      unlockRemindersEnabled,
      locale,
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
    ]
  )

  // Server sync is opt-in. Deployments without an API leave this unset, so the
  // hook stays parked (`value: undefined`) and the indicator never errors. When
  // enabled, an invalid quiet-hours draft also parks the hook.
  const settingsSyncEnabled = import.meta.env.VITE_SETTINGS_SYNC_ENABLED === 'true'

  const autoSave = useDebouncedAutoSave<SettingsPayload>({
    value: settingsSyncEnabled && !quietHoursError ? committedSettings : undefined,
    save: updateSettings,
    delayMs: AUTO_SAVE_DEFAULTS.DEBOUNCE_MS,
    isEqual: draftIsEqual,
  })

  const autoSaveLabels = useMemo<AutoSaveIndicatorLabels>(
    () => ({
      saving: t('settings.autoSave.saving'),
      saved: t('settings.autoSave.saved'),
      savedRelative: (relative: string) => t('settings.autoSave.savedRelative', { when: relative }),
      error: t('settings.autoSave.error'),
      retry: t('settings.autoSave.retry'),
    }),
    [t]
  )

  const handleRetry = useCallback(() => {
    void autoSave.saveNow()
  }, [autoSave])

  const handleSave = () => {
    if (!isDirty) return
    if (quietHoursError) return
    // Pass the explicit payload: `saveSettings` persists and commits exactly
    // this snapshot, avoiding the stale-render race that previously reverted
    // the change that was just made.
    saveSettings({ ...draft })
    addToast('success', t('settings.toasts.saved'))
  }

  const handleCancel = () => {
    if (isDirty) {
      setCancelDiscardOpen(true)
      return
    }

    discardDraft()
  }

  const discardDraft = () => {
    setDraft(committedSettings)
    setCancelDiscardOpen(false)
    addToast('info', t('settings.toasts.reverted'))
  }

  const keepEditing = () => setCancelDiscardOpen(false)

  useEffect(() => {
    if (!isDirty) return
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault()
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [isDirty])

  const resetButtonRef = useRef<HTMLButtonElement>(null)
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false)

  const handleResetConfirm = useCallback(() => {
    const previousDraft = { ...draft }
    try {
      setDraft({ ...DEFAULT_SETTINGS })
      resetToDefaults()
      setResetConfirmOpen(false)
      addToast('success', t('settings.toasts.reset'))
    } catch {
      setDraft(previousDraft)
      setResetConfirmOpen(false)
      addToast('danger', t('settings.toasts.resetFailed'))
    }
  }, [draft, resetToDefaults, addToast, t])

  const handleResetCancel = useCallback(() => {
    setResetConfirmOpen(false)
  }, [])

  const handleImportedPayload = useCallback(
    (payload: SettingsPayload) => {
      // Import is a commit path: mirror the imported values into the draft and
      // hand the same snapshot to `saveSettings`, so the page and the committed
      // context can never diverge.
      setDraft(payload)
      saveSettings(payload)
    },
    [saveSettings]
  )

  const backup = useSettingsBackup({
    currentSettings: committedSettings,
    onImportConfirm: handleImportedPayload,
  })

  return (
    <div className="settings-page">
      <h1 style={{ marginTop: 0 }}>{t('settings.title')}</h1>

      {/* ── Appearance ──────────────────────────────────────────── */}
      <AppearanceSection
        themeMode={draft.themeMode}
        onChange={(v) => updateDraft('themeMode', v)}
      />

      <NetworkSection network={draft.network} onChange={handleNetworkChange} />

      <DisplaySection
        addressDisplay={draft.addressDisplay}
        onChange={(v) => updateDraft('addressDisplay', v)}
      />

      <section className="settings-section" aria-labelledby="address-book-heading">
        <h2 id="address-book-heading">Address Book</h2>
        <p className="settings-section__description">
          Save trusted Stellar counterparties for quick selection ({addressBookEntries.length} /{' '}
          {maxEntries}).
        </p>

        <form
          onSubmit={handleAddAddressBookEntry}
          className="settings-address-book-form"
          noValidate
        >
          <FormField id="address-book-label" label="Label">
            <Input
              value={newLabel}
              onChange={(e) => {
                setNewLabel(e.target.value)
                if (addressBookError) setAddressBookError(null)
              }}
              placeholder="e.g. Treasury, Alice"
              maxLength={64}
              autoComplete="off"
            />
          </FormField>

          <FormField id="address-book-address" label="Stellar address">
            <Input
              value={newAddress}
              onChange={(e) => {
                setNewAddress(e.target.value)
                if (addressBookError) setAddressBookError(null)
              }}
              placeholder="G..."
              autoComplete="off"
            />
          </FormField>

          {addressBookError && (
            <div role="alert" className="settings-address-book-error">
              {addressBookError}
            </div>
          )}

          <button type="submit" className="settings-btn settings-btn--secondary">
            Add address
          </button>
        </form>

        {addressBookEntries.length === 0 ? (
          <p className="settings-field-hint">No saved addresses yet for this wallet and network.</p>
        ) : (
          <ul className="settings-address-book-list" aria-label="Saved addresses">
            {addressBookEntries.map((entry) => (
              <li key={entry.id} className="settings-address-book-item">
                {editingId === entry.id ? (
                  <div className="settings-address-book-edit">
                    <Input
                      aria-label="Edit label"
                      value={editLabel}
                      onChange={(e) => {
                        setEditLabel(e.target.value)
                        if (editError) setEditError(null)
                      }}
                      maxLength={64}
                    />
                    <Input
                      aria-label="Edit Stellar address"
                      value={editAddress}
                      onChange={(e) => {
                        setEditAddress(e.target.value)
                        if (editError) setEditError(null)
                      }}
                    />
                    {editError && (
                      <div role="alert" className="settings-address-book-error">
                        {editError}
                      </div>
                    )}
                    <div className="settings-address-book-item-actions">
                      <button
                        type="button"
                        className="settings-btn settings-btn--primary"
                        onClick={() => handleSaveEdit(entry.id)}
                      >
                        Save entry
                      </button>
                      <button
                        type="button"
                        className="settings-btn settings-btn--secondary"
                        onClick={handleCancelEdit}
                      >
                        Cancel edit
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="settings-address-book-row">
                    <div className="settings-address-book-info">
                      <strong>{entry.label}</strong>{' '}
                      <code>
                        {formatAddressForDisplay(
                          entry.address,
                          addressDisplay as AddressDisplayMode
                        )}
                      </code>
                    </div>
                    <div className="settings-address-book-item-actions">
                      <button
                        type="button"
                        className="settings-btn settings-btn--secondary"
                        onClick={() => handleStartEdit(entry.id, entry.label, entry.address)}
                        aria-label={`Edit ${entry.label}`}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="settings-btn settings-btn--secondary"
                        onClick={() => handleRemoveEntry(entry.id, entry.label)}
                        aria-label={`Remove ${entry.label}`}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <NotificationsSection
        toastsEnabled={draft.toastsEnabled}
        autoDismiss={draft.autoDismiss}
        quietHoursEnabled={draft.quietHoursEnabled}
        quietHoursStart={draft.quietHoursStart}
        quietHoursEnd={draft.quietHoursEnd}
        quietHoursError={quietHoursError}
        unlockRemindersEnabled={draft.unlockRemindersEnabled}
        notificationPermission={notificationPermission}
        onToastsEnabledChange={(v) => updateDraft('toastsEnabled', v)}
        onAutoDismissChange={(v) => updateDraft('autoDismiss', v)}
        onQuietHoursEnabledChange={(v) => updateDraft('quietHoursEnabled', v)}
        onQuietHoursStartChange={(v) => updateDraft('quietHoursStart', v)}
        onQuietHoursEndChange={(v) => updateDraft('quietHoursEnd', v)}
        onPreviewToast={() => addToast('info', t('settings.toasts.preview'))}
        onUnlockRemindersChange={handleUnlockRemindersToggle}
        onRequestNotificationPermission={() => void requestUnlockReminderPermission()}
      />

      <BackupSection
        fileInputRef={backup.fileInputRef}
        importError={backup.importError}
        importConfirmOpen={backup.importConfirmOpen}
        importFileName={backup.importFileName}
        diffs={backup.diffs}
        hasImportPreview={backup.importPreview !== null}
        onExport={backup.handleExport}
        onFileChange={backup.handleFileChange}
        onResetImport={backup.resetImportState}
        onImportConfirm={backup.handleImportConfirm}
        onImportCancel={backup.handleImportCancel}
      />

      {/* ── Actions bar ─────────────────────────────────────────── */}
      <div className="settings-actions" role="group" aria-label={t('settings.actions.ariaLabel')}>
        <AutoSaveIndicator
          status={autoSave.status}
          lastSavedAt={autoSave.lastSavedAt}
          labels={autoSaveLabels}
          onRetry={handleRetry}
        />
        <button
          type="button"
          className="settings-btn settings-btn--primary"
          onClick={handleSave}
          disabled={!isDirty || !!quietHoursError}
          aria-disabled={!isDirty || !!quietHoursError}
        >
          {isDirty ? t('settings.actions.save') : t('settings.actions.saved')}
        </button>
        <button
          type="button"
          className="settings-btn settings-btn--secondary"
          onClick={handleCancel}
        >
          {t('settings.actions.cancel')}
        </button>
        <button
          ref={resetButtonRef}
          type="button"
          className="settings-btn settings-btn--secondary"
          onClick={() => setResetConfirmOpen(true)}
        >
          {t('settings.actions.resetToDefaults')}
        </button>
      </div>

      <ConfirmDialog
        open={pendingNetworkSwitch !== null}
        title={t('settings.networkSwitchDialog.title')}
        subtitle={t('settings.networkSwitchDialog.subtitle')}
        description={
          pendingNetworkSwitch ? (
            <p>
              {t('settings.networkSwitchDialog.description', {
                count: pendingNetworkSwitch.pendingCount,
                currentNetwork: getNetworkLabel(draft.network),
                targetNetwork: getNetworkLabel(pendingNetworkSwitch.nextNetwork),
              })}
            </p>
          ) : null
        }
        confirmLabel={t('settings.networkSwitchDialog.confirmLabel')}
        confirmHint={t('settings.networkSwitchDialog.confirmHint', {
          currentNetwork: getNetworkLabel(draft.network),
        })}
        variant="info"
        onConfirm={handleNetworkSwitchConfirm}
        onCancel={handleNetworkSwitchCancel}
      />

      <ConfirmDialog
        open={resetConfirmOpen}
        title={t('settings.resetDialog.title')}
        description={<p>{t('settings.resetDialog.description')}</p>}
        confirmLabel={t('settings.resetDialog.confirmLabel')}
        confirmHint={t('settings.resetDialog.confirmHint')}
        returnFocusRef={resetButtonRef}
        onConfirm={handleResetConfirm}
        onCancel={handleResetCancel}
      />
      <UnsavedChangesGuard isDirty={isDirty} />
      <UnsavedChangesDialog
        open={cancelDiscardOpen}
        onDiscard={discardDraft}
        onKeepEditing={keepEditing}
      />
    </div>
  )
}
