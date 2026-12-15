import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { AnimatePresence, useIsPresent } from 'motion/react'
import type { SavedCustomScript, ScriptSnapshot } from '@/domain'
import {
  parseGrimoireStateJsonText,
  type GrimoireStateParseOutcome,
} from '@/adapters/script'
import { localizeRoleName } from '@/lib/roleLocalization'
import { useLocale } from '../hooks/useLocale'
import { GrimoireDialogSurface } from './motion/GrimoireDialog'

interface GrimoireImportModalProps {
  open: boolean
  currentScript: ScriptSnapshot
  savedScripts: readonly SavedCustomScript[]
  hasExistingPlayersOrEvents: boolean
  busy?: boolean
  onConfirm: (parsed: Extract<GrimoireStateParseOutcome, { ok: true }>) => Promise<void>
  onClose: () => void
}

/** Modal for importing opening seats, assignments, cognitive overrides, and demon bluffs from Grimoire JSON. */
export function GrimoireImportModal(props: GrimoireImportModalProps) {
  return (
    <AnimatePresence>
      {props.open ? (
        <GrimoireImportModalContent
          currentScript={props.currentScript}
          savedScripts={props.savedScripts}
          hasExistingPlayersOrEvents={props.hasExistingPlayersOrEvents}
          busy={props.busy}
          onConfirm={props.onConfirm}
          onClose={props.onClose}
        />
      ) : null}
    </AnimatePresence>
  )
}

function GrimoireImportModalContent({
  currentScript,
  savedScripts,
  hasExistingPlayersOrEvents,
  busy = false,
  onConfirm,
  onClose,
}: Omit<GrimoireImportModalProps, 'open'>) {
  const { locale, t } = useLocale()
  const titleId = useId()
  const isPresent = useIsPresent()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [rawText, setRawText] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!isPresent) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || submitting) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKey)
    }
  }, [isPresent, submitting, onClose])

  const parsed = useMemo(() => {
    if (!rawText.trim()) return null
    return parseGrimoireStateJsonText(rawText, {
      currentScript,
      savedScripts,
      locale,
    })
  }, [rawText, currentScript, savedScripts, locale])

  const bluffLabels = useMemo(() => {
    if (!parsed?.ok) return []
    const roleMap = new Map(parsed.scriptSnapshot.roles.map((r) => [r.id, r]))
    return parsed.demonBluffRoleIds.map((id) => {
      const r = roleMap.get(id)
      return r ? localizeRoleName(r, locale) : id
    })
  }, [parsed, locale])

  async function handleConfirm() {
    if (!parsed || !parsed.ok || submitting) return
    setSubmitting(true)
    try {
      await onConfirm(parsed)
      setRawText('')
      onClose()
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <GrimoireDialogSurface
      variant="center"
      zIndexClass="z-50"
      ariaLabelledBy={titleId}
      onBackdropClick={() => {
        if (isPresent && !submitting) onClose()
      }}
      panelClassName="grimoire-card flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden p-4 sm:p-5 shadow-xl"
    >
      <div className="flex items-start justify-between gap-2 border-b border-[var(--line)] pb-3">
        <div>
          <h3 id={titleId} className="heading-section">
            {t('editor:grimoireImport.title')}
          </h3>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            {t('editor:grimoireImport.subtitle')}
          </p>
        </div>
        <button
          type="button"
          disabled={submitting}
          onClick={onClose}
          className="btn-ghost min-h-8 px-2.5 text-xs"
        >
          {t('common:actions.close')}
        </button>
      </div>

      <div className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto pr-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            aria-label={t('editor:grimoireImport.uploadBtn')}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (!file) return
              void file.text().then((txt) => setRawText(txt))
            }}
            className="hidden"
          />
          <button
            type="button"
            disabled={busy || submitting}
            onClick={() => fileInputRef.current?.click()}
            className="btn-secondary min-h-8 px-2.5 text-xs"
          >
            {t('editor:grimoireImport.uploadBtn')}
          </button>
          {rawText ? (
            <button
              type="button"
              disabled={submitting}
              onClick={() => setRawText('')}
              className="btn-ghost min-h-8 px-2 text-xs"
            >
              {t('editor:grimoireImport.clearBtn')}
            </button>
          ) : null}
        </div>

        <textarea
          rows={6}
          data-testid="grimoire-import-textarea"
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder={t('editor:grimoireImport.textareaPlaceholder')}
          className="w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--ink)] outline-none focus:border-[var(--brass)]"
        />

        {parsed && !parsed.ok ? (
          <div
            data-testid="grimoire-import-error"
            className="rounded-[2px] border border-[var(--danger)]/45 bg-[#FDF1EF] px-3 py-2 text-xs text-[var(--danger)]"
          >
            {parsed.message}
          </div>
        ) : null}

        {parsed?.ok ? (
          <div
            data-testid="grimoire-import-preview"
            className="space-y-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/85 p-3 text-xs"
          >
            <div className="grid grid-cols-2 gap-x-3 gap-y-1">
              <span className="text-[var(--ink-muted)]">
                {t('editor:grimoireImport.previewScript')}
              </span>
              <span className="font-medium text-[var(--ink)]">
                {parsed.scriptSourceLabel}
              </span>
              <span className="text-[var(--ink-muted)]">
                {t('editor:grimoireImport.previewSeats')}
              </span>
              <span className="font-medium text-[var(--ink)] tabular-nums">
                {t('editor:grimoireImport.previewSeatsValue', {
                  count: parsed.seats.length,
                })}
              </span>
              <span className="text-[var(--ink-muted)]">
                {t('editor:grimoireImport.previewOverrides')}
              </span>
              <span className="font-medium text-[var(--ink)] tabular-nums">
                {parsed.cognitiveOverrideCount}
              </span>
              <span className="text-[var(--ink-muted)]">
                {t('editor:grimoireImport.previewBluffs')}
              </span>
              <span className="font-medium text-[var(--ink)]">
                {bluffLabels.length > 0
                  ? bluffLabels.join(locale === 'en' ? ', ' : '、')
                  : t('editor:grimoireImport.previewBluffsEmpty')}
              </span>
            </div>

            {parsed.ignoredMidGameFlagsCount > 0 ? (
              <p className="text-[11px] text-[var(--ink-muted)]">
                {t('editor:grimoireImport.ignoredFlagsNote', {
                  count: parsed.ignoredMidGameFlagsCount,
                })}
              </p>
            ) : null}

            {parsed.warnings.length > 0 ? (
              <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-[#8B5E1A]">
                {parsed.warnings.slice(0, 6).map((w, idx) => (
                  <li key={`${idx}-${w}`}>{w}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        {hasExistingPlayersOrEvents && parsed?.ok ? (
          <p className="rounded-[2px] border border-[var(--brass)]/55 bg-[#FBF4E4] px-3 py-2 text-[11px] leading-relaxed text-[#7A5B22]">
            {t('editor:grimoireImport.replaceWarning')}
          </p>
        ) : null}
      </div>

      <div className="mt-4 flex items-center justify-end gap-2 border-t border-[var(--line)] pt-3">
        <button
          type="button"
          disabled={submitting}
          onClick={onClose}
          className="btn-ghost min-h-8 px-3 text-xs"
        >
          {t('common:actions.cancel')}
        </button>
        <button
          type="button"
          disabled={busy || submitting || !parsed?.ok}
          data-testid="grimoire-import-confirm-btn"
          onClick={() => void handleConfirm()}
          className="btn-primary min-h-8 px-3.5 text-xs"
        >
          {submitting
            ? t('editor:grimoireImport.importing')
            : t('editor:grimoireImport.confirmBtn')}
        </button>
      </div>
    </GrimoireDialogSurface>
  )
}
