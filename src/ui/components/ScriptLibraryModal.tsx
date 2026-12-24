import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import {
  analyzeScriptSwitch,
  type CustomRoleQuickAction,
  type FactionId,
  type Match,
  type RoleDef,
  type SavedCustomScript,
  type ScriptCustomRoleActionsMap,
  type ScriptSnapshot,
  type ScriptSwitchAnalysis,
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
import { buildAllGroupScopeOptions } from '../lib/groupRecordActions'
import type { UpsertCustomScriptResult } from '@/application'
import {
  exportScriptSnapshotToTownsquareJson,
  extractScriptSummary,
} from '@/lib/customScriptLibrary'
import {
  findBestMatchingSavedScript,
  formatScriptNameWithVersion,
  groupSavedCustomScripts,
  normalizeScriptVersion,
  resolveScriptVersion,
  type SavedCustomScriptGroup,
} from '@/lib/scriptVersioning'
import { filterRolesByQuery, groupRolesByFaction } from '@/lib/roleAssignFlow'
import { localizeScriptRoles } from '@/lib/roleLocalization'
import { useCloudSync } from '../hooks/useCloudSync'
import { useLocale } from '../hooks/useLocale'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import { getFactionLabel } from '../lib/factionColor'
import { downloadTextFile } from '../lib/fileDownload'
import { resolveFolioBinding } from '../lib/folioTheme'
import {
  MOTION_EASE,
  MOTION_SPRINGS,
  motionExitTransition,
  motionSpring,
} from '../lib/motionPrefs'
import { DIALOG_MOTION_TOKENS } from '../lib/dialogMotion'
import { CustomRoleQuickActionsModal } from './CustomRoleQuickActionsModal'
import { DisclosureChevronIcon, PinStarIcon } from './DraftingIcons'
import { DraftingEmptyEmblem } from './DraftingEmptyEmblem'
import { RoleChip } from './RoleChip'
import { ScriptLogoThumb } from './ScriptLogoThumb'
import { ScriptVersionDiffPanel } from './ScriptVersionDiffPanel'
import { ShareItemModal } from './social/ShareItemModal'

type LibraryTab = 'official' | 'custom'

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
    <div className="flex items-center gap-2.5 pt-0.5">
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

type PendingSwitchTarget =
  | {
      kind: 'official'
      edition: OfficialEdition
      snapshot: ScriptSnapshot
      analysis: ScriptSwitchAnalysis
    }
  | {
      kind: 'custom'
      script: SavedCustomScript
      snapshot: ScriptSnapshot
      analysis: ScriptSwitchAnalysis
    }

interface ScriptLibraryModalProps {
  open: boolean
  match: Match
  customScripts: readonly SavedCustomScript[]
  officialRoleActions?: OfficialScriptQuickActionsStore
  busy?: boolean
  onClose: () => void
  onSelectOfficial: (
    editionId: OfficialEditionId,
    clearIncompatibleRoles: boolean,
  ) => Promise<void>
  onSelectCustom: (
    script: SavedCustomScript,
    clearIncompatibleRoles: boolean,
  ) => Promise<void>
  onImportCustomJson: (
    text: string,
  ) => Promise<Partial<UpsertCustomScriptResult> & { parse: TownsquareParseOutcome }>
  onTogglePin: (id: string) => Promise<void>
  onRenameCustom: (id: string, nextName: string) => Promise<void>
  onUpdateCustomMetadata?: (
    id: string,
    patch: { name?: string; version?: string },
  ) => Promise<void>
  onSetPrimaryCustomVersion?: (id: string) => Promise<void>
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
  onDeleteCustom: (id: string) => Promise<void>
}

type ModalQuickActionTarget =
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

function ModalQuickActionsSnippetBar({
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
        text: t('editor:scriptLibrary.importQuickActionsError'),
        error: true,
      })
      return
    }
    await onImportSnippet?.(parsed.value, mode)
    setSnippetText('')
    setImportOpen(false)
    setStatus({
      text: t('editor:scriptLibrary.importQuickActionsSuccess', {
        count: Object.keys(parsed.value).length,
      }),
    })
  }

  return (
    <div className="space-y-1.5 border-t border-[var(--line)]/65 pt-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        {onConfigureGlobal ? (
          <button
            type="button"
            data-testid={`modal-global-qa-btn-${scopeKey}`}
            onClick={onConfigureGlobal}
            className="btn-secondary min-h-7 px-2 text-[11px]"
          >
            <span>{t('editor:scriptLibrary.globalQuickActionsBtn')}</span>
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
          data-testid={`modal-copy-qa-btn-${scopeKey}`}
          onClick={() => void handleCopy()}
          className="btn-ghost min-h-7 px-2 text-[11px]"
        >
          {copied
            ? t('editor:scriptLibrary.copiedQuickActions')
            : t('editor:scriptLibrary.copyQuickActions')}
        </button>
        {onImportSnippet ? (
          <button
            type="button"
            data-testid={`modal-import-qa-toggle-${scopeKey}`}
            onClick={() => {
              setImportOpen((v) => !v)
              setStatus(null)
            }}
            className="btn-ghost min-h-7 px-2 text-[11px]"
          >
            {t('editor:scriptLibrary.importQuickActions')}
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
        <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/85 p-2">
          <textarea
            rows={3}
            data-testid={`modal-import-qa-input-${scopeKey}`}
            value={snippetText}
            onChange={(e) => setSnippetText(e.target.value)}
            placeholder={t('editor:scriptLibrary.importQuickActionsPlaceholder')}
            className="w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] p-2 text-[11px] text-[var(--ink)] outline-none focus:border-[var(--brass)]"
          />
          <div className="mt-1.5 flex flex-wrap justify-end gap-1.5">
            <button
              type="button"
              disabled={!snippetText.trim()}
              data-testid={`modal-import-qa-merge-${scopeKey}`}
              onClick={() => void handleImport('merge')}
              className="btn-secondary min-h-7 px-2 text-[11px]"
            >
              {t('editor:scriptLibrary.importQuickActionsMerge')}
            </button>
            <button
              type="button"
              disabled={!snippetText.trim()}
              data-testid={`modal-import-qa-replace-${scopeKey}`}
              onClick={() => void handleImport('replace')}
              className="btn-primary min-h-7 px-2 text-[11px]"
            >
              {t('editor:scriptLibrary.importQuickActionsReplace')}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function ModalRoleQuickGrid({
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
    <div className="space-y-2 border-t border-[var(--line)]/65 pt-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] text-[var(--ink-muted)]">
          {t('editor:scriptLibrary.clickRoleHint')}
        </p>
        {totalCount > 40 ? (
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('editor:scriptLibrary.filterRolesPlaceholder')}
            className="min-h-7 w-44 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-[11px] text-[var(--ink)] outline-none focus:border-[var(--brass)]"
          />
        ) : null}
      </div>
      {visibleGroups.map(([faction, list]) => (
        <div key={faction} className="space-y-1">
          <p className="text-[10px] font-medium text-[var(--ink-muted)]">
            {getFactionLabel(faction as FactionId, locale)} ({list.length})
          </p>
          <div className="flex flex-wrap gap-1">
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
                  data-testid={`modal-role-qa-btn-${role.id}`}
                  onClick={() => onSelectRole(role)}
                  className="inline-flex items-center gap-1 rounded-[2px] border border-transparent transition-colors hover:border-[var(--brass)]/65"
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

function OfficialEditionCard({
  edition,
  isCurrent,
  disabled,
  expanded,
  roleActionsMap,
  onToggleExpand,
  onConfigureRole,
  onConfigureGlobal,
  onConfigureGroups,
  onImportSnippet,
  onPick,
}: {
  edition: OfficialEdition
  isCurrent: boolean
  disabled?: boolean
  expanded?: boolean
  roleActionsMap?: ScriptCustomRoleActionsMap
  onToggleExpand?: () => void
  onConfigureRole?: (allRoles: readonly RoleDef[], role: RoleDef) => void
  onConfigureGlobal?: (allRoles: readonly RoleDef[]) => void
  onConfigureGroups?: (allRoles: readonly RoleDef[]) => void
  onImportSnippet?: (
    incoming: ScriptCustomRoleActionsMap,
    mode: 'merge' | 'replace',
  ) => void
  onPick: (edition: OfficialEdition) => void
}) {
  const { locale, t } = useLocale()
  const countText =
    edition.category === 'collection'
      ? t('editor:scriptLibrary.collectionMeta', {
          core: edition.coreRoleCount,
          traveler: edition.travelerCount,
          total: edition.roleIds.length,
        })
      : edition.travelerCount > 0
        ? t('editor:scriptLibrary.editionRolesMeta', {
            core: edition.coreRoleCount,
            traveler: edition.travelerCount,
          })
        : t('editor:scriptLibrary.teensyMeta', {
            core: edition.coreRoleCount,
          })
  const qaCount = countScriptCustomQuickActions(roleActionsMap)
  const snapshot = useMemo(
    () =>
      expanded
        ? officialRoleLibrary.buildEditionSnapshot(edition.id, locale)
        : null,
    [expanded, edition.id, locale],
  )
  const groupedRoles = useMemo(
    () => (snapshot ? groupRolesByFaction(snapshot.roles) : []),
    [snapshot],
  )

  const spineColor = resolveOfficialSpineColor(edition.id)
  const isAnthology = edition.category === 'collection'
  const bookletClass = expanded
    ? 'rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] shadow-[2px_0_0_-1px_var(--bg-panel),2px_0_0_0_var(--line)]'
    : 'folio-booklet-tile'

  return (
    <div
      className={`${bookletClass} relative flex flex-col gap-2.5 overflow-hidden py-3 pr-3 ${
        isAnthology ? 'pl-[18px]' : 'pl-4'
      } ${
        isCurrent
          ? 'border-[var(--brass)] bg-[var(--bg-panel)]/85'
          : ''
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

      <button
        type="button"
        disabled={disabled}
        data-testid={`script-library-official-${edition.id}`}
        onClick={() => onPick(edition)}
        className="flex items-start gap-3 text-left touch-manipulation"
      >
        <BookletLogoMat logoUrl={edition.logoUrl} name={edition.name} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-1.5">
            <span className="font-manuscript text-[14.5px] font-semibold tracking-[0.01em] text-[var(--ink)]">
              {edition.name}
            </span>
            {isCurrent ? (
              <span className="rounded-[2px] border border-[var(--brass)]/65 bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)]">
                {t('editor:scriptLibrary.currentInUse')}
              </span>
            ) : (
              <span className="font-mono text-[10.5px] text-[var(--ink-muted)] tabular-nums">
                {countText}
              </span>
            )}
          </div>
          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--ink-muted)]">
            {edition.summary}
          </p>
        </div>
      </button>
      {onToggleExpand && onConfigureRole ? (
        <div className="flex items-center justify-between gap-2 border-t border-[var(--line)]/60 pt-2">
          {qaCount > 0 ? (
            <span className="rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-panel)]/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#7A5B22] tabular-nums">
              {t('editor:scriptLibrary.customActionsCount', { count: qaCount })}
            </span>
          ) : (
            <span />
          )}
          <button
            type="button"
            disabled={disabled}
            data-testid={`modal-official-expand-${edition.id}`}
            onClick={onToggleExpand}
            className="btn-ghost min-h-7 px-2 text-[11px]"
          >
            {expanded
              ? t('editor:scriptLibrary.rolesCollapse')
              : t('editor:scriptLibrary.rolesExpand', {
                  count: edition.roleIds.length,
                })}
          </button>
        </div>
      ) : null}
      {expanded && snapshot && onConfigureRole ? (
        <>
          <ModalQuickActionsSnippetBar
            scopeKey={`official-${edition.id}`}
            roleActionsMap={roleActionsMap}
            onConfigureGlobal={
              onConfigureGlobal
                ? () => onConfigureGlobal(snapshot.roles)
                : undefined
            }
            onConfigureGroups={
              onConfigureGroups
                ? () => onConfigureGroups(snapshot.roles)
                : undefined
            }
            onImportSnippet={onImportSnippet}
          />
          <ModalRoleQuickGrid
            groupedRoles={groupedRoles}
            roleActionsMap={roleActionsMap}
            onSelectRole={(role) => onConfigureRole(snapshot.roles, role)}
          />
        </>
      ) : null}
    </div>
  )
}

function CustomScriptMetaForm({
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
            e.stopPropagation()
            onCancel()
          }
        }}
        aria-label={t('editor:scriptLibrary.newNameAria')}
        className="min-h-8 min-w-[9rem] flex-1 rounded-[2px] border border-[var(--brass)] bg-[var(--bg-elevated)] px-2 text-xs text-[var(--ink)] outline-none"
      />
      <input
        type="text"
        value={draftVersion}
        onChange={(e) => setDraftVersion(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation()
            onCancel()
          }
        }}
        maxLength={24}
        placeholder={t('editor:scriptLibrary.versionPlaceholder')}
        aria-label={t('editor:scriptLibrary.versionAria')}
        data-testid={`script-library-version-input-${scriptId}`}
        className="min-h-8 w-28 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
      />
      <button type="submit" className="btn-primary min-h-8 px-2.5 text-xs">
        {t('editor:scriptLibrary.save')}
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="btn-ghost min-h-8 px-2 text-xs"
      >
        {t('editor:scriptLibrary.cancel')}
      </button>
    </form>
  )
}

function CustomScriptItem({
  script,
  spineColor,
  isCurrent,
  isPrimary,
  showPrimaryControls,
  baseDiffScript,
  disabled,
  onPick,
  onTogglePin,
  onRename,
  onUpdateMetadata,
  onSetPrimary,
  onDelete,
  onConfigureRole,
  onConfigureGlobal,
  onConfigureGroups,
  onImportSnippet,
  onShare,
}: {
  script: SavedCustomScript
  spineColor: string
  isCurrent: boolean
  isPrimary?: boolean
  showPrimaryControls?: boolean
  baseDiffScript?: SavedCustomScript
  disabled?: boolean
  onPick: (script: SavedCustomScript) => void
  onTogglePin: (id: string) => void
  onRename: (id: string, nextName: string) => void
  onUpdateMetadata?: (
    id: string,
    patch: { name?: string; version?: string },
  ) => void
  onSetPrimary?: (id: string) => void
  onDelete: (id: string) => void
  onConfigureRole?: (script: SavedCustomScript, role: RoleDef) => void
  onConfigureGlobal?: (script: SavedCustomScript) => void
  onConfigureGroups?: (script: SavedCustomScript) => void
  onImportSnippet?: (
    scriptId: string,
    incoming: ScriptCustomRoleActionsMap,
    mode: 'merge' | 'replace',
  ) => Promise<void>
  onShare?: (script: SavedCustomScript) => void
}) {
  const { locale, t } = useLocale()
  const [renaming, setRenaming] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [rolesExpanded, setRolesExpanded] = useState(false)
  const [diffExpanded, setDiffExpanded] = useState(false)
  const summary = extractScriptSummary(script.snapshot)
  const versionLabel =
    normalizeScriptVersion(script.version) ?? resolveScriptVersion(script.snapshot)
  const qaCount = countScriptCustomQuickActions(script.customRoleActions)
  const groupedRoles = useMemo(
    () =>
      rolesExpanded
        ? groupRolesByFaction(localizeScriptRoles(script.snapshot.roles, locale))
        : [],
    [rolesExpanded, script.snapshot.roles, locale],
  )

  function handleSaveMeta(rawName: string, rawVersion: string) {
    const cleanName = rawName.trim()
    const cleanVersion = normalizeScriptVersion(rawVersion) ?? ''
    setRenaming(false)
    if (onUpdateMetadata) {
      const nextName = cleanName || script.name
      if (nextName !== script.name || cleanVersion !== (versionLabel ?? '')) {
        onUpdateMetadata(script.id, {
          name: nextName,
          version: cleanVersion,
        })
      }
      return
    }
    if (cleanName && cleanName !== script.name) {
      onRename(script.id, cleanName)
    }
  }

  const bookletClass =
    rolesExpanded || diffExpanded || renaming
      ? 'rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] shadow-[2px_0_0_-1px_var(--bg-panel),2px_0_0_0_var(--line)]'
      : 'folio-booklet-tile'

  return (
    <div
      data-testid={`script-library-custom-${script.id}`}
      className={`${bookletClass} relative flex flex-col gap-2.5 overflow-hidden py-3 pr-3 pl-4 ${
        isCurrent ? 'border-[var(--brass)] bg-[var(--bg-panel)]/85' : ''
      }`}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-[3px]"
        style={{ backgroundColor: spineColor }}
      />
      <div className="flex items-start gap-3">
        <BookletLogoMat
          logoUrl={script.snapshot.logoUrl}
          name={script.name}
        />
        <div className="min-w-0 flex-1">
          {renaming ? (
            <CustomScriptMetaForm
              scriptId={script.id}
              initialName={script.name}
              initialVersion={versionLabel ?? ''}
              onSave={handleSaveMeta}
              onCancel={() => setRenaming(false)}
            />
          ) : (
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                {script.pinned ? (
                  <span
                    title={t('editor:scriptLibrary.pinnedTitle')}
                    className="inline-flex items-center text-[var(--brass)]"
                  >
                    <PinStarIcon filled className="size-3" />
                  </span>
                ) : null}
                <span className="font-manuscript truncate text-[14.5px] font-semibold tracking-[0.01em] text-[var(--ink)]">
                  {script.name}
                </span>
                {versionLabel ? (
                  <span className="rounded-[2px] border border-[var(--line)]/90 bg-[var(--bg-panel)]/75 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--ink-muted)]">
                    {versionLabel}
                  </span>
                ) : null}
                {showPrimaryControls && isPrimary ? (
                  <span className="rounded-[2px] border border-[var(--crystal)]/35 bg-[var(--crystal)]/[0.06] px-1.5 py-0.5 text-[10px] font-medium text-[var(--crystal)]">
                    {t('editor:scriptLibrary.primaryBadge')}
                  </span>
                ) : null}
                {isCurrent ? (
                  <span className="rounded-[2px] border border-[var(--brass)]/65 bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)]">
                    {t('editor:scriptLibrary.currentInUse')}
                  </span>
                ) : null}
                {qaCount > 0 ? (
                  <span className="rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-panel)]/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#7A5B22] tabular-nums">
                    {t('editor:scriptLibrary.customActionsCount', {
                      count: qaCount,
                    })}
                  </span>
                ) : null}
              </div>
              <span className="shrink-0 font-mono text-[10.5px] text-[var(--ink-muted)] tabular-nums">
                {t('editor:scriptLibrary.roleCount', {
                  count: script.snapshot.roles.length,
                })}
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

      <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-[var(--line)]/65 pt-2 sm:flex-nowrap">
        <div className="flex min-w-0 flex-wrap items-center gap-0.5">
          <button
            type="button"
            disabled={disabled}
            aria-pressed={Boolean(script.pinned)}
            onClick={() => {
              setConfirmingDelete(false)
              onTogglePin(script.id)
            }}
            className="btn-ghost min-h-7 whitespace-nowrap px-1.5 text-[11px]"
          >
            <PinStarIcon
              filled={Boolean(script.pinned)}
              className="size-3 text-[var(--brass)]"
            />
            <span>
              {script.pinned
                ? t('editor:scriptLibrary.pinned')
                : t('editor:scriptLibrary.pin')}
            </span>
          </button>
          {showPrimaryControls && !isPrimary && onSetPrimary ? (
            <button
              type="button"
              disabled={disabled}
              data-testid={`script-set-primary-${script.id}`}
              onClick={() => {
                setConfirmingDelete(false)
                onSetPrimary(script.id)
              }}
              className="btn-ghost min-h-7 whitespace-nowrap px-1.5 text-[11px] text-[var(--crystal)]"
            >
              {t('editor:scriptLibrary.setPrimary')}
            </button>
          ) : null}
          <button
            type="button"
            disabled={disabled}
            aria-label={t('editor:scriptLibrary.editMetaAria')}
            onClick={() => {
              setConfirmingDelete(false)
              setRenaming(true)
            }}
            className="btn-ghost min-h-7 whitespace-nowrap px-1.5 text-[11px]"
          >
            {t('editor:scriptLibrary.rename')}
          </button>
          <button
            type="button"
            disabled={disabled}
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
            className="btn-ghost min-h-7 whitespace-nowrap px-1.5 text-[11px]"
          >
            {t('editor:scriptLibrary.exportJson')}
          </button>
          {onShare ? (
            <button
              type="button"
              disabled={disabled}
              data-testid={`script-share-btn-${script.id}`}
              onClick={() => onShare(script)}
              className="btn-ghost min-h-7 whitespace-nowrap px-1.5 text-[11px] text-[var(--crystal)]"
            >
              {t('editor:shareBtn')}
            </button>
          ) : null}
          {baseDiffScript && baseDiffScript.id !== script.id ? (
            <button
              type="button"
              disabled={disabled}
              aria-expanded={diffExpanded}
              data-testid={`script-diff-toggle-${script.id}`}
              onClick={() => setDiffExpanded((v) => !v)}
              className="btn-ghost min-h-7 whitespace-nowrap px-1.5 text-[11px]"
            >
              {diffExpanded
                ? t('editor:scriptLibrary.diffHideBtn')
                : t('editor:scriptLibrary.diffBtn')}
            </button>
          ) : null}
          {onConfigureRole ? (
            <button
              type="button"
              disabled={disabled}
              data-testid={`modal-custom-expand-${script.id}`}
              onClick={() => setRolesExpanded((v) => !v)}
              className="btn-ghost min-h-7 whitespace-nowrap px-1.5 text-[11px]"
            >
              {rolesExpanded
                ? t('editor:scriptLibrary.rolesCollapse')
                : t('editor:scriptLibrary.rolesExpand', {
                    count: script.snapshot.roles.length,
                  })}
            </button>
          ) : null}
          <AnimatePresence mode="popLayout" initial={false}>
            {confirmingDelete ? (
              <motion.span
                key="confirm"
                layout="position"
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.12 }}
                className="inline-flex items-center gap-1"
              >
                <button
                  type="button"
                  disabled={disabled}
                  data-testid={`script-library-confirm-delete-${script.id}`}
                  onClick={() => {
                    setConfirmingDelete(false)
                    onDelete(script.id)
                  }}
                  className="btn-danger min-h-7 whitespace-nowrap px-2 text-[11px]"
                >
                  {t('editor:scriptLibrary.confirmRemove')}
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  data-testid={`script-library-cancel-delete-${script.id}`}
                  onClick={() => setConfirmingDelete(false)}
                  className="btn-ghost min-h-7 whitespace-nowrap px-1.5 text-[11px]"
                >
                  {t('editor:scriptLibrary.cancel')}
                </button>
              </motion.span>
            ) : (
              <motion.button
                key="delete"
                type="button"
                layout="position"
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.12 }}
                disabled={disabled}
                data-testid={`script-library-delete-${script.id}`}
                onClick={() => setConfirmingDelete(true)}
                className="btn-ghost-danger min-h-7 whitespace-nowrap px-1.5 text-[11px] text-[var(--danger)]"
              >
                {t('editor:scriptLibrary.delete')}
              </motion.button>
            )}
          </AnimatePresence>
        </div>

        <button
          type="button"
          disabled={disabled}
          data-testid={`script-library-apply-${script.id}`}
          onClick={() => onPick(script)}
          className="btn-secondary min-h-7 shrink-0 whitespace-nowrap px-2.5 text-xs font-medium"
        >
          {t('editor:scriptLibrary.selectScript')}
        </button>
      </div>
      {diffExpanded && baseDiffScript && baseDiffScript.id !== script.id ? (
        <ScriptVersionDiffPanel
          baseScript={baseDiffScript}
          targetScript={script}
          locale={locale}
          testId={`script-diff-panel-${script.id}`}
        />
      ) : null}
      {rolesExpanded && onConfigureRole ? (
        <>
          <ModalQuickActionsSnippetBar
            scopeKey={script.id}
            roleActionsMap={script.customRoleActions}
            onConfigureGlobal={
              onConfigureGlobal ? () => onConfigureGlobal(script) : undefined
            }
            onConfigureGroups={
              onConfigureGroups ? () => onConfigureGroups(script) : undefined
            }
            onImportSnippet={
              onImportSnippet
                ? (incoming, mode) => onImportSnippet(script.id, incoming, mode)
                : undefined
            }
          />
          <ModalRoleQuickGrid
            groupedRoles={groupedRoles}
            roleActionsMap={script.customRoleActions}
            onSelectRole={(role) => onConfigureRole(script, role)}
          />
        </>
      ) : null}
    </div>
  )
}

function CustomScriptGroupSection({
  group,
  currentScriptId,
  disabled,
  onPick,
  onTogglePin,
  onRename,
  onUpdateMetadata,
  onSetPrimary,
  onConfigureRole,
  onConfigureGlobal,
  onConfigureGroups,
  onImportSnippet,
  onShare,
  onDelete,
}: {
  group: SavedCustomScriptGroup
  currentScriptId?: string
  disabled?: boolean
  onPick: (script: SavedCustomScript) => void
  onTogglePin: (id: string) => void
  onRename: (id: string, nextName: string) => void
  onUpdateMetadata?: (
    id: string,
    patch: { name?: string; version?: string },
  ) => void
  onSetPrimary?: (id: string) => void
  onConfigureRole?: (script: SavedCustomScript, role: RoleDef) => void
  onConfigureGlobal?: (script: SavedCustomScript) => void
  onConfigureGroups?: (script: SavedCustomScript) => void
  onImportSnippet?: (
    scriptId: string,
    incoming: ScriptCustomRoleActionsMap,
    mode: 'merge' | 'replace',
  ) => Promise<void>
  onShare?: (script: SavedCustomScript) => void
  onDelete: (id: string) => void
}) {
  const { t } = useLocale()
  const motionOn = useMotionEnabled()
  const [expanded, setExpanded] = useState(false)
  const hasMultiple = group.versionCount > 1
  const spineColor = resolveFolioBinding(group.nameKey).spineBg

  return (
    <div className="space-y-2">
      <CustomScriptItem
        script={group.primary}
        spineColor={spineColor}
        isCurrent={currentScriptId === group.primary.id}
        isPrimary={hasMultiple}
        showPrimaryControls={hasMultiple}
        disabled={disabled}
        onPick={onPick}
        onTogglePin={onTogglePin}
        onRename={onRename}
        onUpdateMetadata={onUpdateMetadata}
        onSetPrimary={onSetPrimary}
        onConfigureRole={onConfigureRole}
        onConfigureGlobal={onConfigureGlobal}
        onConfigureGroups={onConfigureGroups}
        onImportSnippet={onImportSnippet}
        onShare={onShare}
        onDelete={onDelete}
      />

      {hasMultiple ? (
        <div
          className="ml-3 border-l pl-3"
          style={{ borderColor: `color-mix(in srgb, ${spineColor} 38%, transparent)` }}
        >
          <button
            type="button"
            aria-expanded={expanded}
            data-testid={`script-group-toggle-${group.nameKey}`}
            onClick={() => setExpanded((v) => !v)}
            className="btn-ghost min-h-8 px-2 text-[11px] text-[var(--ink-muted)]"
          >
            <DisclosureChevronIcon
              open={expanded}
              motionOn={motionOn}
              className="size-3.5"
            />
            <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--ink)] tabular-nums">
              {t('editor:scriptLibrary.versionCountBadge', {
                count: group.versionCount,
              })}
            </span>
            <span>
              {expanded
                ? t('editor:scriptLibrary.collapseVersions')
                : t('editor:scriptLibrary.expandVersions', {
                    count: group.versionCount - 1,
                  })}
            </span>
          </button>

          {expanded ? (
            <div className="mt-2 space-y-2">
              {group.versions.slice(1).map((versionScript) => (
                <CustomScriptItem
                  key={versionScript.id}
                  script={versionScript}
                  spineColor={spineColor}
                  isCurrent={currentScriptId === versionScript.id}
                  isPrimary={false}
                  showPrimaryControls
                  baseDiffScript={group.primary}
                  disabled={disabled}
                  onPick={onPick}
                  onTogglePin={onTogglePin}
                  onRename={onRename}
                  onUpdateMetadata={onUpdateMetadata}
                  onSetPrimary={onSetPrimary}
                  onConfigureRole={onConfigureRole}
                  onConfigureGlobal={onConfigureGlobal}
                  onConfigureGroups={onConfigureGroups}
                  onImportSnippet={onImportSnippet}
                  onShare={onShare}
                  onDelete={onDelete}
                />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function SwitchConflictConfirmView({
  targetName,
  analysis,
  busy,
  onBack,
  onConfirm,
}: {
  targetName: string
  analysis: ScriptSwitchAnalysis
  busy?: boolean
  onBack: () => void
  onConfirm: () => void
}) {
  const { t } = useLocale()
  return (
    <div
      data-testid="script-switch-conflict-panel"
      className="flex flex-col gap-3 px-4 py-4"
    >
      <div className="rounded-[2px] border border-[var(--accent)]/40 bg-[var(--accent)]/[0.06] px-3 py-2.5">
        <p className="text-xs font-semibold text-[var(--accent)]">
          {t('editor:scriptLibrary.conflictTitle')}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
          {t('editor:scriptLibrary.conflictBodyPrefix')}
          <strong className="text-[var(--ink)]">{targetName}</strong>
          {t('editor:scriptLibrary.conflictBodyMiddle', {
            count: analysis.incompatibleSeats.length,
          })}
          {analysis.keptAssignedCount > 0
            ? t('editor:scriptLibrary.conflictKept', {
                count: analysis.keptAssignedCount,
              })
            : t('editor:scriptLibrary.conflictAllKept')}
        </p>
      </div>

      <ul className="max-h-56 divide-y divide-[var(--line)]/70 overflow-y-auto rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)]">
        {analysis.incompatibleSeats.map((seat) => (
          <li
            key={seat.playerId}
            className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
          >
            <span className="font-medium text-[var(--ink)]">
              {seat.seatIndex + 1}. {seat.playerName}
            </span>
            <span className="text-[var(--accent)]">
              {seat.lostRoleNames.join(' / ')}
            </span>
          </li>
        ))}
      </ul>

      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          disabled={busy}
          onClick={onBack}
          className="btn-secondary min-h-9 px-3 text-xs"
        >
          {t('editor:scriptLibrary.backToPick')}
        </button>
        <button
          type="button"
          disabled={busy}
          data-testid="script-switch-confirm-btn"
          onClick={onConfirm}
          className="btn-primary min-h-9 px-4 text-xs"
        >
          {busy
            ? t('editor:scriptLibrary.switching')
            : t('editor:scriptLibrary.confirmSwitch')}
        </button>
      </div>
    </div>
  )
}

function ScriptPasteBox({
  busy,
  onSubmitJson,
  onCancel,
}: {
  busy?: boolean
  onSubmitJson: (text: string) => Promise<void>
  onCancel: () => void
}) {
  const { t } = useLocale()
  const [text, setText] = useState('')
  return (
    <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-3">
      <textarea
        rows={4}
        data-testid="script-library-paste-input"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={t('editor:scriptLibrary.pastePlaceholder')}
        className="w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] p-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
      />
      <div className="mt-2 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="btn-ghost min-h-8 px-2.5 text-xs"
        >
          {t('editor:scriptLibrary.cancel')}
        </button>
        <button
          type="button"
          disabled={busy || !text.trim()}
          data-testid="script-library-paste-submit"
          onClick={() => void onSubmitJson(text)}
          className="btn-primary min-h-8 px-3 text-xs"
        >
          {t('editor:scriptLibrary.parseAndAdd')}
        </button>
      </div>
    </div>
  )
}

/** Unified script picker modal with 5 official editions, personal library, and conflict guard. */
export function ScriptLibraryModal({
  open,
  match,
  customScripts,
  officialRoleActions,
  busy = false,
  onClose,
  onSelectOfficial,
  onSelectCustom,
  onImportCustomJson,
  onTogglePin,
  onRenameCustom,
  onUpdateCustomMetadata,
  onSetPrimaryCustomVersion,
  onUpdateCustomRoleActions,
  onUpdateOfficialRoleActions,
  onImportCustomRoleActionsMap,
  onImportOfficialRoleActionsMap,
  onDeleteCustom,
}: ScriptLibraryModalProps) {
  const { locale, t } = useLocale()
  const { syncEnabled } = useCloudSync()
  const titleId = useId()
  const motionOn = useMotionEnabled()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const closeBtnRef = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)

  const [syncedOpen, setSyncedOpen] = useState(open)
  const [activeTab, setActiveTab] = useState<LibraryTab>('official')
  const [pasteOpen, setPasteOpen] = useState(false)
  const [pendingSwitch, setPendingSwitch] =
    useState<PendingSwitchTarget | null>(null)
  const [feedback, setFeedback] = useState<{
    text: string
    error?: boolean
  } | null>(null)
  const [uploading, setUploading] = useState(false)
  const [expandedOfficialId, setExpandedOfficialId] = useState<string | null>(
    null,
  )
  const [qaTarget, setQaTarget] = useState<ModalQuickActionTarget | null>(null)
  const [shareTarget, setShareTarget] = useState<SavedCustomScript | null>(null)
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
      customScripts,
      officialRoleActions ?? {},
      locale,
    )
  }, [qaTarget, customScripts, officialRoleActions, locale])

  const scriptGroups = useMemo(
    () => groupSavedCustomScripts(customScripts),
    [customScripts],
  )
  const bestCurrentScript = useMemo(
    () =>
      match.script.origin.kind !== 'official-library'
        ? findBestMatchingSavedScript(match.script, customScripts)
        : undefined,
    [match.script, customScripts],
  )

  if (open !== syncedOpen) {
    setSyncedOpen(open)
    if (open) {
      setPendingSwitch(null)
      setPasteOpen(false)
      setFeedback(null)
      setActiveTab(
        match.script.origin.kind === 'townsquare-json' &&
          customScripts.length > 0
          ? 'custom'
          : 'official',
      )
    }
  }

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) return
    const prevActive = document.activeElement as HTMLElement | null
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const focusTarget = closeBtnRef.current ?? panelRef.current
    focusTarget?.focus()

    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      if (e.key === 'Escape') {
        e.stopPropagation()
        onCloseRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKey)
      prevActive?.focus?.()
    }
  }, [open])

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
  const currentEditionId =
    match.script.origin.kind === 'official-library'
      ? match.script.origin.editionId
      : undefined

  async function handlePickOfficial(edition: OfficialEdition) {
    const snapshot = officialRoleLibrary.buildEditionSnapshot(edition.id, locale)
    const analysis = analyzeScriptSwitch(match, snapshot, locale)
    if (analysis.hasConflicts) {
      setPendingSwitch({ kind: 'official', edition, snapshot, analysis })
      return
    }
    await onSelectOfficial(edition.id, false)
    onClose()
  }

  async function handlePickCustom(script: SavedCustomScript) {
    const analysis = analyzeScriptSwitch(match, script.snapshot, locale)
    if (analysis.hasConflicts) {
      setPendingSwitch({
        kind: 'custom',
        script,
        snapshot: script.snapshot,
        analysis,
      })
      return
    }
    await onSelectCustom(script, false)
    onClose()
  }

  async function handleConfirmPendingSwitch() {
    if (!pendingSwitch) return
    if (pendingSwitch.kind === 'official') {
      await onSelectOfficial(pendingSwitch.edition.id, true)
    } else {
      await onSelectCustom(pendingSwitch.script, true)
    }
    setPendingSwitch(null)
    onClose()
  }

  async function handleUploadFiles(files: FileList) {
    setUploading(true)
    setFeedback(null)
    let added = 0
    let updated = 0
    const errors: string[] = []
    try {
      for (const file of Array.from(files)) {
        const text = await file.text()
        const res = await onImportCustomJson(text)
        if (!res.parse.ok) {
          errors.push(`${file.name}: ${res.parse.errors.join('；')}`)
        } else if (res.outcome === 'updated-same' || res.replaced) {
          updated += 1
        } else {
          added += 1
        }
      }
      setActiveTab('custom')
      if (errors.length > 0 && added === 0 && updated === 0) {
        setFeedback({ text: errors.join('\n'), error: true })
      } else {
        const parts: string[] = []
        if (added > 0) {
          parts.push(t('editor:scriptLibrary.batchAdded', { count: added }))
        }
        if (updated > 0) {
          parts.push(t('editor:scriptLibrary.batchUpdated', { count: updated }))
        }
        if (errors.length > 0) {
          parts.push(
            t('editor:scriptLibrary.batchErrors', { count: errors.length }),
          )
        }
        setFeedback({
          text: t('editor:scriptLibrary.batchSummary', {
            summary: parts.join(' · '),
          }),
        })
      }
    } finally {
      setUploading(false)
    }
  }

  async function handlePasteSubmit(text: string) {
    setUploading(true)
    setFeedback(null)
    try {
      const res = await onImportCustomJson(text)
      if (!res.parse.ok) {
        setFeedback({ text: res.parse.errors.join('；'), error: true })
        return
      }
      setPasteOpen(false)
      setActiveTab('custom')
      const resolvedVer =
        normalizeScriptVersion(res.script?.version) ??
        (res.script ? resolveScriptVersion(res.script.snapshot) : undefined) ??
        ''
      let feedbackText: string
      if (res.outcome === 'created-version') {
        feedbackText = t('editor:scriptLibrary.createdVersionFeedback', {
          name: res.script?.name ?? '',
          version: resolvedVer,
          added: res.diff?.added.length ?? 0,
          removed: res.diff?.removed.length ?? 0,
          modified: res.diff?.modified.length ?? 0,
          inherited: res.inheritedQuickActionCount ?? 0,
        })
      } else if (res.outcome === 'updated-same' || res.replaced) {
        feedbackText = t('editor:scriptLibrary.updatedSameFeedback', {
          name: formatScriptNameWithVersion(res.script?.name ?? '', resolvedVer),
        })
      } else {
        feedbackText = t('editor:scriptLibrary.addedNamed', {
          name: formatScriptNameWithVersion(res.script?.name ?? '', resolvedVer),
        })
      }
      setFeedback({ text: feedbackText })
    } finally {
      setUploading(false)
    }
  }

  return (
    <>
    <AnimatePresence>
      {open ? (
        <motion.div
          key="script-library-backdrop"
          data-testid="script-library-modal"
          data-motion-managed="true"
          role="presentation"
          initial={{ opacity: 0, pointerEvents: 'auto' }}
          animate={{ opacity: 1, pointerEvents: 'auto' }}
          exit={{
            opacity: 0,
            pointerEvents: 'none',
            transition: motionExitTransition(
              motionOn,
              DIALOG_MOTION_TOKENS.backdropExit,
            ),
          }}
          transition={{
            duration: motionOn ? DIALOG_MOTION_TOKENS.backdropEnter : 0,
            ease: MOTION_EASE,
          }}
          style={{ background: 'var(--overlay)' }}
          onClick={onClose}
          className="fixed inset-0 z-40 flex items-end justify-center p-2 sm:items-center sm:p-4"
        >
          <motion.div
            ref={panelRef}
            data-motion-managed="true"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            initial={motionOn ? { opacity: 0, scale: 0.975, y: 6 } : false}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={
              motionOn
                ? {
                    opacity: 0,
                    scale: 0.985,
                    y: 4,
                    transition: motionExitTransition(
                      motionOn,
                      DIALOG_MOTION_TOKENS.panelExit.center,
                    ),
                  }
                : undefined
            }
            transition={{
              duration: motionOn ? DIALOG_MOTION_TOKENS.panelEnter.center : 0,
              ease: MOTION_EASE,
            }}
            onClick={(e) => e.stopPropagation()}
            className="grimoire-sheet flex max-h-[86dvh] w-full max-w-2xl flex-col overflow-hidden shadow-lg outline-none"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] bg-[var(--bg-panel)] px-4 py-3">
              <h3 id={titleId} className="heading-card min-w-0">
                {t('editor:scriptLibrary.title')}
              </h3>
              <button
                ref={closeBtnRef}
                type="button"
                data-testid="script-library-close-btn"
                onClick={onClose}
                className="btn-ghost min-h-9 shrink-0 px-2.5 text-xs"
              >
                {t('editor:scriptLibrary.close')}
              </button>
            </div>

            {pendingSwitch ? (
              <SwitchConflictConfirmView
                targetName={
                  pendingSwitch.kind === 'official'
                    ? pendingSwitch.edition.name
                    : pendingSwitch.script.name
                }
                analysis={pendingSwitch.analysis}
                busy={busy}
                onBack={() => setPendingSwitch(null)}
                onConfirm={() => void handleConfirmPendingSwitch()}
              />
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)]/75 bg-[var(--bg-elevated)] px-4 py-2.5">
                  <LayoutGroup id="script-library-modal-tabs">
                    <div
                      role="tablist"
                      aria-label={t('editor:scriptLibrary.categoryAria')}
                      className="inline-flex rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-0.5 text-xs"
                    >
                      {(
                        [
                          [
                            'official',
                            t('editor:scriptLibrary.officialTab', {
                              count: editions.length,
                            }),
                          ],
                          [
                            'custom',
                            t('editor:scriptLibrary.customTab', {
                              count: customScripts.length,
                            }),
                          ],
                        ] as const
                      ).map(([id, label]) => {
                        const active = activeTab === id
                        return (
                          <button
                            key={id}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            data-testid={`script-library-tab-${id}`}
                            onClick={() => setActiveTab(id)}
                            className={`relative px-3 py-1 transition-colors touch-manipulation ${
                              active
                                ? 'font-semibold text-[var(--ink)]'
                                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                            }`}
                          >
                            {active ? (
                              <motion.span
                                layoutId="script-library-modal-pill"
                                layoutDependency={activeTab}
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/55 bg-[var(--bg-elevated)]"
                                transition={motionSpring(
                                  motionOn,
                                  MOTION_SPRINGS.smooth,
                                )}
                              />
                            ) : null}
                            <span className="relative z-10">{label}</span>
                          </button>
                        )
                      })}
                    </div>
                  </LayoutGroup>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy || uploading}
                      data-testid="script-library-upload-btn"
                      onClick={() => fileInputRef.current?.click()}
                      className="btn-secondary min-h-8 px-2.5 text-xs"
                    >
                      {uploading
                        ? t('editor:scriptLibrary.uploading')
                        : t('editor:scriptLibrary.addScriptBtn')}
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
                          void handleUploadFiles(files)
                        }
                        e.target.value = ''
                      }}
                    />
                    <button
                      type="button"
                      disabled={busy || uploading}
                      data-testid="script-library-paste-toggle"
                      onClick={() => setPasteOpen((v) => !v)}
                      className="btn-ghost min-h-8 border border-[var(--line)]/75 px-2.5 text-xs"
                    >
                      {pasteOpen
                        ? t('editor:scriptLibrary.collapsePaste')
                        : t('editor:scriptLibrary.pasteJson')}
                    </button>
                  </div>
                </div>

                <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
                  {feedback ? (
                    <p
                      role="status"
                      className={`rounded-[2px] border px-3 py-2 text-xs whitespace-pre-wrap ${
                        feedback.error
                          ? 'border-[var(--danger)]/35 bg-[#F4E6E3] text-[var(--danger)]'
                          : 'border-[var(--brass)]/45 bg-[var(--bg-panel)] text-[var(--ink)]'
                      }`}
                    >
                      {feedback.text}
                    </p>
                  ) : null}

                  {pasteOpen ? (
                    <ScriptPasteBox
                      busy={busy || uploading}
                      onSubmitJson={handlePasteSubmit}
                      onCancel={() => setPasteOpen(false)}
                    />
                  ) : null}

                  {activeTab === 'official' ? (
                    <div className="space-y-5">
                      <section className="space-y-2.5">
                        <CopperplateSectionHeading
                          title={t('editor:scriptLibrary.officialStandardSection')}
                          meta={`${standardEditions.length}`}
                        />
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          {standardEditions.map((ed) => (
                            <OfficialEditionCard
                              key={ed.id}
                              edition={ed}
                              isCurrent={currentEditionId === ed.id}
                              disabled={busy}
                              expanded={expandedOfficialId === ed.id}
                              roleActionsMap={officialRoleActions?.[ed.id]}
                              onToggleExpand={
                                onUpdateOfficialRoleActions
                                  ? () =>
                                      setExpandedOfficialId((cur) =>
                                        cur === ed.id ? null : ed.id,
                                      )
                                  : undefined
                              }
                              onConfigureRole={
                                onUpdateOfficialRoleActions
                                  ? (allRoles, role) =>
                                      setQaTarget({
                                        kind: 'official',
                                        edition: ed,
                                        allRoles,
                                        role,
                                      })
                                  : undefined
                              }
                              onConfigureGlobal={
                                onUpdateOfficialRoleActions
                                  ? (allRoles) =>
                                      setQaTarget({
                                        kind: 'official',
                                        edition: ed,
                                        allRoles,
                                        role: null,
                                        isScriptGlobal: true,
                                      })
                                  : undefined
                              }
                              onConfigureGroups={
                                onUpdateOfficialRoleActions
                                  ? (allRoles) =>
                                      setQaTarget({
                                        kind: 'official',
                                        edition: ed,
                                        allRoles,
                                        role: null,
                                        groupScopeKey: STORYTELLER_QUICK_ACTION_KEY,
                                      })
                                  : undefined
                              }
                              onImportSnippet={
                                onImportOfficialRoleActionsMap
                                  ? (incoming, mode) =>
                                      onImportOfficialRoleActionsMap(
                                        ed.id,
                                        incoming,
                                        mode,
                                      )
                                  : undefined
                              }
                              onPick={(item) => void handlePickOfficial(item)}
                            />
                          ))}
                        </div>
                      </section>

                      <section className="space-y-2.5">
                        <CopperplateSectionHeading
                          title={t('editor:scriptLibrary.officialTeensySection')}
                          meta={`${teensyEditions.length}`}
                        />
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          {teensyEditions.map((ed) => (
                            <OfficialEditionCard
                              key={ed.id}
                              edition={ed}
                              isCurrent={currentEditionId === ed.id}
                              disabled={busy}
                              expanded={expandedOfficialId === ed.id}
                              roleActionsMap={officialRoleActions?.[ed.id]}
                              onToggleExpand={
                                onUpdateOfficialRoleActions
                                  ? () =>
                                      setExpandedOfficialId((cur) =>
                                        cur === ed.id ? null : ed.id,
                                      )
                                  : undefined
                              }
                              onConfigureRole={
                                onUpdateOfficialRoleActions
                                  ? (allRoles, role) =>
                                      setQaTarget({
                                        kind: 'official',
                                        edition: ed,
                                        allRoles,
                                        role,
                                      })
                                  : undefined
                              }
                              onConfigureGlobal={
                                onUpdateOfficialRoleActions
                                  ? (allRoles) =>
                                      setQaTarget({
                                        kind: 'official',
                                        edition: ed,
                                        allRoles,
                                        role: null,
                                        isScriptGlobal: true,
                                      })
                                  : undefined
                              }
                              onConfigureGroups={
                                onUpdateOfficialRoleActions
                                  ? (allRoles) =>
                                      setQaTarget({
                                        kind: 'official',
                                        edition: ed,
                                        allRoles,
                                        role: null,
                                        groupScopeKey: STORYTELLER_QUICK_ACTION_KEY,
                                      })
                                  : undefined
                              }
                              onImportSnippet={
                                onImportOfficialRoleActionsMap
                                  ? (incoming, mode) =>
                                      onImportOfficialRoleActionsMap(
                                        ed.id,
                                        incoming,
                                        mode,
                                      )
                                  : undefined
                              }
                              onPick={(item) => void handlePickOfficial(item)}
                            />
                          ))}
                        </div>
                      </section>

                      {collectionEditions.length > 0 ? (
                        <section className="space-y-2.5">
                          <CopperplateSectionHeading
                            title={t('editor:scriptLibrary.officialCollectionSection')}
                            meta={`${collectionEditions[0]?.roleIds.length ?? 0}`}
                          />
                          <div className="grid grid-cols-1 gap-3">
                            {collectionEditions.map((ed) => (
                              <OfficialEditionCard
                                key={ed.id}
                                edition={ed}
                                isCurrent={currentEditionId === ed.id}
                                disabled={busy}
                                expanded={expandedOfficialId === ed.id}
                                roleActionsMap={officialRoleActions?.[ed.id]}
                                onToggleExpand={
                                  onUpdateOfficialRoleActions
                                    ? () =>
                                        setExpandedOfficialId((cur) =>
                                          cur === ed.id ? null : ed.id,
                                        )
                                    : undefined
                                }
                                onConfigureRole={
                                  onUpdateOfficialRoleActions
                                    ? (allRoles, role) =>
                                        setQaTarget({
                                          kind: 'official',
                                          edition: ed,
                                          allRoles,
                                          role,
                                        })
                                    : undefined
                                }
                                onConfigureGlobal={
                                  onUpdateOfficialRoleActions
                                    ? (allRoles) =>
                                        setQaTarget({
                                          kind: 'official',
                                          edition: ed,
                                          allRoles,
                                          role: null,
                                          isScriptGlobal: true,
                                        })
                                    : undefined
                                }
                                onConfigureGroups={
                                  onUpdateOfficialRoleActions
                                    ? (allRoles) =>
                                        setQaTarget({
                                          kind: 'official',
                                          edition: ed,
                                          allRoles,
                                          role: null,
                                          groupScopeKey: STORYTELLER_QUICK_ACTION_KEY,
                                        })
                                    : undefined
                                }
                                onImportSnippet={
                                  onImportOfficialRoleActionsMap
                                    ? (incoming, mode) =>
                                        onImportOfficialRoleActionsMap(
                                          ed.id,
                                          incoming,
                                          mode,
                                        )
                                    : undefined
                                }
                                onPick={(item) => void handlePickOfficial(item)}
                              />
                            ))}
                          </div>
                        </section>
                      ) : null}
                    </div>
                  ) : customScripts.length === 0 ? (
                    <div className="rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-panel)] px-4 py-8 text-center">
                      <DraftingEmptyEmblem
                        variant="scroll"
                        className="mx-auto mb-2 size-9 opacity-75"
                      />
                      <p className="font-manuscript text-sm text-[var(--ink)]">
                        {t('editor:scriptLibrary.emptyCustom')}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <CopperplateSectionHeading
                        title={t('editor:scriptLibrary.customTab', {
                          count: customScripts.length,
                        })}
                        meta={`${scriptGroups.length}`}
                      />
                      {scriptGroups.map((group) => (
                        <CustomScriptGroupSection
                          key={group.nameKey}
                          group={group}
                          currentScriptId={bestCurrentScript?.id}
                          disabled={busy}
                          onPick={(item) => void handlePickCustom(item)}
                          onTogglePin={(id) => void onTogglePin(id)}
                          onRename={(id, nextName) =>
                            void onRenameCustom(id, nextName)
                          }
                          onUpdateMetadata={
                            onUpdateCustomMetadata
                              ? (id, patch) =>
                                  void onUpdateCustomMetadata(id, patch)
                              : undefined
                          }
                          onSetPrimary={
                            onSetPrimaryCustomVersion
                              ? (id) => void onSetPrimaryCustomVersion(id)
                              : undefined
                          }
                          onConfigureRole={
                            onUpdateCustomRoleActions
                              ? (targetScript, role) =>
                                  setQaTarget({
                                    kind: 'custom',
                                    script: targetScript,
                                    role,
                                  })
                              : undefined
                          }
                          onConfigureGlobal={
                            onUpdateCustomRoleActions
                              ? (targetScript) =>
                                  setQaTarget({
                                    kind: 'custom',
                                    script: targetScript,
                                    role: null,
                                    isScriptGlobal: true,
                                  })
                              : undefined
                          }
                          onConfigureGroups={
                            onUpdateCustomRoleActions
                              ? (targetScript) =>
                                  setQaTarget({
                                    kind: 'custom',
                                    script: targetScript,
                                    role: null,
                                    groupScopeKey: STORYTELLER_QUICK_ACTION_KEY,
                                  })
                              : undefined
                          }
                          onImportSnippet={onImportCustomRoleActionsMap}
                          onShare={
                            syncEnabled
                              ? (targetScript) => setShareTarget(targetScript)
                              : undefined
                          }
                          onDelete={(id) => void onDeleteCustom(id)}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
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
                  ? customScripts.find((s) => s.id === qaTarget.script.id)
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
                  ? customScripts.find((s) => s.id === qaTarget.script.id)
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
    <ShareItemModal
      open={syncEnabled && shareTarget !== null}
      onClose={() => setShareTarget(null)}
      kind="script"
      clientId={shareTarget?.id ?? ''}
      itemTitle={shareTarget?.name ?? ''}
      script={shareTarget ?? undefined}
    />
  </>
  )
}
