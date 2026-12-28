import React, { useCallback, useState, useRef, useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { FormField } from './forms/FormField'
import QRScannerDialog from './QRScannerDialog'
import './AddressInput.css'
import { useSettings } from '../context/SettingsContext'
import { useAddressBook } from '../hooks/useAddressBook'
import {
  isValidStellarAddress,
  truncateAddress,
  formatAddressForDisplay,
  sanitizeAddressInput,
  type AddressDisplayMode,
} from '../lib/stellar'

export { truncateAddress, formatAddressForDisplay, type AddressDisplayMode }

interface AddressInputProps {
  id: string
  label?: string
  value: string
  onChange: (value: string) => void
  onValidationChange?: (isValid: boolean) => void
  disabled?: boolean
  /**
   * Renders the field in a busy state and suppresses interaction while a
   * read/resolve is in flight. Never masks the user's current value.
   */
  isLoading?: boolean
  className?: string
  /**
   * External validation message (e.g. required-on-submit).
   * Takes precedence over the built-in format error when provided.
   */
  error?: string
  onPasteError?: (error: unknown) => void
}

/**
 * Internal component to handle prop injection from FormField
 */
interface AddressInputInnerProps {
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: 'true' | 'false'
  inputRef: React.RefObject<HTMLInputElement>
  value: string
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void
  onPaste: (e: React.ClipboardEvent<HTMLInputElement>) => void
  onBlur: () => void
  onFocus: () => void
  disabled: boolean
  handlePaste: () => void
  focused: boolean
  showError: boolean
  showSuccess: boolean
  hasAddressBook: boolean
  pickerOpen: boolean
  listboxId: string
  toggleButtonRef: React.RefObject<HTMLButtonElement>
  onTogglePicker: () => void
  onOpenScanner: () => void
}

function AddressInputInner({
  id,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  inputRef,
  value,
  onChange,
  onPaste,
  onBlur,
  onFocus,
  disabled,
  handlePaste,
  focused,
  showError,
  showSuccess,
  hasAddressBook,
  pickerOpen,
  listboxId,
  toggleButtonRef,
  onTogglePicker,
  onOpenScanner,
}: AddressInputInnerProps) {
  const { t } = useTranslation()

  return (
    <div
      className={`address-input-container ${focused ? 'address-input-container--focused' : ''} ${showError ? 'address-input-container--error' : ''} ${showSuccess ? 'address-input-container--success' : ''}`}
    >
      <input
        ref={inputRef}
        type="text"
        id={id}
        aria-describedby={ariaDescribedBy}
        aria-invalid={ariaInvalid}
        value={value}
        onChange={onChange}
        onPaste={onPaste}
        onBlur={onBlur}
        onFocus={onFocus}
        disabled={disabled}
        placeholder={t('forms.address.placeholder')}
        className="address-input-field"
        spellCheck="false"
        autoComplete="off"
        autoCapitalize="off"
      />

      {hasAddressBook && (
        <button
          ref={toggleButtonRef}
          type="button"
          onClick={onTogglePicker}
          disabled={disabled}
          className="address-input-book-button"
          aria-label={t('forms.address.chooseFromAddressBook')}
          title={t('forms.address.chooseFromAddressBook')}
          aria-haspopup="listbox"
          aria-expanded={pickerOpen}
          aria-controls={listboxId}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <path
              d="M3 2.5C3 1.94772 3.44772 1.5 4 1.5H12.5C13.0523 1.5 13.5 1.94772 13.5 2.5V13.5C13.5 14.0523 13.0523 14.5 12.5 14.5H4C3.44772 14.5 3 14.0523 3 13.5V2.5Z"
              stroke="currentColor"
              strokeWidth="1.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M5.5 5H11M5.5 8H11M5.5 11H9"
              stroke="currentColor"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
          </svg>
        </button>
      )}

      <button
        type="button"
        onClick={onOpenScanner}
        disabled={disabled}
        className="address-input-scan-button"
        aria-label="Scan QR code"
        title="Scan QR code"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <path
            d="M2 5.5V3.5C2 2.67157 2.67157 2 3.5 2H5.5M10.5 2H12.5C13.3284 2 14 2.67157 14 3.5V5.5M14 10.5V12.5C14 13.3284 13.3284 14 12.5 14H10.5M5.5 14H3.5C2.67157 14 2 13.3284 2 12.5V10.5"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M5.5 5.5H7.5V7.5H5.5V5.5ZM8.5 8.5H10.5V10.5H8.5V8.5ZM5.5 8.5H7.5M8.5 5.5H10.5M5.5 10.5H7.5V10.5"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      <button
        type="button"
        onClick={handlePaste}
        disabled={disabled}
        className="address-input-paste-button"
        aria-label={t('forms.address.pasteFromClipboard')}
        title={t('forms.address.pasteFromClipboard')}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <path
            d="M10.5 9H5.5C4.67157 9 4 9.67157 4 10.5V11.5C4 12.3284 4.67157 13 5.5 13H10.5C11.3284 13 12 12.3284 12 11.5V10.5C12 9.67157 11.3284 9 10.5 9Z"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
    </div>
  )
}

export default function AddressInput({
  id,
  label,
  value,
  onChange,
  onValidationChange,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- prop reserved for future disabled state handling
  disabled = false,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- prop reserved for future loading state UI
  isLoading = false,
  className = '',
  error: externalError,
  onPasteError,
}: AddressInputProps) {
  const { t } = useTranslation()
  const { addressDisplay } = useSettings()
  const { entries: addressBookEntries, addEntry } = useAddressBook()

  // For detecting if the address is already saved
  const getLabelForAddress = (addr: string): string | undefined => {
    return addressBookEntries.find((e) => e.address === addr)?.label
  }

  const wrapperRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const toggleButtonRef = useRef<HTMLButtonElement>(null)
  const comboboxInputRef = useRef<HTMLInputElement>(null)
  const labelInputRef = useRef<HTMLInputElement>(null)

  const [focused, setFocused] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [sanitizationError, setSanitizationError] = useState<string | undefined>(undefined)
  const [pasteFailed, setPasteFailed] = useState(false)

  const [pickerOpen, setPickerOpen] = useState(false)
  const [filterQuery, setFilterQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [scannerOpen, setScannerOpen] = useState(false)

  // Save flow state
  const [saveMode, setSaveMode] = useState(false)
  const [saveLabel, setSaveLabel] = useState('')
  const [saveError, setSaveError] = useState<string | undefined>(undefined)
  const [isSaving, setIsSaving] = useState(false)

  const hasAddressBook = addressBookEntries.length > 0
  const listboxId = `${id}-address-book-listbox`
  const isDisabled = disabled || isLoading

  const filteredEntries = useMemo(() => {
    const q = filterQuery.trim().toLowerCase()
    if (!q) return addressBookEntries
    return addressBookEntries.filter(
      (entry) => entry.label.toLowerCase().includes(q) || entry.address.toLowerCase().includes(q)
    )
  }, [addressBookEntries, filterQuery])

  // Keep activeIndex within bounds when filter changes
  useEffect(() => {
    if (activeIndex >= filteredEntries.length) {
      setActiveIndex(0)
    }
  }, [filteredEntries.length, activeIndex])

  // Focus combobox input when picker opens
  useEffect(() => {
    if (pickerOpen) {
      comboboxInputRef.current?.focus()
    }
  }, [pickerOpen])

  // Focus label input when save mode is activated
  useEffect(() => {
    if (saveMode && labelInputRef.current) {
      labelInputRef.current.focus()
    }
  }, [saveMode])

  // Close picker on outside click
  useEffect(() => {
    if (!pickerOpen) return
    const handleOutsideClick = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setPickerOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [pickerOpen])

  const isValid = isValidStellarAddress(value)
  const isEmpty = !value
  const looksLikeFormatValid = /^G[A-Z0-9]{55}$/.test(value)
  const showError = attempted && !isValid && !isEmpty
  const showSuccess = attempted && isValid && !sanitizationError

  // Check if address is already in address book
  const existingLabel = getLabelForAddress(value)
  const canSave = showSuccess && !existingLabel

  // Notify parent of validation state change
  useEffect(() => {
    onValidationChange?.(isValid)
  }, [isValid, onValidationChange])

  const applySanitizedValue = (raw: string) => {
    const sanitized = sanitizeAddressInput(raw)
    if (sanitized.ok) {
      setSanitizationError(undefined)
      onChange(sanitized.value)
    } else {
      setSanitizationError(sanitized.error.message)
      onChange(sanitized.fallbackValue)
    }
    setAttempted(true)
  }

  const handleOpenScanner = () => {
    if (isDisabled) return
    setScannerOpen(true)
  }

  const handleCloseScanner = () => {
    setScannerOpen(false)
    inputRef.current?.focus()
  }

  const handleScan = (scannedValue: string) => {
    setPasteFailed(false)
    applySanitizedValue(scannedValue)
    handleCloseScanner()
  }

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newValue = e.target.value
    setSanitizationError(undefined)
    onChange(newValue)

    // Mark as attempted if user starts typing
    if (!attempted) {
      setAttempted(true)
    }
    // Any manual edit clears a prior paste failure.
    if (pasteFailed) {
      setPasteFailed(false)
    }
  }

  const handleNativePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData?.getData('text')
    if (typeof pasted === 'string' && pasted.length > 0) {
      e.preventDefault()
      applySanitizedValue(pasted)
    }
  }

  const handleBlur = () => {
    setFocused(false)
    setAttempted(true)
  }

  const handleFocus = () => {
    setFocused(true)
  }

  /**
   * Paste handler.
   *
   * Invariants:
   * - Never overwrite the existing value with an empty clipboard result.
   * - Never clear or corrupt the existing value on failure.
   * - On failure, focus the input so the user can manually paste.
   * - Always route accepted clipboard text through the shared sanitizer so a
   *   `stellar:` prefix is stripped and suspicious characters are flagged.
   */
  const handlePaste = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText()
      if (!text || !text.trim()) {
        throw new Error('Clipboard is empty')
      }
      setPasteFailed(false)
      applySanitizedValue(text)

      // Focus the input after paste
      if (inputRef.current) {
        inputRef.current.focus()
      }
    } catch (err) {
      // Clipboard API not available or permission denied.
      // Fallback: focus input for manual paste and surface a diagnostic
      // without exposing clipboard contents.
      setPasteFailed(true)
      onPasteError?.(err)
      if (inputRef.current) {
        inputRef.current.focus()
      }
    }
  }, [onPasteError])

  const handleSelectEntry = (address: string) => {
    setSanitizationError(undefined)
    onChange(address)
    setAttempted(true)
    setPickerOpen(false)
    setFilterQuery('')
    setSaveMode(false)
    setSaveLabel('')
    setSaveError(undefined)
    inputRef.current?.focus()
  }

  const handleTogglePicker = () => {
    setPickerOpen((prev) => {
      const next = !prev
      if (next) {
        setFilterQuery('')
        setActiveIndex(0)
      }
      return next
    })
  }

  const handleSaveLabel = async () => {
    if (!saveLabel.trim()) {
      setSaveError(t('forms.address.labelRequired'))
      return
    }

    if (!isValid || !value) {
      setSaveError('Invalid address')
      return
    }

    setIsSaving(true)
    setSaveError(undefined)

    try {
      const result = addEntry(saveLabel.trim(), value)
      if (result.ok) {
        // Success: reset save mode
        setSaveMode(false)
        setSaveLabel('')
        setSaveError(undefined)
        inputRef.current?.focus()
      } else {
        setSaveError(result.error)
      }
    } catch (err) {
      setSaveError('Failed to save address')
    } finally {
      setIsSaving(false)
    }
  }

  const handleCancelSave = () => {
    setSaveMode(false)
    setSaveLabel('')
    setSaveError(undefined)
    inputRef.current?.focus()
  }

  const handleSaveLabelKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      void handleSaveLabel()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      handleCancelSave()
    }
  }

  const handleComboboxKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      setPickerOpen(false)
      toggleButtonRef.current?.focus()
      return
    }

    if (filteredEntries.length === 0) return

    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIndex((prev) => (prev + 1) % filteredEntries.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIndex((prev) => (prev - 1 + filteredEntries.length) % filteredEntries.length)
    } else if (e.key === 'Home') {
      e.preventDefault()
      setActiveIndex(0)
    } else if (e.key === 'End') {
      e.preventDefault()
      setActiveIndex(filteredEntries.length - 1)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const selected = filteredEntries[activeIndex]
      if (selected) {
        handleSelectEntry(selected.address)
      }
    }
  }

  const formatError = showError
    ? looksLikeFormatValid
      ? t('forms.address.invalidChecksum')
      : t('forms.address.invalidFormat')
    : undefined
  const pasteError = pasteFailed ? t('forms.address.clipboardError') : undefined
  const error = externalError ?? pasteError ?? sanitizationError ?? formatError
  const hint = t('forms.address.hint')
  // Visual + FormField success only when format is valid and no external/sanitization error.
  const successMessage = !error && showSuccess ? t('forms.address.valid') : undefined
  const isDisabledField = disabled || isLoading

  const activeOptionId =
    pickerOpen && filteredEntries[activeIndex]
      ? `${id}-address-book-option-${filteredEntries[activeIndex].id}`
      : undefined

  return (
    <div ref={wrapperRef} className={`address-input-wrapper ${className}`}>
      <FormField
        id={id}
        label={label ?? t('forms.address.label')}
        hint={hint}
        error={error}
        success={successMessage}
      >
        <AddressInputInner
          inputRef={inputRef}
          value={value}
          onChange={handleChange}
          onPaste={handleNativePaste}
          onBlur={handleBlur}
          onFocus={handleFocus}
          disabled={isDisabledField}
          handlePaste={handlePaste}
          focused={focused}
          showError={Boolean(error)}
          showSuccess={Boolean(successMessage)}
          hasAddressBook={hasAddressBook}
          pickerOpen={pickerOpen}
          listboxId={listboxId}
          toggleButtonRef={toggleButtonRef}
          onTogglePicker={handleTogglePicker}
          onOpenScanner={handleOpenScanner}
        />
      </FormField>

      <QRScannerDialog
        open={scannerOpen}
        onScan={handleScan}
        onClose={handleCloseScanner}
        returnFocusRef={inputRef}
      />

      {hasAddressBook && pickerOpen && (
        <div className="address-input-book-popover">
          <input
            ref={comboboxInputRef}
            type="text"
            role="combobox"
            aria-label={t('forms.address.filterAddressBook')}
            aria-expanded="true"
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={activeOptionId}
            value={filterQuery}
            onChange={(e) => {
              setFilterQuery(e.target.value)
              setActiveIndex(0)
            }}
            onKeyDown={handleComboboxKeyDown}
            placeholder={t('forms.address.filterPlaceholder')}
            className="address-input-book-filter"
          />
          <ul
            id={listboxId}
            role="listbox"
            aria-label={t('forms.address.entries')}
            className="address-input-book-list"
          >
            {filteredEntries.length === 0 ? (
              <li className="address-input-book-empty" role="presentation">
                {t('forms.address.noMatches')}
              </li>
            ) : (
              filteredEntries.map((entry, idx) => {
                const isActive = idx === activeIndex
                return (
                  <li
                    key={entry.id}
                    id={`${id}-address-book-option-${entry.id}`}
                    role="option"
                    aria-selected={isActive}
                    className={`address-input-book-option ${isActive ? 'address-input-book-option--active' : ''}`}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSelectEntry(entry.address)
                    }}
                    onClick={() => handleSelectEntry(entry.address)}
                  >
                    <span className="address-input-book-option-label">{entry.label}</span>
                    <code className="address-input-book-option-address">
                      {formatAddressForDisplay(entry.address, addressDisplay as AddressDisplayMode)}
                    </code>
                  </li>
                )
              })
            )}
          </ul>
        </div>
      )}

      {/* Address echo display when valid or save affordance */}
      {showSuccess && value && (
        <div className="address-input-echo">
          {!saveMode ? (
            <>
              <div className="address-input-echo-content">
                <span className="address-input-echo-label">{t('forms.address.recognized')}</span>
                <code className="address-input-echo-value">
                  {formatAddressForDisplay(value, addressDisplay as AddressDisplayMode)}
                </code>
              </div>
              {canSave && (
                <button
                  type="button"
                  onClick={() => setSaveMode(true)}
                  className="address-input-save-button"
                  disabled={isSaving}
                  aria-label={t('forms.address.saveLabel')}
                >
                  {t('forms.address.save')}
                </button>
              )}
            </>
          ) : (
            <div className="address-input-save-form">
              <input
                ref={labelInputRef}
                type="text"
                value={saveLabel}
                onChange={(e) => {
                  setSaveLabel(e.target.value)
                  if (saveError) setSaveError(undefined)
                }}
                onKeyDown={handleSaveLabelKeyDown}
                placeholder={t('forms.address.labelPlaceholder')}
                className="address-input-label-input"
                disabled={isSaving}
                maxLength={64}
              />
              <button
                type="button"
                onClick={handleCancelSave}
                className="address-input-save-cancel"
                disabled={isSaving}
                aria-label={t('forms.address.cancel')}
              >
                {t('forms.address.cancel')}
              </button>
              <button
                type="button"
                onClick={() => void handleSaveLabel()}
                className="address-input-save-submit"
                disabled={isSaving || !saveLabel.trim()}
                aria-label={t('forms.address.save')}
              >
                {isSaving ? t('forms.address.saving') : t('forms.address.save')}
              </button>
              {saveError && (
                <span className="address-input-save-error" role="alert">
                  {saveError}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Character count hint */}
      {value && (
        <div className="address-input-count">
          {t('forms.address.count', { count: value.length, max: 56 })}
        </div>
      )}
    </div>
  )
}
