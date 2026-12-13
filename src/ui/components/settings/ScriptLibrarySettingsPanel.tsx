import { useMemo, useRef, useState } from 'react'
import type { FactionId, SavedCustomScript } from '@/domain'
import {
  officialRoleLibrary,
  type TownsquareParseOutcome,
} from '@/adapters/script'
import {
  countScriptFactions,
  exportScriptSnapshotToTownsquareJson,
  extractScriptSummary,
} from '@/lib/customScriptLibrary'
import {
  getRoleMentionSearchNames,
  localizeScriptRoles,
} from '@/lib/roleLocalization'
import { groupRolesByFaction } from '@/lib/roleAssignFlow'
import { useLocale } from '../../hooks/useLocale'
import { downloadTextFile } from '../../lib/fileDownload'
import { getFactionLabel } from '../../lib/factionColor'
import { PinStarIcon } from '../DraftingIcons'
import { DraftingEmptyEmblem } from '../DraftingEmptyEmblem'
import { RoleChip } from '../RoleChip'
import { ScriptLogoThumb } from '../ScriptLogoThumb'
import { GrimoireConfirmDialog } from '../motion/GrimoireConfirmDialog'
import { SettingsSectionFrame } from './SettingsPrimitives'

function SettingsPasteScriptBox({
  busy,
  onSubmit,
  onCancel,
}: {
  busy: boolean
  onSubmit: (text: string) => Promise<void>
  onCancel: () => void
}) {
  const { t } = useLocale()
  const [text, setText] = useState('')
  return (
    <div className="mt-3 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-3">
      <textarea
        rows={5}
        data-testid="settings-script-paste-input"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={t('settings:scripts.pastePlaceholder')}
        className="w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] p-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
      />
      <div className="mt-2 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="btn-ghost min-h-8 px-2.5 text-xs"
        >
          {t('common:actions.cancel')}
        </button>
        <button
          type="button"
          disabled={busy || !text.trim()}
          data-testid="settings-script-paste-submit"
          onClick={() => void onSubmit(text)}
          className="btn-primary min-h-8 px-3 text-xs"
        >
          {t('settings:scripts.pasteSubmit')}
        </button>
      </div>
    </div>
  )
}

function SettingsCustomScriptCard({
  script,
  onTogglePin,
  onRename,
  onRequestDelete,
}: {
  script: SavedCustomScript
  onTogglePin: (id: string) => Promise<void>
  onRename: (id: string, nextName: string) => Promise<void>
  onRequestDelete: (script: SavedCustomScript) => void
}) {
  const { locale, t } = useLocale()
  const [renaming, setRenaming] = useState(false)
  const [draftName, setDraftName] = useState(script.name)
  const [expanded, setExpanded] = useState(false)

  const counts = useMemo(
    () => countScriptFactions(script.snapshot.roles),
    [script.snapshot.roles],
  )
  const groupedRoles = useMemo(
    () =>
      expanded
        ? groupRolesByFaction(localizeScriptRoles(script.snapshot.roles, locale))
        : [],
    [expanded, script.snapshot.roles, locale],
  )
  const summary = extractScriptSummary(script.snapshot)

  function submitRename() {
    const clean = draftName.trim()
    setRenaming(false)
    if (clean && clean !== script.name) {
      void onRename(script.id, clean)
    } else {
      setDraftName(script.name)
    }
  }

  return (
    <div
      data-testid={`settings-custom-script-${script.id}`}
      className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] p-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <ScriptLogoThumb
            logoUrl={script.snapshot.logoUrl}
            name={script.name}
          />
          <div className="min-w-0 flex-1">
            {renaming ? (
              <form
                className="flex flex-wrap items-center gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault()
                  submitRename()
                }}
              >
                <input
                  type="text"
                  autoFocus
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setDraftName(script.name)
                      setRenaming(false)
                    }
                  }}
                  aria-label={t('settings:scripts.editNameAria')}
                  className="min-h-8 min-w-[12rem] flex-1 rounded-[2px] border border-[var(--brass)] bg-[var(--bg-elevated)] px-2 text-xs text-[var(--ink)] outline-none"
                />
                <button type="submit" className="btn-primary min-h-8 px-2.5 text-xs">
                  {t('common:actions.save')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDraftName(script.name)
                    setRenaming(false)
                  }}
                  className="btn-ghost min-h-8 px-2 text-xs"
                >
                  {t('common:actions.cancel')}
                </button>
              </form>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {script.pinned ? (
                  <span
                    title={t('settings:scripts.pinnedTitle')}
                    className="inline-flex items-center text-[var(--brass)]"
                  >
                    <PinStarIcon filled className="size-3" />
                  </span>
                ) : null}
                <h4 className="font-manuscript text-sm font-semibold text-[var(--ink)]">
                  {script.name}
                </h4>
                <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                  {t('settings:scripts.countsLine', {
                    t: counts.townsfolk,
                    o: counts.outsider,
                    m: counts.minion,
                    d: counts.demon,
                  })}
                  {counts.traveler > 0
                    ? t('settings:scripts.countsTraveler', { tr: counts.traveler })
                    : ''}
                </span>
              </div>
            )}
            {summary ? (
              <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--ink-muted)]">
                {summary}
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            aria-pressed={Boolean(script.pinned)}
            onClick={() => void onTogglePin(script.id)}
            className="btn-ghost min-h-8 px-2 text-[11px]"
          >
            <PinStarIcon
              filled={Boolean(script.pinned)}
              className="size-3 text-[var(--brass)]"
            />
            <span>
              {script.pinned
                ? t('settings:scripts.pinned')
                : t('settings:scripts.pin')}
            </span>
          </button>
          <button
            type="button"
            aria-expanded={expanded}
            data-testid={`settings-script-preview-${script.id}`}
            onClick={() => setExpanded((v) => !v)}
            className="btn-ghost min-h-8 px-2 text-[11px]"
          >
            {expanded
              ? t('settings:scripts.collapseRoles')
              : t('settings:scripts.expandRoles')}
          </button>
          <button
            type="button"
            data-testid={`settings-script-rename-${script.id}`}
            onClick={() => {
              setDraftName(script.name)
              setRenaming(true)
            }}
            className="btn-ghost min-h-8 px-2 text-[11px]"
          >
            {t('settings:scripts.rename')}
          </button>
          <button
            type="button"
            data-testid={`settings-script-export-${script.id}`}
            onClick={() =>
              downloadTextFile(
                `${script.name}.json`,
                exportScriptSnapshotToTownsquareJson(
                  script.snapshot,
                  script.rawJson,
                ),
              )
            }
            className="btn-ghost min-h-8 px-2 text-[11px]"
          >
            {t('settings:scripts.exportJson')}
          </button>
          <button
            type="button"
            data-testid={`settings-script-delete-${script.id}`}
            onClick={() => onRequestDelete(script)}
            className="btn-ghost-danger min-h-8 px-2 text-[11px] text-[var(--danger)]"
          >
            {t('common:actions.delete')}
          </button>
        </div>
      </div>

      {expanded ? (
        <div className="mt-3 space-y-2.5 border-t border-[var(--line)]/70 pt-3">
          {groupedRoles.map(([faction, list]) => (
            <div key={faction} className="space-y-1.5">
              <p className="text-[11px] font-medium text-[var(--ink-muted)]">
                {getFactionLabel(faction as FactionId, locale)} ({list.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {list.map((role) => (
                  <RoleChip key={role.id} role={role} />
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function OfficialCatalogReadonlyGrid() {
  const { locale, t } = useLocale()
  const editions = useMemo(
    () => officialRoleLibrary.listEditions(locale),
    [locale],
  )
  return (
    <div className="mt-6 border-t border-[var(--line)]/80 pt-5">
      <h4 className="heading-card">{t('settings:scripts.officialHeading')}</h4>
      <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {editions.map((ed) => (
          <div
            key={ed.id}
            className="flex items-start gap-3 rounded-[2px] border border-[var(--line)]/85 bg-[var(--bg-panel)]/70 p-3"
          >
            <ScriptLogoThumb logoUrl={ed.logoUrl} name={ed.name} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="font-manuscript text-sm font-semibold text-[var(--ink)]">
                  {ed.name}
                </span>
                <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                  {ed.travelerCount > 0
                    ? t('settings:scripts.officialWithTravelers', {
                        core: ed.coreRoleCount,
                        traveler: ed.travelerCount,
                      })
                    : t('settings:scripts.officialTeensy', {
                        core: ed.coreRoleCount,
                      })}
                </span>
              </div>
              <p className="mt-1 line-clamp-2 text-xs text-[var(--ink-muted)]">
                {ed.summary}
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/** Settings center section (`#script-library`) for centralized custom script management. */
export function ScriptLibrarySettingsPanel({
  scripts,
  onImportJson,
  onTogglePin,
  onRename,
  onDelete,
}: {
  scripts: readonly SavedCustomScript[]
  onImportJson: (text: string) => Promise<{
    script?: SavedCustomScript
    replaced?: boolean
    parse: TownsquareParseOutcome
  }>
  onTogglePin: (id: string) => Promise<void>
  onRename: (id: string, nextName: string) => Promise<void>
  onDelete: (id: string) => Promise<void>
}) {
  const { locale, t } = useLocale()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [pasteOpen, setPasteOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pendingDeleteScript, setPendingDeleteScript] =
    useState<SavedCustomScript | null>(null)
  const [deletingScript, setDeletingScript] = useState(false)
  const [feedback, setFeedback] = useState<{
    text: string
    error?: boolean
  } | null>(null)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return scripts
    return scripts.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.snapshot.roles.some((r) =>
          getRoleMentionSearchNames(r).some((name) =>
            name.toLowerCase().includes(q),
          ),
        ),
    )
  }, [scripts, query])

  async function handleFiles(files: FileList) {
    setBusy(true)
    setFeedback(null)
    let added = 0
    let updated = 0
    const errors: string[] = []
    try {
      for (const file of Array.from(files)) {
        const res = await onImportJson(await file.text())
        if (!res.parse.ok) {
          errors.push(`${file.name}: ${res.parse.errors.join('; ')}`)
        } else if (res.replaced) {
          updated += 1
        } else {
          added += 1
        }
      }
      if (errors.length > 0 && added === 0 && updated === 0) {
        setFeedback({ text: errors.join('\n'), error: true })
      } else {
        const parts: string[] = []
        if (added > 0) parts.push(t('settings:scripts.importResultAdded', { count: added }))
        if (updated > 0) {
          parts.push(t('settings:scripts.importResultUpdated', { count: updated }))
        }
        if (errors.length > 0) {
          parts.push(t('settings:scripts.importResultFailed', { count: errors.length }))
        }
        setFeedback({
          text: t('settings:scripts.importDone', {
            parts: parts.join(locale === 'en' ? ', ' : '，'),
          }),
        })
      }
    } finally {
      setBusy(false)
    }
  }

  async function handlePaste(text: string) {
    setBusy(true)
    setFeedback(null)
    try {
      const res = await onImportJson(text)
      if (!res.parse.ok) {
        setFeedback({ text: res.parse.errors.join('; '), error: true })
        return
      }
      setPasteOpen(false)
      setFeedback({
        text: res.replaced
          ? t('settings:scripts.pasteReplaced', { name: res.script?.name ?? '' })
          : t('settings:scripts.pasteAdded', { name: res.script?.name ?? '' }),
      })
    } finally {
      setBusy(false)
    }
  }

  async function confirmDeleteScript() {
    if (!pendingDeleteScript || deletingScript) return
    const target = pendingDeleteScript
    setDeletingScript(true)
    try {
      await onDelete(target.id)
      setPendingDeleteScript(null)
    } finally {
      setDeletingScript(false)
    }
  }

  return (
    <SettingsSectionFrame
      id="script-library"
      headingId="settings-scripts-heading"
      title={t('settings:scripts.title')}
      headerAction={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            data-testid="settings-script-upload-btn"
            onClick={() => fileInputRef.current?.click()}
            className="btn-primary min-h-9 px-3 text-xs"
          >
            {busy ? t('settings:scripts.uploading') : t('settings:scripts.uploadBtn')}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const files = e.target.files
              if (files && files.length > 0) {
                void handleFiles(files)
              }
              e.target.value = ''
            }}
          />
          <button
            type="button"
            disabled={busy}
            data-testid="settings-script-paste-toggle"
            onClick={() => setPasteOpen((v) => !v)}
            className="btn-secondary min-h-9 px-3 text-xs"
          >
            {pasteOpen ? t('settings:scripts.pasteOpen') : t('settings:scripts.pasteClosed')}
          </button>
        </div>
      }
    >
      {feedback ? (
        <p
          role="status"
          data-testid="settings-script-status"
          className={`mt-3 rounded-[2px] border px-3 py-2 text-xs whitespace-pre-wrap ${
            feedback.error
              ? 'border-[var(--danger)]/35 bg-[#F4E6E3] text-[var(--danger)]'
              : 'border-[#166534]/30 bg-[#EAF4ED] text-[#166534]'
          }`}
        >
          {feedback.text}
        </p>
      ) : null}

      {pasteOpen ? (
        <SettingsPasteScriptBox
          busy={busy}
          onSubmit={handlePaste}
          onCancel={() => setPasteOpen(false)}
        />
      ) : null}

      {scripts.length > 0 ? (
        <div className="mt-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('settings:scripts.searchPlaceholder')}
              aria-label={t('settings:scripts.searchAria')}
              className="min-h-8 w-full max-w-xs rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
            />
            <span className="text-xs text-[var(--ink-muted)] tabular-nums">
              {t('settings:scripts.totalCount', { count: scripts.length })}
            </span>
          </div>

          {filtered.length === 0 ? (
            <p className="rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-panel)] px-4 py-6 text-center text-xs text-[var(--ink-muted)]">
              {t('settings:scripts.noMatch', { query })}
            </p>
          ) : (
            <div className="flex flex-col gap-2.5">
              {filtered.map((script) => (
                <SettingsCustomScriptCard
                  key={script.id}
                  script={script}
                  onTogglePin={onTogglePin}
                  onRename={onRename}
                  onRequestDelete={(target) => setPendingDeleteScript(target)}
                />
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="mt-4 rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-panel)] px-4 py-7 text-center">
          <DraftingEmptyEmblem
            variant="scroll"
            className="mx-auto mb-2 size-9 opacity-75"
          />
          <p className="font-manuscript text-sm text-[var(--ink)]">
            {t('settings:scripts.empty')}
          </p>
        </div>
      )}

      <OfficialCatalogReadonlyGrid />

      <GrimoireConfirmDialog
        open={pendingDeleteScript !== null}
        dialogKey="delete-custom-script-confirm"
        title={t('settings:scripts.deleteTitle')}
        description={
          pendingDeleteScript
            ? t('settings:scripts.deleteDesc', { name: pendingDeleteScript.name })
            : ''
        }
        confirmLabel={
          deletingScript
            ? t('settings:scripts.deleting')
            : t('settings:scripts.deleteConfirm')
        }
        cancelLabel={t('common:actions.cancel')}
        busy={deletingScript}
        testId="delete-script-confirm-dialog"
        onCancel={() => setPendingDeleteScript(null)}
        onConfirm={() => void confirmDeleteScript()}
      />
    </SettingsSectionFrame>
  )
}
