import { useEffect, useState } from 'react'
import { useIsPresent } from 'motion/react'
import { useLocale } from '../../hooks/useLocale'
import {
  normalizePlayerNameKey,
  sanitizeAliasMap,
} from '../../lib/playerAliasStorage'
import { GrimoireDialogSurface } from '../motion/GrimoireDialog'

interface PlayerAliasModalProps {
  aliasMap: Readonly<Record<string, string>>
  observedNames: readonly string[]
  onSaveAliases: (next: Record<string, string>) => void
  onClose: () => void
}

/**
 * Non-destructive nickname alias manager for `/stats`.
 * Merges alternate nicknames into a canonical display name without mutating stored Match records.
 */
export function PlayerAliasModal({
  aliasMap,
  observedNames,
  onSaveAliases,
  onClose,
}: PlayerAliasModalProps) {
  const { locale, t } = useLocale()
  const isPresent = useIsPresent()
  const [sourceName, setSourceName] = useState('')
  const [targetName, setTargetName] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    if (!isPresent) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, isPresent])

  const entries = Object.entries(aliasMap).sort((a, b) =>
    a[0].localeCompare(b[0], locale === 'en' ? 'en' : 'zh-Hans-CN'),
  )

  function handleAddRule(e: React.FormEvent) {
    e.preventDefault()
    const cleanSource = sourceName.trim()
    const cleanTarget = targetName.trim()
    if (!cleanSource || !cleanTarget) {
      setFormError(t('stats:aliasModal.errEmpty'))
      return
    }
    const sourceKey = normalizePlayerNameKey(cleanSource)
    if (sourceKey === normalizePlayerNameKey(cleanTarget)) {
      setFormError(t('stats:aliasModal.errSame'))
      return
    }
    const next = sanitizeAliasMap({ ...aliasMap, [sourceKey]: cleanTarget })
    if (!next[sourceKey]) {
      setFormError(t('stats:aliasModal.errCycle'))
      return
    }
    onSaveAliases(next)
    setSourceName('')
    setTargetName('')
    setFormError(null)
  }

  return (
    <GrimoireDialogSurface
      variant="center"
      zIndexClass="z-40"
      ariaLabelledBy="player-alias-modal-title"
      onBackdropClick={onClose}
      panelClassName="max-h-[90dvh] w-full max-w-lg overflow-y-auto p-4"
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 id="player-alias-modal-title" className="heading-card">
          {t('stats:aliasModal.title')}
        </h3>
        <button
          type="button"
          onClick={onClose}
          className="btn-ghost min-h-9 shrink-0 px-2 text-xs"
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

          <div className="mt-3 flex justify-end">
            <button
              type="submit"
              className="btn-primary min-h-9 px-3.5 py-1.5 text-xs"
            >
              {t('stats:aliasModal.addRule')}
            </button>
          </div>
        </form>

        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--ink)]">
              {t('stats:aliasModal.activeRules', { count: entries.length })}
            </span>
            {entries.length > 0 && (
              <button
                type="button"
                onClick={() => onSaveAliases({})}
                className="btn-ghost-danger min-h-8 px-2 text-xs"
              >
                {t('stats:aliasModal.clearAll')}
              </button>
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
                  <button
                    type="button"
                    onClick={() => {
                      const next = { ...aliasMap }
                      delete next[key]
                      onSaveAliases(sanitizeAliasMap(next))
                    }}
                    className="btn-ghost-danger min-h-8 shrink-0 px-2 text-xs"
                  >
                    {t('stats:aliasModal.remove')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
    </GrimoireDialogSurface>
  )
}
