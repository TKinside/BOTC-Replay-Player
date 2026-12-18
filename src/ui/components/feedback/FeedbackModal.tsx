import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
} from 'react'
import { useLocation } from 'react-router-dom'
import { AnimatePresence, useIsPresent } from 'motion/react'
import {
  FEEDBACK_CATEGORIES,
  formatFeedbackContextSummary,
  getFeedbackCategoryLabel,
  MAX_FEEDBACK_CONTACT_LENGTH,
  MAX_FEEDBACK_CONTENT_LENGTH,
  MAX_FEEDBACK_IMAGES,
  validateFeedbackDraft,
  type FeedbackCategory,
} from '@/lib/feedbackContent'
import { useLocale } from '../../hooks/useLocale'
import {
  collectFeedbackContext,
  compressFeedbackImageFile,
  submitFeedback,
  type CompressedFeedbackImage,
} from '../../lib/feedbackApi'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { GrimoireDialogSurface } from '../motion/GrimoireDialog'

/** Header action button for opening the feedback modal when backend feedback is available. */
export function FeedbackHeaderButton({
  onClick,
  testId = 'header-feedback-btn',
}: {
  onClick: () => void
  testId?: string
}) {
  const { t } = useLocale()
  const label = t('common:feedback.buttonAria')
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      aria-label={label}
      title={label}
      className="btn-secondary min-h-9 px-2.5 py-1.5 text-xs"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="size-4 text-[var(--ink)]"
        aria-hidden="true"
      >
        <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z" />
      </svg>
      <span className="hidden sm:inline">{t('common:feedback.button')}</span>
    </button>
  )
}

function FeedbackCategorySelector({
  value,
  disabled,
  onChange,
}: {
  value: FeedbackCategory
  disabled: boolean
  onChange: (next: FeedbackCategory) => void
}) {
  const { locale, t } = useLocale()
  return (
    <div
      className="flex flex-wrap gap-1.5"
      role="radiogroup"
      aria-label={t('common:feedback.categoryLabel')}
    >
      {FEEDBACK_CATEGORIES.map((cat) => {
        const active = value === cat
        return (
          <button
            key={cat}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            data-testid={`feedback-category-${cat}`}
            onClick={() => onChange(cat)}
            className={`min-h-8 rounded-[2px] border px-2.5 py-1 text-xs transition-colors touch-manipulation ${
              active
                ? 'border-[var(--accent)] bg-[var(--accent)]/10 font-semibold text-[var(--accent)]'
                : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:border-[var(--brass)]/60 hover:text-[var(--ink)]'
            }`}
          >
            {getFeedbackCategoryLabel(cat, locale)}
          </button>
        )
      })}
    </div>
  )
}

function FeedbackImageStrip({
  images,
  disabled,
  compressing,
  onPickFiles,
  onRemove,
}: {
  images: readonly CompressedFeedbackImage[]
  disabled: boolean
  compressing: boolean
  onPickFiles: (files: FileList | null) => void
  onRemove: (id: string) => void
}) {
  const { t } = useLocale()
  const inputId = useId()

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-[var(--ink-muted)]">
          {t('common:feedback.screenshotsLabel', {
            count: images.length,
            max: MAX_FEEDBACK_IMAGES,
          })}
        </span>
        {images.length < MAX_FEEDBACK_IMAGES ? (
          <label
            htmlFor={inputId}
            className={`btn-secondary min-h-7 cursor-pointer px-2.5 text-[11px] ${
              disabled || compressing ? 'pointer-events-none opacity-50' : ''
            }`}
          >
            {compressing
              ? t('common:feedback.compressingImage')
              : t('common:feedback.addScreenshotBtn')}
            <input
              id={inputId}
              data-testid="feedback-file-input"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              multiple
              disabled={disabled || compressing}
              onChange={(e) => {
                onPickFiles(e.target.files)
                e.currentTarget.value = ''
              }}
              className="sr-only"
            />
          </label>
        ) : null}
      </div>

      {images.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {images.map((img) => (
            <div
              key={img.id}
              data-testid="feedback-image-preview"
              className="relative size-16 overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]"
            >
              <img src={img.dataUrl} alt={img.name} className="size-full object-cover" />
              <button
                type="button"
                disabled={disabled}
                onClick={() => onRemove(img.id)}
                aria-label={t('common:feedback.removeScreenshotAria', { name: img.name })}
                className="absolute top-0.5 right-0.5 flex size-5 items-center justify-center rounded-[2px] bg-[#211913]/80 text-[11px] leading-none text-[#FBF8F0] hover:bg-[var(--accent)]"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function FeedbackSuccessView({
  submittedId,
  onClose,
}: {
  submittedId: string
  onClose: () => void
}) {
  const { t } = useLocale()
  return (
    <div
      data-testid="feedback-success-view"
      className="flex flex-col items-center gap-3 py-4 text-center"
    >
      <span
        aria-hidden="true"
        className="inline-flex size-10 items-center justify-center rounded-[2px] border border-[var(--crystal)]/50 bg-[var(--crystal)]/10 text-base font-semibold text-[var(--crystal)]"
      >
        ✓
      </span>
      <h3 className="heading-card">{t('common:feedback.successTitle')}</h3>
      <p className="max-w-sm text-xs leading-relaxed text-[var(--ink-muted)]">
        {t('common:feedback.successDesc')}
      </p>
      <p className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1 text-[11px] text-[var(--ink-muted)] tabular-nums">
        {t('common:feedback.receiptId', { id: submittedId.slice(0, 8) })}
      </p>
      <button
        type="button"
        data-testid="feedback-done-btn"
        onClick={onClose}
        className="btn-primary mt-1 min-h-9 px-5 text-xs"
      >
        {t('common:actions.close')}
      </button>
    </div>
  )
}

function useFeedbackDialogState(onClose: () => void) {
  const { locale, t } = useLocale()
  const location = useLocation()
  const isPresent = useIsPresent()
  const [category, setCategory] = useState<FeedbackCategory>('bug')
  const [content, setContent] = useState('')
  const [contact, setContact] = useState('')
  const [website, setWebsite] = useState('')
  const [includeContext, setIncludeContext] = useState(true)
  const [images, setImages] = useState<CompressedFeedbackImage[]>([])
  const [compressing, setCompressing] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [submittedId, setSubmittedId] = useState<string | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    if (!isPresent) return
    const timer = window.setTimeout(() => textareaRef.current?.focus(), 60)
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [isPresent, onClose, submitting])

  const appendImageFiles = useCallback(
    async (files: FileList | File[] | null) => {
      if (!files || files.length === 0) return
      const remaining = MAX_FEEDBACK_IMAGES - images.length
      if (remaining <= 0) {
        setErrorMsg(t('common:feedback.errTooManyImages', { max: MAX_FEEDBACK_IMAGES }))
        return
      }
      setErrorMsg(null)
      setCompressing(true)
      try {
        const next: CompressedFeedbackImage[] = []
        for (const f of Array.from(files).slice(0, remaining)) {
          next.push(await compressFeedbackImageFile(f))
        }
        setImages((prev) => [...prev, ...next].slice(0, MAX_FEEDBACK_IMAGES))
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : t('common:feedback.errImageFailed'))
      } finally {
        setCompressing(false)
      }
    },
    [images.length, t],
  )

  const submitForm = async (e: FormEvent) => {
    e.preventDefault()
    if (submitting || compressing) return
    const check = validateFeedbackDraft({ content, contact, imageCount: images.length })
    if (!check.ok) {
      const keys = {
        contentTooShort: 'common:feedback.errContentTooShort',
        contentTooLong: 'common:feedback.errContentTooLong',
        contactTooLong: 'common:feedback.errContactTooLong',
        tooManyImages: 'common:feedback.errTooManyImages',
      } as const
      setErrorMsg(t(keys[check.code], { max: MAX_FEEDBACK_IMAGES }))
      return
    }
    setErrorMsg(null)
    setSubmitting(true)
    try {
      const res = await submitFeedback({
        category,
        content: check.content,
        contact: check.contact || undefined,
        images: images.map((img) => img.dataUrl),
        context: includeContext ? collectFeedbackContext(location.pathname, locale) : undefined,
        website: website || undefined,
      })
      setSubmittedId(res.id)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('common:feedback.errSubmitFailed'))
    } finally {
      setSubmitting(false)
    }
  }

  return {
    category, setCategory, content, setContent, contact, setContact,
    website, setWebsite, includeContext, setIncludeContext, images, setImages,
    compressing, submitting, errorMsg, submittedId, textareaRef,
    contextPreview: formatFeedbackContextSummary(collectFeedbackContext(location.pathname, locale)),
    appendImageFiles, submitForm,
  }
}

function FeedbackContextOption({
  checked,
  disabled,
  preview,
  onChange,
}: {
  checked: boolean
  disabled: boolean
  preview: string
  onChange: (next: boolean) => void
}) {
  const { t } = useLocale()
  return (
    <label className="flex cursor-pointer items-start gap-2 rounded-[2px] border border-[var(--line)]/80 bg-[var(--bg-panel)]/70 px-2.5 py-2 text-[11px] text-[var(--ink-muted)]">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-3.5 accent-[var(--accent)]"
      />
      <span className="min-w-0 leading-relaxed">
        <span className="block font-medium text-[var(--ink)]">
          {t('common:feedback.includeContextLabel')}
        </span>
        <span className="block truncate opacity-85">
          {preview || t('common:feedback.includeContextPrivacy')}
        </span>
      </span>
    </label>
  )
}

function FeedbackFormBody({
  state,
  onClose,
}: {
  state: ReturnType<typeof useFeedbackDialogState>
  onClose: () => void
}) {
  const { t } = useLocale()
  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = Array.from(e.clipboardData?.items ?? [])
      .filter((item) => item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter((f): f is File => Boolean(f))
    if (pasted.length > 0) {
      e.preventDefault()
      void state.appendImageFiles(pasted)
    }
  }

  return (
    <form onSubmit={(e) => void state.submitForm(e)} className="flex flex-col gap-3.5">
      <div>
        <p className="mb-1.5 text-xs font-medium text-[var(--ink)]">{t('common:feedback.categoryLabel')}</p>
        <FeedbackCategorySelector value={state.category} disabled={state.submitting} onChange={state.setCategory} />
      </div>
      <div>
        <div className="mb-1 flex items-center justify-between gap-2">
          <label htmlFor="feedback-content" className="text-xs font-medium text-[var(--ink)]">{t('common:feedback.contentLabel')}</label>
          <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
            {state.content.trim().length} / {MAX_FEEDBACK_CONTENT_LENGTH}
          </span>
        </div>
        <textarea
          id="feedback-content"
          ref={state.textareaRef}
          data-testid="feedback-content-input"
          rows={4}
          maxLength={MAX_FEEDBACK_CONTENT_LENGTH}
          disabled={state.submitting}
          value={state.content}
          onChange={(e) => state.setContent(e.target.value)}
          onPaste={handlePaste}
          placeholder={t('common:feedback.contentPlaceholder')}
          className="w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-2 text-xs leading-relaxed text-[var(--ink)] outline-none focus:border-[var(--brass)]"
        />
      </div>
      <FeedbackImageStrip
        images={state.images}
        disabled={state.submitting}
        compressing={state.compressing}
        onPickFiles={(list) => void state.appendImageFiles(list)}
        onRemove={(id) => state.setImages((prev) => prev.filter((item) => item.id !== id))}
      />
      <div>
        <label htmlFor="feedback-contact" className="mb-1 block text-xs font-medium text-[var(--ink)]">{t('common:feedback.contactLabel')}</label>
        <input
          id="feedback-contact"
          data-testid="feedback-contact-input"
          type="text"
          maxLength={MAX_FEEDBACK_CONTACT_LENGTH}
          disabled={state.submitting}
          value={state.contact}
          onChange={(e) => state.setContact(e.target.value)}
          placeholder={t('common:feedback.contactPlaceholder')}
          className="min-h-9 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
        />
      </div>
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={state.website} onChange={(e) => state.setWebsite(e.target.value)} className="hidden" />
      <FeedbackContextOption checked={state.includeContext} disabled={state.submitting} preview={state.contextPreview} onChange={state.setIncludeContext} />
      {state.errorMsg ? (
        <p data-testid="feedback-error-msg" className="rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]">
          {state.errorMsg}
        </p>
      ) : null}
      <div className="flex items-center justify-end gap-2 border-t border-[var(--line)] pt-3">
        <button type="button" disabled={state.submitting} onClick={onClose} className="btn-secondary min-h-9 px-3.5 text-xs">{t('common:actions.cancel')}</button>
        <button type="submit" disabled={state.submitting || state.compressing} data-testid="feedback-submit-btn" className="btn-primary min-h-9 px-4 text-xs">
          {state.submitting ? t('common:feedback.submitting') : t('common:feedback.submit')}
        </button>
      </div>
    </form>
  )
}

function FeedbackModalSurface({ onClose }: { onClose: () => void }) {
  const { t } = useLocale()
  const state = useFeedbackDialogState(onClose)
  return (
    <GrimoireDialogSurface
      variant="center"
      zIndexClass="z-50"
      testId="feedback-modal"
      ariaLabel={t('common:feedback.modalTitle')}
      onBackdropClick={() => !state.submitting && onClose()}
      panelClassName="relative w-full max-w-lg max-h-[90dvh] overflow-y-auto p-5"
    >
      <TarotCornerBrackets ornate className="z-0" />
      <div className="relative z-10 flex flex-col gap-3.5">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--line)] pb-3">
          <div>
            <p className="font-manuscript text-[11px] tracking-[0.08em] text-[var(--brass)]">
              {t('common:feedback.modalEyebrow')}
            </p>
            <h2 className="heading-section mt-0.5">{t('common:feedback.modalTitle')}</h2>
          </div>
          <button
            type="button"
            disabled={state.submitting}
            data-testid="feedback-close-btn"
            aria-label={t('common:actions.close')}
            onClick={onClose}
            className="btn-ghost min-h-8 px-2.5 text-xs"
          >
            {t('common:actions.close')}
          </button>
        </div>
        {state.submittedId ? (
          <FeedbackSuccessView submittedId={state.submittedId} onClose={onClose} />
        ) : (
          <FeedbackFormBody state={state} onClose={onClose} />
        )}
      </div>
    </GrimoireDialogSurface>
  )
}

/** Global feedback modal controlled by AppShell and accessible from any route. */
export function FeedbackModal({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  return (
    <AnimatePresence>
      {open ? <FeedbackModalSurface key="feedback-modal-surface" onClose={onClose} /> : null}
    </AnimatePresence>
  )
}
