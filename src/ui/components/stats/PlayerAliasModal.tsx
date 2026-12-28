import { useEffect, useMemo, useState } from 'react'
import { useIsPresent } from 'motion/react'
import type { Match } from '@/domain'
import type { BulkPlayerRenameResult } from '@/application'
import { planBulkPlayerRename } from '@/lib/playerRename'
import { useLocale } from '../../hooks/useLocale'
import {
  normalizePlayerNameKey,
  sanitizeAliasMap,
} from '../../lib/playerAliasStorage'
import { GrimoireDialogSurface } from '../motion/GrimoireDialog'

interface PlayerAliasModalProps {
  aliasMap: Readonly<Record<string, string>>
  observedNames: readonly string[]
  matches: readonly Match[]
  onSaveAliases: (next: Record<string, string>) => void
  onApplyRenameToMatches: (
    rules: Record<string, string>,
  ) => Promise<BulkPlayerRenameResult>
  onClose: () => void
}

interface PendingRenameRequest {
  rules: Record<string, string>
  label: string
  saveRuleOnApply?: boolean
}

/**
 * Player nickname alias manager for `/stats`.
 * Supports both non-destructive statistical alias rules and previewed
 * bulk player-name updates across stored Match records.
 */
export function PlayerAliasModal({
  aliasMap,
  observedNames,
  matches,
  onSaveAliases,
  onApplyRenameToMatches,
  onClose,
}: PlayerAliasModalProps) {
  const { locale, t } = useLocale()
  const isPresent = useIsPresent()
  const [sourceName, setSourceName] = useState('')
  const [targetName, setTargetName] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [pendingSync, setPendingSync] = useState<PendingRenameRequest | null>(null)
  const [keepRuleChecked, setKeepRuleChecked] = useState(true)
  const [applying, setApplying] = useState(false)
  const [syncNotice, setSyncNotice] = useState<{
    tone: 'ok' | 'error'
    text: string
  } | null>(null)

  useEffect(() => {
    if (!isPresent) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (applying) return
        if (pendingSync) {
          setPendingSync(null)
          return
        }
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [applying, onClose, isPresent, pendingSync])

  const entries = Object.entries(aliasMap).sort((a, b) =>
    a[0].localeCompare(b[0], locale === 'en' ? 'en' : 'zh-Hans-CN'),
  )

  const previewPlan = useMemo(
    () => (pendingSync ? planBulkPlayerRename(matches, pendingSync.rules) : null),
    [matches, pendingSync],
  )

  function validateFormRule():
    | { ok: true; sourceKey: string; cleanSource: string; cleanTarget: string; merged: Record<string, string> }
    | { ok: false } {
    const cleanSource = sourceName.trim()
    const cleanTarget = targetName.trim()
    if (!cleanSource || !cleanTarget) {
      setFormError(t('stats:aliasModal.errEmpty'))
      return { ok: false }
    }
    const sourceKey = normalizePlayerNameKey(cleanSource)
    if (sourceKey === normalizePlayerNameKey(cleanTarget)) {
      setFormError(t('stats:aliasModal.errSame'))
      return { ok: false }
    }
    const merged = sanitizeAliasMap({ ...aliasMap, [sourceKey]: cleanTarget })
    if (!merged[sourceKey]) {
      setFormError(t('stats:aliasModal.errCycle'))
      return { ok: false }
    }
    return { ok: true, sourceKey, cleanSource, cleanTarget, merged }
  }

  function handleAddRule(e: React.FormEvent) {
    e.preventDefault()
    const validated = validateFormRule()
    if (!validated.ok) return
    onSaveAliases(validated.merged)
    setSourceName('')
    setTargetName('')
    setFormError(null)
    setSyncNotice(null)
  }

  function handleOpenFormSyncPreview() {
    const validated = validateFormRule()
    if (!validated.ok) return
    setFormError(null)
    setSyncNotice(null)
    setKeepRuleChecked(true)
    setPendingSync({
      rules: { [validated.sourceKey]: validated.cleanTarget },
      label: `${validated.cleanSource} → ${validated.cleanTarget}`,
      saveRuleOnApply: true,
    })
  }

  async function handleConfirmBulkRename() {
    if (!pendingSync || !previewPlan || applying) return
    if (previewPlan.affectedMatchCount === 0) {
      setPendingSync(null)
      return
    }
    setApplying(true)
    setSyncNotice(null)
    try {
      const result = await onApplyRenameToMatches(pendingSync.rules)
      if (pendingSync.saveRuleOnApply && keepRuleChecked) {
        const nextMap = sanitizeAliasMap({
          ...aliasMap,
          ...pendingSync.rules,
        })
        onSaveAliases(nextMap)
        setSourceName('')
        setTargetName('')
      }
      const sep = locale === 'en' ? ', ' : '、'
      const conflictNames = result.skippedConflicts
        .map((item) => item.matchLabel)
        .join(sep)
      const parts = [
        t('stats:aliasModal.doneSummary', {
          matches: result.affectedMatchCount,
          seats: result.renamedSeatCount,
        }),
      ]
      if (result.rewrittenEventCount > 0) {
        parts.push(
          t('stats:aliasModal.doneMentionsSuffix', {
            events: result.rewrittenEventCount,
          }),
        )
      }
      if (result.skippedConflicts.length > 0) {
        parts.push(
          t('stats:aliasModal.doneSkippedSuffix', {
            count: result.skippedConflicts.length,
            names: conflictNames,
          }),
        )
      }
      parts.push(t('stats:aliasModal.doneCloudSuffix'))
      setSyncNotice({ tone: 'ok', text: parts.join('') })
      setPendingSync(null)
    } catch (err) {
      const detail = err instanceof Error && err.message ? ` ${err.message}` : ''
      setSyncNotice({
        tone: 'error',
        text: `${t('stats:aliasModal.syncFailed')}${detail}`,
      })
    } finally {
      setApplying(false)
    }
  }

  const previewConflictNames =
    previewPlan && previewPlan.skippedConflicts.length > 0
      ? previewPlan.skippedConflicts
          .map((item) => item.matchLabel)
          .join(locale === 'en' ? ', ' : '、')
      : ''

  return (
    <GrimoireDialogSurface
      variant="center"
      zIndexClass="z-40"
      ariaLabelledBy="player-alias-modal-title"
      onBackdropClick={() => {
        if (!applying) onClose()
      }}
      panelClassName="max-h-[90dvh] w-full max-w-xl overflow-y-auto p-4"
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 id="player-alias-modal-title" className="heading-card">
          {t('stats:aliasModal.title')}
        </h3>
        <button
          type="button"
          disabled={applying}
          onClick={onClose}
          className="btn-ghost min-h-9 shrink-0 px-2 text-xs disabled:opacity-50"
          aria-label={t('common:actions.close')}
        >
          {t('common:actions.close')}
        </button>
      </div>

      <form
        onSubmit={handleAddRule}
        className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] p-3"
      >
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="block text-xs text-[var(--ink-muted)]">
            {t('stats:aliasModal.sourceLabel')}
            <input
              type="text"
              list="stats-alias-player-options"
              value={sourceName}
              onChange={(e) => {
                setSourceName(e.target.value)
                setFormError(null)
              }}
              placeholder={t('stats:aliasModal.sourcePlaceholder')}
              className="mt-1 min-h-9 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-sm text-[var(--ink)]"
            />
          </label>

          <label className="block text-xs text-[var(--ink-muted)]">
            {t('stats:aliasModal.targetLabel')}
            <input
              type="text"
              list="stats-alias-player-options"
              value={targetName}
              onChange={(e) => {
                setTargetName(e.target.value)
                setFormError(null)
              }}
              placeholder={t('stats:aliasModal.targetPlaceholder')}
              className="mt-1 min-h-9 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-sm text-[var(--ink)]"
            />
          </label>
        </div>

        <datalist id="stats-alias-player-options">
          {observedNames.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>

        {formError && (
          <p className="mt-2 text-xs text-[var(--danger)]">{formError}</p>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            disabled={applying}
            data-testid="alias-sync-form-btn"
            onClick={handleOpenFormSyncPreview}
            className="btn-secondary min-h-9 px-3 py-1.5 text-xs disabled:opacity-50"
          >
            {t('stats:aliasModal.syncToMatches')}
          </button>
          <button
            type="submit"
            disabled={applying}
            className="btn-primary min-h-9 px-3.5 py-1.5 text-xs disabled:opacity-50"
          >
            {t('stats:aliasModal.addRule')}
          </button>
        </div>
      </form>

      {pendingSync && previewPlan ? (
        <div
          data-testid="alias-sync-confirm-panel"
          className="mt-3 rounded-[2px] border border-[var(--brass)]/80 bg-[var(--bg-panel)] p-3 text-xs text-[var(--ink)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[var(--ink)]">
              {t('stats:aliasModal.confirmTitle')}
            </span>
            <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] text-[var(--crystal)]">
              {pendingSync.label}
            </span>
          </div>

          <p className="mt-2 leading-relaxed text-[var(--ink)]">
            {previewPlan.affectedMatchCount > 0 ? (
              <>
                {t('stats:aliasModal.confirmSummary', {
                  matches: previewPlan.affectedMatchCount,
                  seats: previewPlan.renamedSeatCount,
                })}
                {previewPlan.rewrittenEventCount > 0
                  ? t('stats:aliasModal.confirmMentionsSuffix', {
                      events: previewPlan.rewrittenEventCount,
                    })
                  : ''}
                {locale === 'en' ? '.' : '。'}
              </>
            ) : (
              t('stats:aliasModal.confirmNoMatch')
            )}
          </p>

          {previewPlan.skippedConflicts.length > 0 ? (
            <p className="mt-1.5 rounded-[2px] border border-[var(--accent)]/40 bg-[var(--bg-elevated)] px-2.5 py-1.5 leading-relaxed text-[var(--accent)]">
              {t('stats:aliasModal.confirmConflicts', {
                count: previewPlan.skippedConflicts.length,
                names: previewConflictNames,
              })}
            </p>
          ) : null}

          {pendingSync.saveRuleOnApply ? (
            <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--ink-muted)]">
              <input
                type="checkbox"
                checked={keepRuleChecked}
                disabled={applying}
                onChange={(e) => setKeepRuleChecked(e.target.checked)}
                className="size-3.5 rounded-[2px] border border-[var(--line)] accent-[var(--crystal)]"
              />
              <span>{t('stats:aliasModal.confirmKeepRule')}</span>
            </label>
          ) : null}

          <p className="mt-1.5 text-[11px] text-[var(--ink-muted)]">
            {t('stats:aliasModal.confirmCloudNote')}
          </p>

          <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={applying}
              onClick={() => setPendingSync(null)}
              className="btn-ghost min-h-8 px-2.5 text-xs disabled:opacity-50"
            >
              {t('stats:aliasModal.cancel')}
            </button>
            <button
              type="button"
              disabled={applying || previewPlan.affectedMatchCount === 0}
              data-testid="alias-sync-confirm-btn"
              onClick={() => void handleConfirmBulkRename()}
              className="btn-primary min-h-8 px-3 text-xs disabled:opacity-50"
            >
              {applying
                ? t('stats:aliasModal.confirmApplying')
                : t('stats:aliasModal.confirmApply')}
            </button>
          </div>
        </div>
      ) : null}

      {syncNotice ? (
        <div
          role={syncNotice.tone === 'error' ? 'alert' : 'status'}
          data-testid="alias-sync-result-banner"
          className={`mt-3 rounded-[2px] border px-3 py-2 text-xs leading-relaxed ${
            syncNotice.tone === 'error'
              ? 'border-[var(--danger)]/50 bg-[var(--bg-elevated)] text-[var(--danger)]'
              : 'border-[var(--crystal)]/55 bg-[var(--bg-elevated)] text-[var(--crystal)]'
          }`}
        >
          {syncNotice.text}
        </div>
      ) : null}

      <div className="mt-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-[var(--ink)]">
            {t('stats:aliasModal.activeRules', { count: entries.length })}
          </span>
          {entries.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={applying}
                data-testid="alias-sync-all-btn"
                onClick={() => {
                  setSyncNotice(null)
                  setPendingSync({
                    rules: { ...aliasMap },
                    label: t('stats:aliasModal.activeRules', {
                      count: entries.length,
                    }),
                  })
                }}
                className="btn-secondary min-h-8 px-2.5 text-xs disabled:opacity-50"
              >
                {t('stats:aliasModal.syncAllRules')}
              </button>
              <button
                type="button"
                disabled={applying}
                onClick={() => {
                  setPendingSync(null)
                  onSaveAliases({})
                }}
                className="btn-ghost-danger min-h-8 px-2 text-xs disabled:opacity-50"
              >
                {t('stats:aliasModal.clearAll')}
              </button>
            </div>
          )}
        </div>

        {entries.length === 0 ? (
          <p className="rounded-[2px] border border-dashed border-[var(--line)] px-3 py-4 text-center text-xs text-[var(--ink-muted)]">
            {t('stats:aliasModal.empty')}
          </p>
        ) : (
          <ul className="flex max-h-56 flex-col gap-1.5 overflow-y-auto pr-0.5">
            {entries.map(([key, target]) => (
              <li
                key={key}
                className="flex items-center justify-between gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
              >
                <span className="min-w-0 truncate text-[var(--ink)]">
                  <span className="font-medium">{key}</span>
                  <span className="mx-2 text-[var(--ink-muted)]">→</span>
                  <span className="font-semibold text-[var(--crystal)]">
                    {target}
                  </span>
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    disabled={applying}
                    data-testid={`alias-sync-rule-${key}`}
                    onClick={() => {
                      setSyncNotice(null)
                      setPendingSync({
                        rules: { [key]: target },
                        label: `${key} → ${target}`,
                      })
                    }}
                    className="btn-secondary min-h-8 px-2 text-xs disabled:opacity-50"
                  >
                    {t('stats:aliasModal.syncRule')}
                  </button>
                  <button
                    type="button"
                    disabled={applying}
                    onClick={() => {
                      const next = { ...aliasMap }
                      delete next[key]
                      setPendingSync(null)
                      onSaveAliases(sanitizeAliasMap(next))
                    }}
                    className="btn-ghost-danger min-h-8 px-2 text-xs disabled:opacity-50"
                  >
                    {t('stats:aliasModal.remove')}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </GrimoireDialogSurface>
  )
}
