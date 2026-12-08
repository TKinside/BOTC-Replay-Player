import { useEffect, useId, useMemo, useState } from 'react'
import type {
  EventImageAttachment,
  GameEvent,
  Match,
  UpdateEventPatch,
} from '@/domain'
import { formatPhaseLabel } from '@/domain'
import {
  compressImageFileToAttachment,
  MAX_EVENT_IMAGES,
  readEventImages,
} from '@/lib/imageAttachments'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import { stripTextColorMarkup } from '@/lib/customTextCompose'
import { stripComposerSnapshotFromPayload } from '../lib/eventComposerSnapshot'
import { formatRecordFinalText } from '../lib/playerRecordActions'
import { EventLogText } from './EventLogText'
import { ImageAttachmentPicker } from './ImageAttachmentPicker'
import { RoleMentionInput } from './RoleMentionInput'

interface EditEventModalProps {
  match: Match
  event: GameEvent
  playersBeforeEvent: readonly EffectivePlayer[]
  canSwitchToWizard?: boolean
  onSwitchToWizard?: () => void
  onReRecordWithWizard?: () => void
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
  onClose,
  onSave,
}: EditEventModalProps) {
  const titleId = useId()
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
    () => formatRecordFinalText(draftText, endWithPeriod),
    [draftText, endWithPeriod],
  )

  const canSave =
    !uploadingImages && (finalPreview.length > 0 || images.length > 0)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function handleSelectImages(files: FileList | null) {
    if (!files || files.length === 0) return
    const remaining = Math.max(0, MAX_EVENT_IMAGES - images.length)
    if (remaining <= 0) {
      setImageError(`单条记录最多可附 ${MAX_EVENT_IMAGES} 张图片`)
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
        added.push(await compressImageFileToAttachment(file))
      } catch (err) {
        errors.push(err instanceof Error ? err.message : '图片读取失败')
      }
    }
    if (added.length > 0) {
      setImages((prev) => [...prev, ...added].slice(0, MAX_EVENT_IMAGES))
    }
    if (errors.length > 0) {
      setImageError(errors[0])
    } else if (truncated) {
      setImageError(`超出上限，已保留前 ${MAX_EVENT_IMAGES} 张图片`)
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
    <div
      className="fixed inset-0 z-50 flex items-end justify-center p-3 sm:items-center"
      style={{ background: 'var(--overlay)' }}
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] p-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between gap-2 border-b border-[var(--line)] pb-2">
          <h3 id={titleId} className="heading-card">
            编辑记录
          </h3>
          <div className="flex shrink-0 items-center gap-1">
            {canSwitchToWizard && onSwitchToWizard ? (
              <button
                type="button"
                data-testid="edit-modal-switch-to-wizard"
                onClick={onSwitchToWizard}
                className="btn-ghost min-h-9 px-2 text-xs text-[var(--ink-muted)]"
              >
                切回向导
              </button>
            ) : (
              onReRecordWithWizard && (
                <button
                  type="button"
                  data-testid="edit-modal-rerecord-wizard"
                  onClick={onReRecordWithWizard}
                  className="btn-ghost min-h-9 px-2 text-xs text-[var(--ink-muted)]"
                >
                  改用向导重录
                </button>
              )
            )}
            <button
              type="button"
              onClick={onClose}
              className="btn-ghost min-h-9 px-2.5 text-sm"
            >
              关闭
            </button>
          </div>
        </div>

        <label className="block text-xs text-[var(--ink-muted)]">
          所属阶段
          <select
            value={phaseId}
            onChange={(e) => setPhaseId(e.target.value)}
            className="mt-1 min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-2.5 py-1.5 text-sm text-[var(--ink)]"
          >
            {match.phases.map((p) => (
              <option key={p.id} value={p.id}>
                {formatPhaseLabel(p.kind, p.index)}
              </option>
            ))}
          </select>
        </label>

        <label className="mt-3 block text-xs text-[var(--ink-muted)]">
          记录内容
          <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
            （输入 @ 引用角色，&amp; 引用玩家，划选文字可上色）
          </span>
          <RoleMentionInput
            autoFocus
            className="mt-1 w-full rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm"
            rows={4}
            value={draftText}
            onChange={setDraftText}
            roles={match.script.roles}
            players={playersBeforeEvent}
            placeholder="编辑记录文本… 可用 @角色、&玩家"
            aria-label="编辑记录内容"
          />
        </label>

        <label className="mt-2 flex items-center gap-2 text-xs text-[var(--ink-muted)]">
          <input
            type="checkbox"
            checked={endWithPeriod}
            onChange={(e) => setEndWithPeriod(e.target.checked)}
            className="size-4 accent-[var(--accent)]"
          />
          句号结尾
        </label>

        {finalPreview ? (
          <div className="mt-2.5 rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/60 px-2.5 py-2 text-sm leading-snug text-[var(--ink)]">
            <span className="mr-2 text-xs text-[var(--ink-muted)]">预览</span>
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
          保存后，相关玩家的角色与阵营状态会自动按最新记录重新计算。
        </p>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary min-h-10 px-3 py-2 text-sm"
          >
            取消
          </button>
          <button
            type="button"
            disabled={!canSave}
            onClick={handleSave}
            className="btn-primary min-h-10 px-3 py-2 text-sm"
          >
            保存修改
          </button>
        </div>
      </div>
    </div>
  )
}
