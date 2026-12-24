import { useMemo, useRef, useState } from 'react'
import type {
  CustomRoleQuickAction,
  FactionId,
  RoleDef,
  SavedCustomScript,
  ScriptCustomRoleActionsMap,
} from '@/domain'
import {
  officialRoleLibrary,
  type OfficialEdition,
  type OfficialEditionId,
  type TownsquareParseOutcome,
} from '@/adapters/script'
import {
  countGroupCustomQuickActions,
  countScriptCustomQuickActions,
  findCrossScriptQuickActionSources,
  parseQuickActionsSnippet,
  SCRIPT_GLOBAL_QUICK_ACTION_ROLE_ID,
  serializeQuickActionsSnippet,
  STORYTELLER_QUICK_ACTION_KEY,
  type OfficialScriptQuickActionsStore,
} from '@/lib/customRoleQuickActions'
import { buildAllGroupScopeOptions } from '../../lib/groupRecordActions'
import type { UpsertCustomScriptResult } from '@/application'
import {
  countScriptFactions,
  exportScriptSnapshotToTownsquareJson,
  extractScriptSummary,
} from '@/lib/customScriptLibrary'
import {
  formatScriptNameWithVersion,
  groupSavedCustomScripts,
  normalizeScriptVersion,
  resolveScriptVersion,
  type SavedCustomScriptGroup,
} from '@/lib/scriptVersioning'
import {
  getRoleMentionSearchNames,
  localizeScriptRoles,
} from '@/lib/roleLocalization'
import { filterRolesByQuery, groupRolesByFaction } from '@/lib/roleAssignFlow'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { downloadTextFile } from '../../lib/fileDownload'
import { getFactionLabel } from '../../lib/factionColor'
import { resolveFolioBinding } from '../../lib/folioTheme'
import { CustomRoleQuickActionsModal } from '../CustomRoleQuickActionsModal'
import { DisclosureChevronIcon, PinStarIcon } from '../DraftingIcons'
import { DraftingEmptyEmblem } from '../DraftingEmptyEmblem'
import { RoleChip } from '../RoleChip'
import { ScriptLogoThumb } from '../ScriptLogoThumb'
import { ScriptVersionDiffPanel } from '../ScriptVersionDiffPanel'
import { GrimoireConfirmDialog } from '../motion/GrimoireConfirmDialog'
import { SettingsSectionFrame } from './SettingsPrimitives'

const OFFICIAL_SPINE_COLORS: Record<OfficialEditionId, string> = {
  tb: '#8E3B36',
  bmr: '#9C7A3C',
  snv: '#35536B',
  ngj: '#2F5A52',
  luf: '#2F5A52',
  'all-roles': '#4B4339',
}

function resolveOfficialSpineColor(editionId: OfficialEditionId): string {
  return OFFICIAL_SPINE_COLORS[editionId] ?? '#4B4339'
}

function CopperplateSectionHeading({
  title,
  meta,
}: {
  title: string
  meta?: string
}) {
  return (
    <div className="flex items-center gap-2.5">
      <span
        aria-hidden="true"
        className="size-1.5 shrink-0 rotate-45 bg-[var(--brass)]/75"
      />
      <h4 className="font-manuscript shrink-0 text-xs font-semibold tracking-[0.08em] text-[var(--ink-muted)]">
        {title}
      </h4>
      <span aria-hidden="true" className="h-px flex-1 bg-[var(--line)]/85" />
      {meta ? (
        <span className="shrink-0 font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
          {meta}
        </span>
      ) : null}
    </div>
  )
}

function BookletLogoMat({
  logoUrl,
  name,
}: {
  logoUrl?: string
  name: string
}) {
  return (
    <div className="shrink-0 rounded-[2px] border border-[var(--line)]/80 bg-[var(--bg-panel)] p-0.5 shadow-[inset_0_0_0_1px_rgb(251_248_240/0.8)]">
      <ScriptLogoThumb logoUrl={logoUrl} name={name} sizeClass="size-10" />
    </div>
  )
}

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

type QuickActionModalTarget =
  | {
      kind: 'custom'
      script: SavedCustomScript
      role: RoleDef | null
      isScriptGlobal?: boolean
      groupScopeKey?: string
    }
  | {
      kind: 'official'
      edition: OfficialEdition
      allRoles: readonly RoleDef[]
      role: RoleDef | null
      isScriptGlobal?: boolean
      groupScopeKey?: string
    }

function QuickActionsSnippetBar({
  scopeKey,
  roleActionsMap,
  onConfigureGlobal,
  onConfigureGroups,
  onImportSnippet,
}: {
  scopeKey: string
  roleActionsMap: ScriptCustomRoleActionsMap | undefined
  onConfigureGlobal?: () => void
  onConfigureGroups?: () => void
  onImportSnippet?: (
    incoming: ScriptCustomRoleActionsMap,
    mode: 'merge' | 'replace',
  ) => Promise<void> | void
}) {
  const { t } = useLocale()
  const [copied, setCopied] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [snippetText, setSnippetText] = useState('')
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(
    null,
  )

  const globalCount = (
    roleActionsMap?.[SCRIPT_GLOBAL_QUICK_ACTION_ROLE_ID] ?? []
  ).length
  const groupCount = countGroupCustomQuickActions(roleActionsMap)

  async function handleCopy() {
    const serialized = serializeQuickActionsSnippet(roleActionsMap ?? {})
    try {
      await navigator.clipboard?.writeText(serialized)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      setSnippetText(serialized)
      setImportOpen(true)
    }
  }

  async function handleImport(mode: 'merge' | 'replace') {
    const parsed = parseQuickActionsSnippet(snippetText)
    if (!parsed.ok) {
      setStatus({
        text: t('settings:scripts.importQuickActionsError'),
        error: true,
      })
      return
    }
    await onImportSnippet?.(parsed.value, mode)
    setSnippetText('')
    setImportOpen(false)
    setStatus({
      text: t('settings:scripts.importQuickActionsSuccess', {
        count: Object.keys(parsed.value).length,
      }),
    })
  }

  return (
    <div className="mt-3 space-y-2 border-t border-[var(--line)]/70 pt-3">
      <div className="flex flex-wrap items-center gap-1.5">
        {onConfigureGlobal ? (
          <button
            type="button"
            data-testid={`script-global-qa-btn-${scopeKey}`}
            onClick={onConfigureGlobal}
            className="btn-secondary min-h-7 px-2 text-[11px]"
          >
            <span>{t('settings:scripts.globalQuickActionsBtn')}</span>
            {globalCount > 0 ? (
              <span className="ml-1 rounded bg-[var(--brass)]/18 px-1 text-[10px] font-semibold text-[#7A5B22] tabular-nums">
                {globalCount}
              </span>
            ) : null}
          </button>
        ) : null}
        {onConfigureGroups ? (
          <button
            type="button"
            data-testid={`script-group-quick-actions-btn-${scopeKey}`}
            onClick={onConfigureGroups}
            className="btn-secondary min-h-7 px-2 text-[11px]"
          >
            <span>{t('editor:scriptLibrary.groupQuickActionsBtn')}</span>
            {groupCount > 0 ? (
              <span className="ml-1 rounded bg-[var(--brass)]/18 px-1 text-[10px] font-semibold text-[#7A5B22] tabular-nums">
                {groupCount}
              </span>
            ) : null}
          </button>
        ) : null}
        <button
          type="button"
          data-testid={`script-copy-qa-btn-${scopeKey}`}
          onClick={() => void handleCopy()}
          className="btn-ghost min-h-7 px-2 text-[11px]"
        >
          {copied
            ? t('settings:scripts.copiedQuickActions')
            : t('settings:scripts.copyQuickActions')}
        </button>
        {onImportSnippet ? (
          <button
            type="button"
            data-testid={`script-import-qa-toggle-${scopeKey}`}
            onClick={() => {
              setImportOpen((v) => !v)
              setStatus(null)
            }}
            className="btn-ghost min-h-7 px-2 text-[11px]"
          >
            {t('settings:scripts.importQuickActions')}
          </button>
        ) : null}
      </div>

      {status ? (
        <p
          className={
            status.error
              ? 'text-[11px] text-[var(--danger)]'
              : 'text-[11px] text-[#3B5E38]'
          }
        >
          {status.text}
        </p>
      ) : null}

      {importOpen && onImportSnippet ? (
        <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/85 p-2.5">
          <textarea
            rows={3}
            data-testid={`script-import-qa-input-${scopeKey}`}
            value={snippetText}
            onChange={(e) => setSnippetText(e.target.value)}
            placeholder={t('settings:scripts.importQuickActionsPlaceholder')}
            className="w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] p-2 text-[11px] text-[var(--ink)] outline-none focus:border-[var(--brass)]"
          />
          <div className="mt-1.5 flex flex-wrap justify-end gap-1.5">
            <button
              type="button"
              disabled={!snippetText.trim()}
              data-testid={`script-import-qa-merge-${scopeKey}`}
              onClick={() => void handleImport('merge')}
              className="btn-secondary min-h-7 px-2 text-[11px]"
            >
              {t('settings:scripts.importQuickActionsMerge')}
            </button>
            <button
              type="button"
              disabled={!snippetText.trim()}
              data-testid={`script-import-qa-replace-${scopeKey}`}
              onClick={() => void handleImport('replace')}
              className="btn-primary min-h-7 px-2 text-[11px]"
            >
              {t('settings:scripts.importQuickActionsReplace')}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function RoleQuickActionGrid({
  groupedRoles,
  roleActionsMap,
  onSelectRole,
}: {
  groupedRoles: [string, RoleDef[]][]
  roleActionsMap: ScriptCustomRoleActionsMap | undefined
  onSelectRole: (role: RoleDef) => void
}) {
  const { locale, t } = useLocale()
  const [query, setQuery] = useState('')
  const totalCount = useMemo(
    () => groupedRoles.reduce((sum, [, list]) => sum + list.length, 0),
    [groupedRoles],
  )
  const visibleGroups = useMemo(() => {
    const trimmed = query.trim()
    if (!trimmed) return groupedRoles
    return groupedRoles
      .map(([faction, list]) => [faction, filterRolesByQuery(list, trimmed)] as [string, RoleDef[]])
      .filter(([, list]) => list.length > 0)
  }, [groupedRoles, query])

  return (
    <div className="mt-3 space-y-2.5 border-t border-[var(--line)]/70 pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] text-[var(--ink-muted)]">
          {t('settings:scripts.clickRoleQuickActionHint')}
        </p>
        {totalCount > 40 ? (
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('settings:scripts.filterRolesPlaceholder')}
            className="min-h-7 w-44 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-[11px] text-[var(--ink)] outline-none focus:border-[var(--brass)]"
          />
        ) : null}
      </div>
      {visibleGroups.map(([faction, list]) => (
        <div key={faction} className="space-y-1.5">
          <p className="text-[11px] font-medium text-[var(--ink-muted)]">
            {getFactionLabel(faction as FactionId, locale)} ({list.length})
          </p>
          <div className="flex flex-wrap gap-1.5">
            {list.map((role) => {
              const count = (
                roleActionsMap?.[role.id] ??
                roleActionsMap?.[role.id.trim().toLowerCase()] ??
                []
              ).length
              return (
                <button
                  key={role.id}
                  type="button"
                  data-testid={`script-role-qa-btn-${role.id}`}
                  onClick={() => onSelectRole(role)}
                  className="inline-flex items-center gap-1 rounded-[2px] border border-transparent transition-colors hover:border-[var(--brass)]/65 focus-visible:border-[var(--brass)]"
                >
                  <RoleChip role={role} />
                  {count > 0 ? (
                    <span className="mr-1 rounded bg-[var(--brass)]/18 px-1 text-[10px] font-semibold text-[#7A5B22] tabular-nums">
                      {count}
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

function SettingsScriptMetaForm({
  scriptId,
  initialName,
  initialVersion,
  onSave,
  onCancel,
}: {
  scriptId: string
  initialName: string
  initialVersion: string
  onSave: (nextName: string, nextVersion: string) => void
  onCancel: () => void
}) {
  const { t } = useLocale()
  const [draftName, setDraftName] = useState(initialName)
  const [draftVersion, setDraftVersion] = useState(initialVersion)

  return (
    <form
      className="flex flex-wrap items-center gap-1.5"
      onSubmit={(e) => {
        e.preventDefault()
        onSave(draftName, draftVersion)
      }}
    >
      <input
        type="text"
        autoFocus
        value={draftName}
        onChange={(e) => setDraftName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            onCancel()
          }
        }}
        aria-label={t('settings:scripts.editNameAria')}
        className="min-h-8 min-w-[10rem] flex-1 rounded-[2px] border border-[var(--brass)] bg-[var(--bg-elevated)] px-2 text-xs text-[var(--ink)] outline-none"
      />
      <input
        type="text"
        value={draftVersion}
        onChange={(e) => setDraftVersion(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            onCancel()
          }
        }}
        maxLength={24}
        placeholder={t('settings:scripts.versionPlaceholder')}
        aria-label={t('settings:scripts.versionAria')}
        data-testid={`settings-script-version-input-${scriptId}`}
        className="min-h-8 w-28 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
      />
      <button type="submit" className="btn-primary min-h-8 px-2.5 text-xs">
        {t('common:actions.save')}
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="btn-ghost min-h-8 px-2 text-xs"
      >
        {t('common:actions.cancel')}
      </button>
    </form>
  )
}

function SettingsCustomScriptCard({
  script,
  spineColor,
  isPrimary,
  showPrimaryControls,
  baseDiffScript,
  onTogglePin,
  onRename,
  onUpdateMetadata,
  onSetPrimary,
  onRequestDelete,
  onConfigureRole,
  onConfigureGlobal,
  onConfigureGroups,
  onImportSnippet,
}: {
  script: SavedCustomScript
  spineColor: string
  isPrimary?: boolean
  showPrimaryControls?: boolean
  baseDiffScript?: SavedCustomScript
  onTogglePin: (id: string) => Promise<void>
  onRename: (id: string, nextName: string) => Promise<void>
  onUpdateMetadata?: (
    id: string,
    patch: { name?: string; version?: string },
  ) => Promise<void>
  onSetPrimary?: (id: string) => Promise<void>
  onRequestDelete: (script: SavedCustomScript) => void
  onConfigureRole: (script: SavedCustomScript, role: RoleDef) => void
  onConfigureGlobal: (script: SavedCustomScript) => void
  onConfigureGroups: (script: SavedCustomScript) => void
  onImportSnippet?: (
    scriptId: string,
    incoming: ScriptCustomRoleActionsMap,
    mode: 'merge' | 'replace',
  ) => Promise<void>
}) {
  const { locale, t } = useLocale()
  const [renaming, setRenaming] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [diffExpanded, setDiffExpanded] = useState(false)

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
  const versionLabel =
    normalizeScriptVersion(script.version) ?? resolveScriptVersion(script.snapshot)
  const totalQuickActions = countScriptCustomQuickActions(
    script.customRoleActions,
  )

  function handleSaveMeta(rawName: string, rawVersion: string) {
    const cleanName = rawName.trim()
    const cleanVersion = normalizeScriptVersion(rawVersion) ?? ''
    setRenaming(false)
    if (onUpdateMetadata) {
      const nextName = cleanName || script.name
      if (nextName !== script.name || cleanVersion !== (versionLabel ?? '')) {
        void onUpdateMetadata(script.id, {
          name: nextName,
          version: cleanVersion,
        })
      }
      return
    }
    if (cleanName && cleanName !== script.name) {
      void onRename(script.id, cleanName)
    }
  }

  const bookletClass =
    expanded || diffExpanded || renaming
      ? 'rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] shadow-[2px_0_0_-1px_var(--bg-panel),2px_0_0_0_var(--line)]'
      : 'folio-booklet-tile'

  return (
    <div
      data-testid={`settings-custom-script-${script.id}`}
      className={`${bookletClass} relative overflow-hidden py-3.5 pr-3.5 pl-4`}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-[3px]"
        style={{ backgroundColor: spineColor }}
      />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <BookletLogoMat
            logoUrl={script.snapshot.logoUrl}
            name={script.name}
          />
          <div className="min-w-0 flex-1">
            {renaming ? (
              <SettingsScriptMetaForm
                scriptId={script.id}
                initialName={script.name}
                initialVersion={versionLabel ?? ''}
                onSave={handleSaveMeta}
                onCancel={() => setRenaming(false)}
              />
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
                <h4 className="font-manuscript text-[14.5px] font-semibold tracking-[0.01em] text-[var(--ink)]">
                  {script.name}
                </h4>
                {versionLabel ? (
                  <span className="rounded-[2px] border border-[var(--line)]/90 bg-[var(--bg-panel)]/75 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--ink-muted)]">
                    {versionLabel}
                  </span>
                ) : null}
                {showPrimaryControls && isPrimary ? (
                  <span className="rounded-[2px] border border-[var(--crystal)]/35 bg-[var(--crystal)]/[0.06] px-1.5 py-0.5 text-[10px] font-medium text-[var(--crystal)]">
                    {t('settings:scripts.primaryBadge')}
                  </span>
                ) : null}
                {totalQuickActions > 0 ? (
                  <span className="rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-panel)]/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#7A5B22] tabular-nums">
                    {t('settings:scripts.customActionsBadge', {
                      count: totalQuickActions,
                    })}
                  </span>
                ) : null}
                <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] text-[var(--ink-muted)] tabular-nums">
                  <span
                    aria-hidden="true"
                    className="size-1.5 rounded-full bg-[#35536B]"
                  />
                  <span>
                    {t('settings:scripts.countsLine', {
                      t: counts.townsfolk,
                      o: counts.outsider,
                      m: counts.minion,
                      d: counts.demon,
                    })}
                    {counts.traveler > 0
                      ? t('settings:scripts.countsTraveler', {
                          tr: counts.traveler,
                        })
                      : ''}
                  </span>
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
          {showPrimaryControls && !isPrimary && onSetPrimary ? (
            <button
              type="button"
              data-testid={`settings-script-set-primary-${script.id}`}
              onClick={() => void onSetPrimary(script.id)}
              className="btn-ghost min-h-8 px-2 text-[11px] text-[var(--crystal)]"
            >
              {t('settings:scripts.setPrimary')}
            </button>
          ) : null}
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
            onClick={() => setRenaming(true)}
            className="btn-ghost min-h-8 px-2 text-[11px]"
          >
            {t('settings:scripts.rename')}
          </button>
          {baseDiffScript && baseDiffScript.id !== script.id ? (
            <button
              type="button"
              aria-expanded={diffExpanded}
              data-testid={`settings-script-diff-${script.id}`}
              onClick={() => setDiffExpanded((v) => !v)}
              className="btn-ghost min-h-8 px-2 text-[11px]"
            >
              {diffExpanded
                ? t('settings:scripts.diffHideBtn')
                : t('settings:scripts.diffBtn')}
            </button>
          ) : null}
          <button
            type="button"
            data-testid={`settings-script-export-${script.id}`}
            onClick={() =>
              downloadTextFile(
                `${versionLabel ? `${script.name}-${versionLabel}` : script.name}.json`,
                exportScriptSnapshotToTownsquareJson(
                  script.snapshot,
                  script.rawJson,
                  script.customRoleActions,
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

      {diffExpanded && baseDiffScript && baseDiffScript.id !== script.id ? (
        <ScriptVersionDiffPanel
          baseScript={baseDiffScript}
          targetScript={script}
          locale={locale}
          testId={`settings-script-diff-panel-${script.id}`}
        />
      ) : null}

      {expanded ? (
        <>
          <QuickActionsSnippetBar
            scopeKey={script.id}
            roleActionsMap={script.customRoleActions}
            onConfigureGlobal={() => onConfigureGlobal(script)}
            onConfigureGroups={() => onConfigureGroups(script)}
            onImportSnippet={
              onImportSnippet
                ? (incoming, mode) => onImportSnippet(script.id, incoming, mode)
                : undefined
            }
          />
          <RoleQuickActionGrid
            groupedRoles={groupedRoles}
            roleActionsMap={script.customRoleActions}
            onSelectRole={(role) => onConfigureRole(script, role)}
          />
        </>
      ) : null}
    </div>
  )
}

function SettingsCustomScriptGroupSection({
  group,
  onTogglePin,
  onRename,
  onUpdateMetadata,
  onSetPrimary,
  onRequestDelete,
  onConfigureRole,
  onConfigureGlobal,
  onConfigureGroups,
  onImportSnippet,
}: {
  group: SavedCustomScriptGroup
  onTogglePin: (id: string) => Promise<void>
  onRename: (id: string, nextName: string) => Promise<void>
  onUpdateMetadata?: (
    id: string,
    patch: { name?: string; version?: string },
  ) => Promise<void>
  onSetPrimary?: (id: string) => Promise<void>
  onRequestDelete: (script: SavedCustomScript) => void
  onConfigureRole: (script: SavedCustomScript, role: RoleDef) => void
  onConfigureGlobal: (script: SavedCustomScript) => void
  onConfigureGroups: (script: SavedCustomScript) => void
  onImportSnippet?: (
    scriptId: string,
    incoming: ScriptCustomRoleActionsMap,
    mode: 'merge' | 'replace',
  ) => Promise<void>
}) {
  const { t } = useLocale()
  const motionOn = useMotionEnabled()
  const [expanded, setExpanded] = useState(false)
  const hasMultiple = group.versionCount > 1
  const spineColor = resolveFolioBinding(group.nameKey).spineBg

  return (
    <div className="space-y-2">
      <SettingsCustomScriptCard
        script={group.primary}
        spineColor={spineColor}
        isPrimary={hasMultiple}
        showPrimaryControls={hasMultiple}
        onTogglePin={onTogglePin}
        onRename={onRename}
        onUpdateMetadata={onUpdateMetadata}
        onSetPrimary={onSetPrimary}
        onRequestDelete={onRequestDelete}
        onConfigureRole={onConfigureRole}
        onConfigureGlobal={onConfigureGlobal}
        onConfigureGroups={onConfigureGroups}
        onImportSnippet={onImportSnippet}
      />
      {hasMultiple ? (
        <div
          className="ml-3 border-l pl-3"
          style={{ borderColor: `color-mix(in srgb, ${spineColor} 38%, transparent)` }}
        >
          <button
            type="button"
            aria-expanded={expanded}
            data-testid={`settings-script-group-toggle-${group.nameKey}`}
            onClick={() => setExpanded((v) => !v)}
            className="btn-ghost min-h-8 px-2 text-[11px] text-[var(--ink-muted)]"
          >
            <DisclosureChevronIcon
              open={expanded}
              motionOn={motionOn}
              className="size-3.5"
            />
            <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--ink)] tabular-nums">
              {t('settings:scripts.versionCountBadge', {
                count: group.versionCount,
              })}
            </span>
            <span>
              {expanded
                ? t('settings:scripts.collapseVersions')
                : t('settings:scripts.expandVersions', {
                    count: group.versionCount - 1,
                  })}
            </span>
          </button>
          {expanded ? (
            <div className="mt-2 space-y-2">
              {group.versions.slice(1).map((versionScript) => (
                <SettingsCustomScriptCard
                  key={versionScript.id}
                  script={versionScript}
                  spineColor={spineColor}
                  isPrimary={false}
                  showPrimaryControls
                  baseDiffScript={group.primary}
                  onTogglePin={onTogglePin}
                  onRename={onRename}
                  onUpdateMetadata={onUpdateMetadata}
                  onSetPrimary={onSetPrimary}
                  onRequestDelete={onRequestDelete}
                  onConfigureRole={onConfigureRole}
                  onConfigureGlobal={onConfigureGlobal}
                  onConfigureGroups={onConfigureGroups}
                  onImportSnippet={onImportSnippet}
                />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function OfficialCatalogGrid({
  officialRoleActions,
  onConfigureOfficialRole,
  onConfigureOfficialGlobal,
  onConfigureOfficialGroups,
  onImportOfficialSnippet,
}: {
  officialRoleActions?: OfficialScriptQuickActionsStore
  onConfigureOfficialRole?: (
    edition: OfficialEdition,
    allRoles: readonly RoleDef[],
    role: RoleDef,
  ) => void
  onConfigureOfficialGlobal?: (
    edition: OfficialEdition,
    allRoles: readonly RoleDef[],
  ) => void
  onConfigureOfficialGroups?: (
    edition: OfficialEdition,
    allRoles: readonly RoleDef[],
  ) => void
  onImportOfficialSnippet?: (
    editionId: string,
    incoming: ScriptCustomRoleActionsMap,
    mode: 'merge' | 'replace',
  ) => void
}) {
  const { locale, t } = useLocale()
  const [expandedEditionId, setExpandedEditionId] = useState<string | null>(
    null,
  )
  const editions = useMemo(
    () => officialRoleLibrary.listEditions(locale),
    [locale],
  )
  const standardEditions = useMemo(
    () => editions.filter((e) => e.category === 'standard'),
    [editions],
  )
  const teensyEditions = useMemo(
    () => editions.filter((e) => e.category === 'teensyville'),
    [editions],
  )
  const collectionEditions = useMemo(
    () => editions.filter((e) => e.category === 'collection'),
    [editions],
  )
  const expandedSnapshot = useMemo(() => {
    if (!expandedEditionId) return null
    const ed = editions.find((e) => e.id === expandedEditionId)
    if (!ed) return null
    return officialRoleLibrary.buildEditionSnapshot(ed.id, locale)
  }, [expandedEditionId, editions, locale])
  const expandedGroupedRoles = useMemo(
    () =>
      expandedSnapshot ? groupRolesByFaction(expandedSnapshot.roles) : [],
    [expandedSnapshot],
  )

  function renderOfficialBooklet(ed: OfficialEdition) {
    const isOpen = expandedEditionId === ed.id
    const qaCount = countScriptCustomQuickActions(officialRoleActions?.[ed.id])
    const spineColor = resolveOfficialSpineColor(ed.id)
    const isAnthology = ed.category === 'collection'
    const bookletClass = isOpen
      ? 'rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] shadow-[2px_0_0_-1px_var(--bg-panel),2px_0_0_0_var(--line)]'
      : 'folio-booklet-tile'

    return (
      <div
        key={ed.id}
        className={`${bookletClass} relative overflow-hidden py-3 pr-3 ${
          isAnthology ? 'pl-[18px]' : 'pl-4'
        }`}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-[3px]"
          style={{ backgroundColor: spineColor }}
        />
        {isAnthology ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-[5px] w-px"
            style={{ backgroundColor: 'rgb(75 67 57 / 0.34)' }}
          />
        ) : null}

        <div className="flex items-start gap-3">
          <BookletLogoMat logoUrl={ed.logoUrl} name={ed.name} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline justify-between gap-1.5">
              <span className="font-manuscript text-[14.5px] font-semibold tracking-[0.01em] text-[var(--ink)]">
                {ed.name}
              </span>
              <span className="font-mono text-[10.5px] text-[var(--ink-muted)] tabular-nums">
                {ed.category === 'collection'
                  ? t('settings:scripts.officialCollection', {
                      total: ed.roleIds.length,
                    })
                  : ed.travelerCount > 0
                    ? t('settings:scripts.officialWithTravelers', {
                        core: ed.coreRoleCount,
                        traveler: ed.travelerCount,
                      })
                    : t('settings:scripts.officialTeensy', {
                        core: ed.coreRoleCount,
                      })}
              </span>
            </div>
            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--ink-muted)]">
              {ed.summary}
            </p>
            <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--line)]/60 pt-2">
              {qaCount > 0 ? (
                <span className="rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-panel)]/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#7A5B22] tabular-nums">
                  {t('settings:scripts.customActionsBadge', {
                    count: qaCount,
                  })}
                </span>
              ) : (
                <span />
              )}
              {onConfigureOfficialRole ? (
                <button
                  type="button"
                  data-testid={`settings-official-expand-${ed.id}`}
                  onClick={() =>
                    setExpandedEditionId((cur) =>
                      cur === ed.id ? null : ed.id,
                    )
                  }
                  className="btn-ghost min-h-7 px-2 text-[11px]"
                >
                  {isOpen
                    ? t('settings:scripts.collapseRoles')
                    : t('settings:scripts.expandRoles')}
                </button>
              ) : null}
            </div>
          </div>
        </div>
        {isOpen && expandedSnapshot && onConfigureOfficialRole ? (
          <>
            <QuickActionsSnippetBar
              scopeKey={`official-${ed.id}`}
              roleActionsMap={officialRoleActions?.[ed.id]}
              onConfigureGlobal={
                onConfigureOfficialGlobal
                  ? () => onConfigureOfficialGlobal(ed, expandedSnapshot.roles)
                  : undefined
              }
              onConfigureGroups={
                onConfigureOfficialGroups
                  ? () => onConfigureOfficialGroups(ed, expandedSnapshot.roles)
                  : undefined
              }
              onImportSnippet={
                onImportOfficialSnippet
                  ? (incoming, mode) =>
                      onImportOfficialSnippet(ed.id, incoming, mode)
                  : undefined
              }
            />
            <RoleQuickActionGrid
              groupedRoles={expandedGroupedRoles}
              roleActionsMap={officialRoleActions?.[ed.id]}
              onSelectRole={(role) =>
                onConfigureOfficialRole(ed, expandedSnapshot.roles, role)
              }
            />
          </>
        ) : null}
      </div>
    )
  }

  return (
    <div className="mt-6 space-y-5 border-t border-[var(--line)]/80 pt-5">
      <div className="flex items-baseline justify-between gap-2">
        <h4 className="heading-card">
          {t('settings:scripts.officialHeading', { count: editions.length })}
        </h4>
      </div>

      <section className="space-y-2.5">
        <CopperplateSectionHeading
          title={t('editor:scriptLibrary.officialStandardSection')}
          meta={`${standardEditions.length}`}
        />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {standardEditions.map(renderOfficialBooklet)}
        </div>
      </section>

      <section className="space-y-2.5">
        <CopperplateSectionHeading
          title={t('editor:scriptLibrary.officialTeensySection')}
          meta={`${teensyEditions.length}`}
        />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {teensyEditions.map(renderOfficialBooklet)}
        </div>
      </section>

      {collectionEditions.length > 0 ? (
        <section className="space-y-2.5">
          <CopperplateSectionHeading
            title={t('editor:scriptLibrary.officialCollectionSection')}
            meta={`${collectionEditions[0]?.roleIds.length ?? 0}`}
          />
          <div className="grid grid-cols-1 gap-3">
            {collectionEditions.map(renderOfficialBooklet)}
          </div>
        </section>
      ) : null}
    </div>
  )
}

/** Settings center section (`#script-library`) for centralized custom script management. */
export function ScriptLibrarySettingsPanel({
  scripts,
  officialRoleActions,
  onImportJson,
  onTogglePin,
  onRename,
  onUpdateMetadata,
  onSetPrimaryVersion,
  onUpdateCustomRoleActions,
  onUpdateOfficialRoleActions,
  onImportCustomRoleActionsMap,
  onImportOfficialRoleActionsMap,
  onDelete,
}: {
  scripts: readonly SavedCustomScript[]
  officialRoleActions?: OfficialScriptQuickActionsStore
  onImportJson: (
    text: string,
  ) => Promise<Partial<UpsertCustomScriptResult> & { parse: TownsquareParseOutcome }>
  onTogglePin: (id: string) => Promise<void>
  onRename: (id: string, nextName: string) => Promise<void>
  onUpdateMetadata?: (
    id: string,
    patch: { name?: string; version?: string },
  ) => Promise<void>
  onSetPrimaryVersion?: (id: string) => Promise<void>
  onUpdateCustomRoleActions?: (
    scriptId: string,
    roleId: string,
    actions: CustomRoleQuickAction[],
  ) => Promise<void>
  onUpdateOfficialRoleActions?: (
    editionId: string,
    roleId: string,
    actions: CustomRoleQuickAction[],
  ) => void
  onImportCustomRoleActionsMap?: (
    scriptId: string,
    incoming: ScriptCustomRoleActionsMap,
    mode: 'merge' | 'replace',
  ) => Promise<void>
  onImportOfficialRoleActionsMap?: (
    editionId: string,
    incoming: ScriptCustomRoleActionsMap,
    mode: 'merge' | 'replace',
  ) => void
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
  const [qaTarget, setQaTarget] = useState<QuickActionModalTarget | null>(null)
  const crossScriptSources = useMemo(() => {
    if (!qaTarget || qaTarget.isScriptGlobal) return []
    const scopeKey = qaTarget.groupScopeKey ?? qaTarget.role?.id
    if (!scopeKey) return []
    const excludeScopeKey =
      qaTarget.kind === 'custom'
        ? `saved:${qaTarget.script.id}`
        : `official:${qaTarget.edition.id}`
    return findCrossScriptQuickActionSources(
      scopeKey,
      excludeScopeKey,
      scripts,
      officialRoleActions ?? {},
      locale,
    )
  }, [qaTarget, scripts, officialRoleActions, locale])
  const [feedback, setFeedback] = useState<{
    text: string
    error?: boolean
  } | null>(null)

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase()
    const matching = !q
      ? scripts
      : scripts.filter((s) => {
          const ver =
            normalizeScriptVersion(s.version) ??
            resolveScriptVersion(s.snapshot)
          return (
            s.name.toLowerCase().includes(q) ||
            Boolean(ver && ver.toLowerCase().includes(q)) ||
            s.snapshot.roles.some((r) =>
              getRoleMentionSearchNames(r).some((name) =>
                name.toLowerCase().includes(q),
              ),
            )
          )
        })
    return groupSavedCustomScripts(matching)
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
        } else if (res.outcome === 'updated-same' || res.replaced) {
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
      const resolvedVer =
        normalizeScriptVersion(res.script?.version) ??
        (res.script ? resolveScriptVersion(res.script.snapshot) : undefined) ??
        ''
      let feedbackText: string
      if (res.outcome === 'created-version') {
        feedbackText = t('settings:scripts.pasteCreatedVersion', {
          name: res.script?.name ?? '',
          version: resolvedVer,
          added: res.diff?.added.length ?? 0,
          removed: res.diff?.removed.length ?? 0,
          modified: res.diff?.modified.length ?? 0,
          inherited: res.inheritedQuickActionCount ?? 0,
        })
      } else if (res.outcome === 'updated-same' || res.replaced) {
        feedbackText = t('settings:scripts.pasteUpdatedSame', {
          name: formatScriptNameWithVersion(res.script?.name ?? '', resolvedVer),
        })
      } else {
        feedbackText = t('settings:scripts.pasteAdded', {
          name: formatScriptNameWithVersion(res.script?.name ?? '', resolvedVer),
        })
      }
      setFeedback({ text: feedbackText })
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
          <CopperplateSectionHeading
            title={t('editor:scriptLibrary.customTab', {
              count: scripts.length,
            })}
            meta={`${filteredGroups.length}`}
          />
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

          {filteredGroups.length === 0 ? (
            <p className="rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-panel)] px-4 py-6 text-center text-xs text-[var(--ink-muted)]">
              {t('settings:scripts.noMatch', { query })}
            </p>
          ) : (
            <div className="flex flex-col gap-2.5">
              {filteredGroups.map((group) => (
                <SettingsCustomScriptGroupSection
                  key={group.nameKey}
                  group={group}
                  onTogglePin={onTogglePin}
                  onRename={onRename}
                  onUpdateMetadata={onUpdateMetadata}
                  onSetPrimary={onSetPrimaryVersion}
                  onRequestDelete={(target) => setPendingDeleteScript(target)}
                  onConfigureRole={(targetScript, role) =>
                    setQaTarget({ kind: 'custom', script: targetScript, role })
                  }
                  onConfigureGlobal={(targetScript) =>
                    setQaTarget({
                      kind: 'custom',
                      script: targetScript,
                      role: null,
                      isScriptGlobal: true,
                    })
                  }
                  onConfigureGroups={(targetScript) =>
                    setQaTarget({
                      kind: 'custom',
                      script: targetScript,
                      role: null,
                      groupScopeKey: STORYTELLER_QUICK_ACTION_KEY,
                    })
                  }
                  onImportSnippet={onImportCustomRoleActionsMap}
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

      <OfficialCatalogGrid
        officialRoleActions={officialRoleActions}
        onConfigureOfficialRole={
          onUpdateOfficialRoleActions
            ? (edition, allRoles, role) =>
                setQaTarget({ kind: 'official', edition, allRoles, role })
            : undefined
        }
        onConfigureOfficialGlobal={
          onUpdateOfficialRoleActions
            ? (edition, allRoles) =>
                setQaTarget({
                  kind: 'official',
                  edition,
                  allRoles,
                  role: null,
                  isScriptGlobal: true,
                })
            : undefined
        }
        onConfigureOfficialGroups={
          onUpdateOfficialRoleActions
            ? (edition, allRoles) =>
                setQaTarget({
                  kind: 'official',
                  edition,
                  allRoles,
                  role: null,
                  groupScopeKey: STORYTELLER_QUICK_ACTION_KEY,
                })
            : undefined
        }
        onImportOfficialSnippet={onImportOfficialRoleActionsMap}
      />

      <CustomRoleQuickActionsModal
        open={qaTarget !== null}
        scriptName={
          qaTarget
            ? qaTarget.kind === 'custom'
              ? formatScriptNameWithVersion(
                  qaTarget.script.name,
                  qaTarget.script.version ??
                    resolveScriptVersion(qaTarget.script.snapshot),
                )
              : qaTarget.edition.name
            : ''
        }
        isScriptGlobal={Boolean(qaTarget?.isScriptGlobal)}
        groupScopeKey={qaTarget?.groupScopeKey ?? null}
        groupScopeOptions={
          qaTarget?.groupScopeKey ? buildAllGroupScopeOptions(locale) : undefined
        }
        groupScopeCounts={
          qaTarget?.groupScopeKey
            ? (() => {
                const map =
                  qaTarget.kind === 'custom'
                    ? scripts.find((s) => s.id === qaTarget.script.id)
                        ?.customRoleActions ?? qaTarget.script.customRoleActions
                    : officialRoleActions?.[qaTarget.edition.id]
                return Object.fromEntries(
                  buildAllGroupScopeOptions(locale).map((opt) => [
                    opt.key,
                    (map?.[opt.key] ?? map?.[opt.key.toLowerCase()] ?? []).length,
                  ]),
                )
              })()
            : undefined
        }
        onChangeGroupScopeKey={(nextKey) =>
          setQaTarget((prev) =>
            prev ? { ...prev, groupScopeKey: nextKey } : prev,
          )
        }
        role={qaTarget?.role ?? null}
        allScriptRoles={
          qaTarget
            ? qaTarget.kind === 'custom'
              ? qaTarget.script.snapshot.roles
              : qaTarget.allRoles
            : []
        }
        actions={
          qaTarget
            ? (() => {
                const map =
                  qaTarget.kind === 'custom'
                    ? scripts.find((s) => s.id === qaTarget.script.id)
                        ?.customRoleActions ?? qaTarget.script.customRoleActions
                    : officialRoleActions?.[qaTarget.edition.id]
                const roleKey = qaTarget.groupScopeKey
                  ? qaTarget.groupScopeKey
                  : qaTarget.isScriptGlobal
                    ? SCRIPT_GLOBAL_QUICK_ACTION_ROLE_ID
                    : (qaTarget.role?.id ?? '')
                return (
                  map?.[roleKey] ?? map?.[roleKey.trim().toLowerCase()] ?? []
                )
              })()
            : []
        }
        crossScriptSources={crossScriptSources}
        onClose={() => setQaTarget(null)}
        onSave={async (nextActions) => {
          if (!qaTarget) return
          const targetRoleId = qaTarget.groupScopeKey
            ? qaTarget.groupScopeKey
            : qaTarget.isScriptGlobal
              ? SCRIPT_GLOBAL_QUICK_ACTION_ROLE_ID
              : (qaTarget.role?.id ?? '')
          if (!targetRoleId) return
          if (qaTarget.kind === 'custom') {
            await onUpdateCustomRoleActions?.(
              qaTarget.script.id,
              targetRoleId,
              nextActions,
            )
          } else {
            onUpdateOfficialRoleActions?.(
              qaTarget.edition.id,
              targetRoleId,
              nextActions,
            )
          }
        }}
      />

      <GrimoireConfirmDialog
        open={pendingDeleteScript !== null}
        dialogKey="delete-custom-script-confirm"
        title={t('settings:scripts.deleteTitle')}
        description={
          pendingDeleteScript
            ? t('settings:scripts.deleteDesc', {
                name: formatScriptNameWithVersion(
                  pendingDeleteScript.name,
                  pendingDeleteScript.version ??
                    resolveScriptVersion(pendingDeleteScript.snapshot),
                ),
              })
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
