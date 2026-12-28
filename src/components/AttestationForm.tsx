import React, { useEffect, useState, useRef } from 'react'
import { useTranslation, Trans } from 'react-i18next'
import AddressInput from './AddressInput'
import Select from './controls/Select'
import { FormField, Textarea } from './forms'
import Button from './Button'
import ConfirmDialog from './ConfirmDialog'
import useCopyToClipboard from '../hooks/useCopyToClipboard'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { useToast } from './ToastProvider'
import { ATTESTATION_EVENTS, type AttestationPayload } from '../events'
import FilePicker from './FilePicker'
import { EVIDENCE_FILE_ACCEPT, hashFile, MAX_EVIDENCE_FILE_SIZE_BYTES } from '../lib/fileHash'
import './AttestationForm.css'

/**
 * Props for the AttestationForm component.
 */
export interface AttestationFormProps {
  /**
   * Callback triggered when an attestation is successfully confirmed and submitted.
   * Receives the finalized attestation data.
   */
  onSubmitSuccess?: (payload: AttestationPayload) => void | Promise<unknown>
  /**
   * Disables form fields and the submit action during submission or external loading.
   */
  disabled?: boolean
}

/**
 * AttestationForm handles the input and validation for submitting attestations.
 * Validation Contract:
 * - A valid Stellar subject public key address is required.
 * - Evidence text or one valid evidence file is required.
 * - Evidence text cannot exceed 2,000 characters and evidence files are hashed locally.
 * - Confirms the submission using a customized ConfirmDialog.
 */
export default function AttestationForm({
  onSubmitSuccess,
  disabled = false,
}: AttestationFormProps) {
  const { t } = useTranslation()
  const { addToast } = useToast()
  const { copy, copied } = useCopyToClipboard()
  const reducedMotion = useReducedMotion()
  const [subject, setSubject] = useState('')
  const [isSubjectValid, setIsSubjectValid] = useState(false)
  const [type, setType] = useState<string>(ATTESTATION_EVENTS.TYPES.IDENTITY)
  const [evidence, setEvidence] = useState('')
  const [evidenceFiles, setEvidenceFiles] = useState<File[]>([])
  const [evidenceHash, setEvidenceHash] = useState<string>()
  const [hashProgress, setHashProgress] = useState<number | null>(null)
  const [fileError, setFileError] = useState<string>()
  const [errors, setErrors] = useState<{ subject?: string; evidence?: string }>({})
  const [confirmOpen, setConfirmOpen] = useState(false)
  const submitButtonRef = useRef<HTMLButtonElement>(null)
  const hashControllerRef = useRef<AbortController | null>(null)

  const handleSubjectChange = (val: string) => {
    setSubject(val)
    if (errors.subject) {
      setErrors((prev) => ({ ...prev, subject: undefined }))
    }
  }

  const handleEvidenceChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value
    setEvidence(val)
    if (errors.evidence) {
      setErrors((prev) => ({ ...prev, evidence: undefined }))
    }
  }

  const handleFilesChange = (files: File[]) => {
    hashControllerRef.current?.abort()
    setEvidenceFiles(files)
    setEvidenceHash(undefined)
    setHashProgress(null)
    setFileError(undefined)
    setErrors((previous) => ({ ...previous, evidence: undefined }))

    const file = files[0]
    if (!file) return

    const controller = new AbortController()
    hashControllerRef.current = controller
    setHashProgress(0)
    void hashFile(file, {
      signal: controller.signal,
      onProgress: setHashProgress,
    })
      .then((hash) => {
        setEvidenceHash(hash)
        setHashProgress(100)
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === 'AbortError') return
        setFileError(error instanceof Error ? error.message : t('attestationForm.hashingError'))
        setHashProgress(null)
      })
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()

    const newErrors: { subject?: string; evidence?: string } = {}

    if (!subject.trim()) {
      newErrors.subject = t('attestationForm.subjectRequired')
    } else if (!isSubjectValid) {
      newErrors.subject = t('attestationForm.subjectInvalid')
    }

    if (!evidence.trim() && evidenceFiles.length === 0) {
      newErrors.evidence = t('attestationForm.evidenceRequired')
    } else if (evidence.length > 2000) {
      newErrors.evidence = t('attestationForm.evidenceTooLong')
    } else if (evidenceFiles.length > 0 && !evidenceHash) {
      newErrors.evidence = t('attestationForm.evidenceHashPending')
    }

    setErrors(newErrors)

    if (Object.keys(newErrors).length > 0) {
      return
    }

    setConfirmOpen(true)
  }

  const handleConfirm = async () => {
    setConfirmOpen(false)

    const file = evidenceFiles[0]
    const payload: AttestationPayload = {
      subject,
      type,
      evidence: evidence.trim() || t('attestationForm.attachedFile', { name: file?.name ?? '' }),
      ...(file && evidenceHash
        ? {
            evidenceHash,
            evidenceFile: {
              name: file.name,
              size: file.size,
              type: file.type,
              lastModified: file.lastModified,
            },
          }
        : {}),
    }

    try {
      await onSubmitSuccess?.(payload)
      addToast('success', t('attestationForm.toastSuccess'))
      setSubject('')
      setEvidence('')
      hashControllerRef.current?.abort()
      hashControllerRef.current = null
      setEvidenceFiles([])
      setEvidenceHash(undefined)
      setHashProgress(null)
      setFileError(undefined)
      setType(ATTESTATION_EVENTS.TYPES.IDENTITY)
      setErrors({})
    } catch {
      // The caller owns error feedback. Keep the entered values so the user can retry.
    }
  }

  const handleCancel = () => {
    setConfirmOpen(false)
  }

  useEffect(() => {
    return () => hashControllerRef.current?.abort()
  }, [])

  return (
    <>
      <form
        onSubmit={handleSubmit}
        className="attestationForm"
        aria-label={t('attestationForm.formAriaLabel')}
      >
        <AddressInput
          id="subject-input"
          label={t('attestationForm.subjectLabel')}
          value={subject}
          onChange={handleSubjectChange}
          onValidationChange={setIsSubjectValid}
          disabled={disabled}
          error={errors.subject}
        />

        <FormField
          id="type-select"
          label={t('attestationForm.typeLabel')}
          hint={t('attestationForm.typeHint')}
        >
          <Select
            id="type-select"
            value={type}
            onChange={setType}
            options={[
              {
                value: ATTESTATION_EVENTS.TYPES.IDENTITY,
                label: t('attestationForm.typeIdentity'),
              },
              {
                value: ATTESTATION_EVENTS.TYPES.PEER_VOUCH,
                label: t('attestationForm.typePeerVouch'),
              },
              {
                value: ATTESTATION_EVENTS.TYPES.CREDENTIAL,
                label: t('attestationForm.typeCredential'),
              },
            ]}
          />
        </FormField>

        <div className="attestationForm__evidenceField">
          <FormField
            id="evidence-input"
            label={t('attestationForm.evidenceLabel')}
            hint={t('attestationForm.evidenceHint')}
            error={errors.evidence}
          >
            <Textarea
              value={evidence}
              onChange={handleEvidenceChange}
              disabled={disabled}
              placeholder={t('attestationForm.evidencePlaceholder')}
              rows={4}
            />
          </FormField>
          <div className="attestationForm__charCount" aria-live="polite">
            {t('attestationForm.charCount', { count: evidence.length })}
          </div>
        </div>

        <FilePicker
          id="attestation-evidence-file"
          label={t('attestationForm.fileLabel')}
          hint={t('attestationForm.fileHint')}
          files={evidenceFiles}
          onChange={handleFilesChange}
          onValidationError={setFileError}
          accept={EVIDENCE_FILE_ACCEPT}
          maxSizeBytes={MAX_EVIDENCE_FILE_SIZE_BYTES}
          disabled={disabled}
          error={fileError}
        />
        {hashProgress !== null && (
          <div>
            <p role="status" aria-live="polite">
              {hashProgress < 100
                ? t('attestationForm.hashingProgress', { progress: hashProgress })
                : t('attestationForm.hashingReady')}
            </p>
            {evidenceHash && <code aria-label="Evidence SHA-256">{evidenceHash}</code>}
          </div>
        )}

        <Button ref={submitButtonRef} type="submit" variant="primary" disabled={disabled} fullWidth>
          {t('attestationForm.submitButton')}
        </Button>
      </form>

      {confirmOpen && (
        <ConfirmDialog
          open
          title={t('attestationForm.confirmTitle')}
          subtitle={t('attestationForm.confirmSubtitle')}
          onConfirm={handleConfirm}
          onCancel={handleCancel}
          confirmLabel={t('attestationForm.confirmLabel')}
          returnFocusRef={submitButtonRef}
          variant="info"
          confirmInputLabel={<Trans i18nKey="attestationForm.confirmInputLabel" />}
          confirmInputHint={t('attestationForm.confirmInputHint')}
        >
          <div className="attestationConfirm">
            <div>
              <strong className="attestationConfirm__label">
                {t('attestationForm.confirmSubjectLabel')}
              </strong>
              <div className="attestationConfirm__subjectRow">
                <code className="attestationConfirm__subjectCode">{subject}</code>
                <button
                  type="button"
                  onClick={async () => {
                    const success = await copy(subject)
                    if (success) {
                      addToast('success', t('attestationForm.toastCopied'))
                    }
                  }}
                  aria-label={copied ? t('common.copied') : t('common.copy')}
                  className={
                    'attestationConfirm__copyButton' +
                    (reducedMotion ? ' attestationConfirm__copyButton--reducedMotion' : '')
                  }
                >
                  {copied ? (
                    <svg
                      viewBox="0 0 24 24"
                      width="16"
                      height="16"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  ) : (
                    <svg
                      viewBox="0 0 24 24"
                      width="16"
                      height="16"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                    </svg>
                  )}
                </button>
              </div>
            </div>
            <div>
              <strong className="attestationConfirm__label">
                {t('attestationForm.confirmTypeLabel')}
              </strong>
              <span className="attestationConfirm__typeValue">
                {type === ATTESTATION_EVENTS.TYPES.IDENTITY
                  ? t('attestationForm.typeIdentity')
                  : type === ATTESTATION_EVENTS.TYPES.PEER_VOUCH
                    ? t('attestationForm.typePeerVouch')
                    : t('attestationForm.typeCredential')}
              </span>
            </div>
            <div>
              <strong className="attestationConfirm__label">
                {t('attestationForm.confirmEvidenceLabel')}
              </strong>
              <p className="attestationConfirm__evidenceText">
                {evidence ||
                  (evidenceFiles[0]
                    ? t('attestationForm.attachedFile', { name: evidenceFiles[0].name })
                    : '')}
              </p>
              {evidenceFiles[0] && evidenceHash && (
                <>
                  <p>
                    {evidenceFiles[0].name} · {evidenceFiles[0].size} bytes ·{' '}
                    {evidenceFiles[0].type || 'unknown type'}
                  </p>
                  <code>{evidenceHash}</code>
                </>
              )}
            </div>
          </div>
        </ConfirmDialog>
      )}
    </>
  )
}
