import { useEffect, useId, useMemo, useState } from 'react'
import { useIsPresent } from 'motion/react'
import type {
  EventImageAttachment,
  GameEvent,
  Match,
  UpdateEventPatch,
} from '@/domain'
import { formatPhaseLabel } from '@/domain'
import {
  MAX_EVENT_IMAGES,
  readEventImages,
} from '@/lib/imageAttachments'
import { uploadEventImageWithFallback } from '../lib/mediaApi'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import { stripTextColorMarkup } from '@/lib/customTextCompose'
import { stripComposerSnapshotFromPayload } from '../lib/eventComposerSnapshot'
import { formatRecordFinalText } from '../lib/playerRecordActions'
import { useAuth } from '../hooks/useAuth'
import { useLocale } from '../hooks/useLocale'
import { EventLogText } from './EventLogText'
import { ImageAttachmentPicker } from './ImageAttachmentPicker'
import { GrimoireDialogSurface } from './motion/GrimoireDialog'
import { RoleMentionInput } from './RoleMentionInput'

interface EditEventModalProps {
  match: Match
  event: GameEvent
  playersBeforeEvent: readonly EffectivePlayer[]
  canSwitchToWizard?: boolean
  onSwitchToWizard?: () => void
  onReRecordWithWizard?: () => void
  onSaveAsQuickAction?: (draft: {
    text: string
    actorPlayerIds?: string[]
    targetPlayerIds?: string[]
  }) => void
  onClose: () => void
  onSave: (eventId: string, patch: UpdateEventPatch) => void
}

/** Modal dialog for editing an existing log event's text, phase, and image attachments. */
export function EditEventModal({
  match,
  event,
  playersBeforeEvent,
  canSwitchToWizard = false,
  onSwitchToWizard,
  onReRecordWithWizard,
  onSaveAsQuickAction,
  onClose,
  onSave,
}: EditEventModalProps) {
  const { locale, t } = useLocale()
  const { user, capabilities } = useAuth()
  const cosMediaEnabled =
    Boolean(user) && capabilities.cosMediaConfigured && (user?.quotaMediaBytes ?? 0) > 0
  const titleId = useId()
  const isPresent = useIsPresent()
  const initialText = event.text ?? ''
  const [draftText, setDraftText] = useState(initialText)
  const [phaseId, setPhaseId] = useState(event.phaseId)
  const [endWithPeriod, setEndWithPeriod] = useState(
    !initialText || /[。.!！？?]$/.test(stripTextColorMarkup(initialText).trim()),
  )
  const [images, setImages] = useState<EventImageAttachment[]>(() =>
    readEventImages(event),
  )
  const [uploadingImages, setUploadingImages] = useState(false)
  const [imageError, setImageError] = useState<string | null>(null)

  const finalPreview = useMemo(
    () => formatRecordFinalText(draftText, endWithPeriod, locale),
    [draftText, endWithPeriod, locale],
  )

  const canSave =
    !uploadingImages && (finalPreview.length > 0 || images.length > 0)

  useEffect(() => {
    if (!isPresent) return
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, isPresent])

  async function handleSelectImages(files: FileList | null) {
    if (!files || files.length === 0) return
    const remaining = Math.max(0, MAX_EVENT_IMAGES - images.length)
    if (remaining <= 0) {
      setImageError(
        t('composer:editEvent.maxImagesError', { max: MAX_EVENT_IMAGES }),
      )
      return
    }
    const picked = Array.from(files).slice(0, remaining)
    const truncated = files.length > remaining
    setUploadingImages(true)
    setImageError(null)
    const added: EventImageAttachment[] = []
    const errors: string[] = []
    for (const file of picked) {
      try {
        added.push(
          await uploadEventImageWithFallback(file, {
            cosEnabled: cosMediaEnabled,
          }),
        )
      } catch (err) {
        errors.push(
          err instanceof Error
            ? err.message
            : t('composer:editEvent.imageReadFailed'),
        )
      }
    }
    if (added.length > 0) {
      setImages((prev) => [...prev, ...added].slice(0, MAX_EVENT_IMAGES))
    }
    if (errors.length > 0) {
      setImageError(errors[0])
    } else if (truncated) {
      setImageError(
        t('composer:editEvent.truncatedImagesError', { max: MAX_EVENT_IMAGES }),
      )
    }
    setUploadingImages(false)
  }

  function handleSave() {
    if (!canSave) return
    const textChanged = finalPreview !== (event.text ?? '').trim()
    onSave(event.id, {
      text: finalPreview,
      phaseId,
      images,
      ...(textChanged
        ? { payload: stripComposerSnapshotFromPayload(event.payload) }
        : {}),
    })
    onClose()
  }

  return (
    <GrimoireDialogSurface
      variant="sheet"
      zIndexClass="z-50"
      backdropClassName="p-3"
      ariaLabelledBy={titleId}
      onBackdropClick={onClose}
      panelClassName="max-h-[90dvh] w-full max-w-md overflow-y-auto bg-[var(--bg-elevated)] p-4"
    >
        <div className="mb-3 flex items-center justify-between gap-2 border-b border-[var(--line)] pb-2">
          <h3 id={titleId} className="heading-card">
            {t('composer:editEvent.title')}
          </h3>
          <div className="flex shrink-0 items-center gap-1">
            {canSwitchToWizard && onSwitchToWizard ? (
              <button
                type="button"
                data-testid="edit-modal-switch-to-wizard"
                onClick={onSwitchToWizard}
                className="btn-ghost min-h-9 px-2 text-xs text-[var(--ink-muted)]"
              >
                {t('composer:editEvent.backToWizard')}
              </button>
            ) : (
              onReRecordWithWizard && (
                <button
                  type="button"
                  data-testid="edit-modal-rerecord-wizard"
                  onClick={onReRecordWithWizard}
                  className="btn-ghost min-h-9 px-2 text-xs text-[var(--ink-muted)]"
                >
                  {t('composer:editEvent.rerecordWizard')}
                </button>
              )
            )}
            <button
              type="button"
              onClick={onClose}
              className="btn-ghost min-h-9 px-2.5 text-sm"
            >
              {t('composer:editEvent.close')}
            </button>
          </div>
        </div>

        <label className="block text-xs text-[var(--ink-muted)]">
          {t('composer:editEvent.phaseLabel')}
          <select
            value={phaseId}
            onChange={(e) => setPhaseId(e.target.value)}
            className="mt-1 min-h-10 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-2.5 py-1.5 text-sm text-[var(--ink)]"
          >
            {match.phases.map((p) => (
              <option key={p.id} value={p.id}>
                {formatPhaseLabel(p.kind, p.index, locale)}
              </option>
            ))}
          </select>
        </label>

        <label className="mt-3 block text-xs text-[var(--ink-muted)]">
          {t('composer:editEvent.contentLabel')}
          <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
            {t('composer:editEvent.syntaxHint')}
          </span>
          <RoleMentionInput
            autoFocus
            className="mt-1 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm"
            rows={4}
            value={draftText}
            onChange={setDraftText}
            roles={match.script.roles}
            players={playersBeforeEvent}
            placeholder={t('composer:editEvent.placeholder')}
            aria-label={t('composer:editEvent.contentAria')}
          />
        </label>

        <label className="mt-2 flex items-center gap-2 text-xs text-[var(--ink-muted)]">
          <input
            type="checkbox"
            checked={endWithPeriod}
            onChange={(e) => setEndWithPeriod(e.target.checked)}
            className="size-4 accent-[var(--accent)]"
          />
          {t('composer:editEvent.endWithPeriod')}
        </label>

        {finalPreview ? (
          <div className="mt-2.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/60 px-2.5 py-2 text-sm leading-snug text-[var(--ink)]">
            <span className="mr-2 text-xs text-[var(--ink-muted)]">
              {t('composer:editEvent.preview')}
            </span>
            <EventLogText
              text={finalPreview}
              roles={match.script.roles}
              players={playersBeforeEvent}
            />
          </div>
        ) : null}

        <div className="mt-3">
          <ImageAttachmentPicker
            compact
            images={images}
            uploading={uploadingImages}
            error={imageError}
            onSelectFiles={(files) => void handleSelectImages(files)}
            onRemove={(id) => {
              setImages((prev) => prev.filter((img) => img.id !== id))
              setImageError(null)
            }}
          />
        </div>

        <p className="mt-2.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
          {t('composer:editEvent.recomputeHint')}
        </p>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary min-h-10 px-3 py-2 text-sm"
          >
            {t('composer:editEvent.cancel')}
          </button>
          <button
            type="button"
            disabled={!canSave}
            onClick={handleSave}
            className="btn-primary min-h-10 px-3 py-2 text-sm"
          >
            {t('composer:editEvent.saveChanges')}
          </button>
        </div>
        {onSaveAsQuickAction ? (
          <button
            type="button"
            data-testid="edit-event-save-qa-btn"
            disabled={!finalPreview}
            onClick={() =>
              onSaveAsQuickAction({
                text: finalPreview || draftText,
                actorPlayerIds: event.actorPlayerIds,
                targetPlayerIds: event.targetPlayerIds,
              })
            }
            className="btn-secondary mt-2 min-h-9 w-full px-3 py-1.5 text-xs text-[var(--ink-muted)] disabled:opacity-45"
          >
            {t('composer:editEvent.saveAsQuickAction')}
          </button>
        ) : null}
    </GrimoireDialogSurface>
  )
}
