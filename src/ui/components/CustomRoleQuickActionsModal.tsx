import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, useIsPresent } from 'motion/react'
import type {
  CustomQuickActionStatusEffect,
  CustomQuickActionStep,
  CustomQuickActionTiming,
  CustomRoleQuickAction,
  RoleDef,
} from '@/domain'
import {
  cloneCustomQuickAction,
  cloneQuickActionsWithFreshIds,
  collectEditorSlotsBeforeStep,
  getCustomQuickActionPresets,
  isGroupQuickActionKey,
  MAX_CUSTOM_QUICK_ACTION_STEPS,
  normalizeQuickActionSteps,
  parseGroupQuickActionKey,
  renderCustomQuickActionPipeline,
  sanitizeQuickActionSteps,
  STORYTELLER_QUICK_ACTION_KEY,
  summarizeCustomQuickActionSteps,
  type CrossScriptQuickActionSource,
  type CustomQuickActionPreset,
} from '@/lib/customRoleQuickActions'
import {
  getGroupEntityLabel,
  isFactionGroupId,
  type GroupEntityTone,
} from '@/lib/groupHighlight'
import { localizeRoleName } from '@/lib/roleLocalization'
import { useLocale } from '../hooks/useLocale'
import { toneClass } from '../lib/recordComposerMachine'
import { EventLogText } from './EventLogText'
import { StepEditorCard } from './customQuickActions/StepEditorCard'
import { GrimoireDialogSurface } from './motion/GrimoireDialog'
import { RoleIcon } from './RoleIcon'

export interface GroupScopeOption {
  key: string
  label: string
  tone: GroupEntityTone
}

export interface CustomRoleQuickActionsModalProps {
  open: boolean
  scriptName: string
  role: RoleDef | null
  allScriptRoles: readonly RoleDef[]
  actions: readonly CustomRoleQuickAction[]
  isScriptGlobal?: boolean
  groupScopeKey?: string | null
  groupScopeOptions?: readonly GroupScopeOption[]
  groupScopeCounts?: Readonly<Record<string, number>>
  onChangeGroupScopeKey?: (nextKey: string) => void
  initialDraft?: { label?: string; template?: string } | null
  crossScriptSources?: readonly CrossScriptQuickActionSource[]
  saving?: boolean
  onClose: () => void
  onSave: (actions: CustomRoleQuickAction[]) => Promise<void> | void
}

const TIMING_OPTIONS: readonly CustomQuickActionTiming[] = [
  'any',
  'first-night',
  'other-nights',
  'day',
]

function makeStepId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `st-${crypto.randomUUID().slice(0, 6)}`
  }
  return `st-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`
}

function makeInitialStep(isScriptGlobal: boolean, template?: string): CustomQuickActionStep {
  return {
    kind: 'template',
    id: makeStepId(),
    template: template ?? (isScriptGlobal ? '' : '{actor}'),
  }
}

function makeActionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `qa-${crypto.randomUUID().slice(0, 8)}`
  }
  return `qa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

function ModalBody({
  scriptName,
  role,
  allScriptRoles,
  actions,
  isScriptGlobal = false,
  groupScopeKey = null,
  groupScopeOptions,
  groupScopeCounts,
  onChangeGroupScopeKey,
  initialDraft = null,
  crossScriptSources = [],
  saving = false,
  onClose,
  onSave,
}: Omit<CustomRoleQuickActionsModalProps, 'open'>) {
  const { locale, t } = useLocale()
  const isPresent = useIsPresent()
  const closeRef = useRef<HTMLButtonElement>(null)
  const labelRef = useRef<HTMLInputElement>(null)
  const isGroupMode = Boolean(groupScopeKey && isGroupQuickActionKey(groupScopeKey))
  const parsedGroupScope = isGroupMode && groupScopeKey
    ? parseGroupQuickActionKey(groupScopeKey)
    : null
  const hideActorStatusTarget =
    isScriptGlobal || groupScopeKey === STORYTELLER_QUICK_ACTION_KEY
  const activeScopeKey = isGroupMode
    ? (groupScopeKey ?? '')
    : (role?.id ?? '__script__')
  const [prevScopeKey, setPrevScopeKey] = useState(activeScopeKey)
  const [items, setItems] = useState<CustomRoleQuickAction[]>(() =>
    actions.map((item) => cloneCustomQuickAction(item)),
  )
  const [editingId, setEditingId] = useState<string | null>(null)
  const [label, setLabel] = useState(() => initialDraft?.label ?? '')
  const [steps, setSteps] = useState<CustomQuickActionStep[]>(() => [
    makeInitialStep(isScriptGlobal, initialDraft?.template),
  ])
  const [timing, setTiming] = useState<CustomQuickActionTiming>('any')
  const [oncePerGame, setOncePerGame] = useState(false)
  const [showPresets, setShowPresets] = useState(false)
  const [showCrossImport, setShowCrossImport] = useState(false)
  const [localSaving, setLocalSaving] = useState(false)

  if (prevScopeKey !== activeScopeKey) {
    setPrevScopeKey(activeScopeKey)
    setItems(actions.map((item) => cloneCustomQuickAction(item)))
    setEditingId(null)
    setLabel('')
    setSteps([makeInitialStep(isScriptGlobal)])
    setTiming('any')
    setOncePerGame(false)
    setShowPresets(false)
    setShowCrossImport(false)
  }

  useEffect(() => {
    if (initialDraft?.template) {
      labelRef.current?.focus()
    } else {
      closeRef.current?.focus()
    }
  }, [initialDraft])

  useEffect(() => {
    if (!isPresent) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [isPresent, onClose])

  const localizedRole =
    isGroupMode && parsedGroupScope
      ? parsedGroupScope === 'any-player-group'
        ? t('editor:customQuickActions.allPlayerGroupsLabel')
        : getGroupEntityLabel(parsedGroupScope, locale)
      : isScriptGlobal || !role
        ? t('editor:customQuickActions.globalTitle')
        : localizeRoleName(role, locale)
  const previewActorToken = useMemo(() => {
    if (isScriptGlobal) return ''
    if (isGroupMode && parsedGroupScope) {
      if (parsedGroupScope === 'any-player-group') {
        return getGroupEntityLabel('minions', locale)
      }
      const base = getGroupEntityLabel(parsedGroupScope, locale)
      if (isFactionGroupId(parsedGroupScope)) {
        return locale === 'en'
          ? `${base} (Seat 1, Seat 2)`
          : `${base}（1号玩家、2号玩家）`
      }
      return base
    }
    return locale === 'en' ? `1 (${localizedRole})` : `1号玩家(${localizedRole})`
  }, [isScriptGlobal, isGroupMode, parsedGroupScope, locale, localizedRole])
  const presets = useMemo(
    () => getCustomQuickActionPresets(locale, isScriptGlobal, groupScopeKey),
    [locale, isScriptGlobal, groupScopeKey],
  )
  const sanitizedDraftSteps = useMemo(
    () => sanitizeQuickActionSteps(steps),
    [steps],
  )
  const draftSummaryTemplate = useMemo(() => {
    if (!sanitizedDraftSteps || sanitizedDraftSteps.length === 0) return ''
    if (
      sanitizedDraftSteps.length === 1 &&
      sanitizedDraftSteps[0]!.kind === 'template'
    ) {
      return sanitizedDraftSteps[0]!.template
    }
    return summarizeCustomQuickActionSteps(sanitizedDraftSteps)
  }, [sanitizedDraftSteps])
  const previewDraft = useMemo(() => {
    if (!sanitizedDraftSteps || sanitizedDraftSteps.length === 0) return ''
    return renderCustomQuickActionPipeline(
      { template: draftSummaryTemplate, steps: sanitizedDraftSteps },
      {
        actorToken: previewActorToken,
        roles: allScriptRoles,
        locale,
        previewMode: true,
        branchPicks: Object.fromEntries(
          sanitizedDraftSteps
            .filter((s) => s.kind === 'branch' && s.branches[0])
            .map((s) => [s.id, [s.kind === 'branch' ? s.branches[0]!.id : '']]),
        ),
      },
    )
  }, [
    sanitizedDraftSteps,
    draftSummaryTemplate,
    previewActorToken,
    locale,
    allScriptRoles,
  ])

  const canSaveForm = Boolean(
    label.trim() && sanitizedDraftSteps && sanitizedDraftSteps.length > 0,
  )
  const busy = saving || localSaving

  function resetForm() {
    setEditingId(null)
    setLabel('')
    setSteps([makeInitialStep(isScriptGlobal)])
    setTiming('any')
    setOncePerGame(false)
  }

  async function persistList(nextItems: CustomRoleQuickAction[]) {
    setItems(nextItems)
    setLocalSaving(true)
    try {
      await onSave(nextItems)
    } finally {
      setLocalSaving(false)
    }
  }

  function buildFormEntry(): CustomRoleQuickAction {
    const cleanSteps = sanitizeQuickActionSteps(steps) ?? [
      makeInitialStep(isScriptGlobal),
    ]
    const isSingleTemplate =
      cleanSteps.length === 1 && cleanSteps[0]!.kind === 'template'
    const firstStep = cleanSteps[0]!
    const singleStep =
      cleanSteps.length === 1 && firstStep.kind === 'template'
        ? firstStep
        : null
    const singleStatus = singleStep?.statusEffect
    return {
      id: editingId ?? makeActionId(),
      label: label.trim().slice(0, 80),
      template: singleStep
        ? singleStep.template.trim().slice(0, 600)
        : summarizeCustomQuickActionSteps(cleanSteps),
      ...(timing !== 'any' ? { timing } : {}),
      ...(oncePerGame ? { oncePerGame: true } : {}),
      ...(singleStatus ? { statusEffect: singleStatus } : {}),
      ...(!isSingleTemplate ? { steps: cleanSteps } : {}),
    }
  }

  function applyPreset(preset: CustomQuickActionPreset) {
    setLabel(preset.label)
    if (preset.steps && preset.steps.length > 0) {
      setSteps(
        normalizeQuickActionSteps({
          template: preset.template,
          statusEffect: preset.statusEffect,
          steps: preset.steps,
        }),
      )
    } else {
      setSteps([
        {
          kind: 'template',
          id: makeStepId(),
          template: preset.template,
          ...(preset.statusEffect ? { statusEffect: { ...preset.statusEffect } } : {}),
        },
      ])
    }
    setTiming(preset.timing ?? 'any')
    setOncePerGame(Boolean(preset.oncePerGame))
    setShowPresets(false)
  }

  async function handleCopyFromSource(source: CrossScriptQuickActionSource) {
    if (busy) return
    const existingIds = new Set(items.map((it) => it.id))
    const cloned = cloneQuickActionsWithFreshIds(source.actions, existingIds)
    await persistList([...items, ...cloned])
    setShowCrossImport(false)
  }

  function statusEffectBadgeLabel(effect: CustomQuickActionStatusEffect): string {
    const targetText =
      effect.target === 'actor'
        ? t('editor:customQuickActions.statusTargetActor')
        : t('editor:customQuickActions.statusTargetTarget')
    const kindText =
      effect.kind === 'custom'
        ? effect.customLabel ?? ''
        : t(`editor:customQuickActions.statusKinds.${effect.kind}`)
    return `${targetText} · ${kindText}`
  }

  async function handleSaveForm() {
    if (!canSaveForm || busy) return
    const entry = buildFormEntry()
    const nextItems = editingId
      ? items.map((it) => (it.id === editingId ? entry : it))
      : [...items, entry]
    await persistList(nextItems)
    resetForm()
  }

  async function handleDone() {
    if (busy) return
    if (canSaveForm) {
      const entry = buildFormEntry()
      const nextItems = editingId
        ? items.map((it) => (it.id === editingId ? entry : it))
        : [...items, entry]
      await persistList(nextItems)
    }
    onClose()
  }

  async function handleMove(index: number, delta: -1 | 1) {
    if (busy) return
    const target = index + delta
    if (target < 0 || target >= items.length) return
    const next = items.slice()
    const [moved] = next.splice(index, 1)
    if (!moved) return
    next.splice(target, 0, moved)
    await persistList(next)
  }

  async function handleDelete(id: string) {
    if (busy) return
    const next = items.filter((it) => it.id !== id)
    if (editingId === id) resetForm()
    await persistList(next)
  }

  function startEdit(item: CustomRoleQuickAction) {
    const cloned = cloneCustomQuickAction(item)
    setEditingId(cloned.id)
    setLabel(cloned.label)
    setSteps(normalizeQuickActionSteps(cloned))
    setTiming(cloned.timing ?? 'any')
    setOncePerGame(Boolean(cloned.oncePerGame))
  }

  function timingLabel(val: CustomQuickActionTiming): string {
    switch (val) {
      case 'first-night':
        return t('editor:customQuickActions.timingFirstNight')
      case 'other-nights':
        return t('editor:customQuickActions.timingOtherNights')
      case 'day':
        return t('editor:customQuickActions.timingDay')
      default:
        return t('editor:customQuickActions.timingAny')
    }
  }

  return (
    <GrimoireDialogSurface
      variant="center"
      zIndexClass="z-[60]"
      backdropTestId="custom-qa-backdrop"
      testId="custom-qa-modal"
      ariaLabel={
        isGroupMode
          ? t('editor:customQuickActions.groupTitle', { name: localizedRole })
          : isScriptGlobal
            ? t('editor:customQuickActions.globalTitle')
            : t('editor:customQuickActions.title', { role: localizedRole })
      }
      onBackdropClick={() => {
        if (!busy) onClose()
      }}
      panelClassName="grimoire-sheet flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden shadow-lg outline-none"
    >
      <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] bg-[var(--bg-panel)] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {isScriptGlobal || isGroupMode || !role ? (
            <span
              aria-hidden
              className="flex size-7 shrink-0 items-center justify-center rounded-full border border-[var(--brass)] bg-[var(--bg-elevated)] text-xs text-[var(--brass)]"
            >
              ✦
            </span>
          ) : (
            <RoleIcon role={role} size={28} />
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="heading-card truncate">
                {isGroupMode
                  ? t('editor:customQuickActions.groupTitle', { name: localizedRole })
                  : isScriptGlobal
                    ? t('editor:customQuickActions.globalTitle')
                    : t('editor:customQuickActions.title', { role: localizedRole })}
              </h3>
              <span className="rounded-[2px] border border-[var(--brass)]/50 bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[#7A5B22]">
                {scriptName}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
              {isGroupMode
                ? t('editor:customQuickActions.groupSubtitle')
                : isScriptGlobal
                  ? t('editor:customQuickActions.globalSubtitle')
                  : t('editor:customQuickActions.subtitle')}
            </p>
          </div>
        </div>
        <button
          ref={closeRef}
          type="button"
          data-testid="custom-qa-close-btn"
          disabled={busy}
          onClick={onClose}
          className="btn-ghost min-h-8 shrink-0 px-2.5 text-xs"
        >
          {t('common:actions.close')}
        </button>
      </div>

      <div className="flex-1 space-y-3.5 overflow-y-auto overscroll-contain p-4">
        {groupScopeOptions && groupScopeOptions.length > 1 && onChangeGroupScopeKey ? (
          <div
            data-testid="custom-qa-scope-switcher"
            className="flex flex-wrap items-center gap-1.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/75 p-2"
          >
            <span className="mr-0.5 text-[11px] text-[var(--ink-muted)]">
              {t('editor:customQuickActions.scopeSwitchLabel')}
            </span>
            {groupScopeOptions.map((opt) => {
              const active = opt.key === groupScopeKey
              const optCount = groupScopeCounts?.[opt.key] ?? 0
              return (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={active}
                  disabled={busy}
                  data-testid={`custom-qa-scope-${opt.key}`}
                  onClick={() => onChangeGroupScopeKey(opt.key)}
                  className={`inline-flex min-h-7 items-center gap-1 rounded-[2px] border px-2 py-0.5 text-[11px] font-medium transition-colors touch-manipulation ${toneClass(opt.tone)} ${
                    active
                      ? 'border-[var(--brass)] bg-[var(--bg-elevated)]'
                      : 'border-[var(--line)] bg-[var(--bg-panel)] hover:border-[var(--brass)]/65'
                  }`}
                >
                  <span>{opt.label}</span>
                  {optCount > 0 ? (
                    <span className="text-[10px] text-[var(--ink-muted)] tabular-nums">
                      {optCount}
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        ) : null}
        {!isScriptGlobal && !isGroupMode && role?.ability ? (
          <p className="rounded-[2px] border border-[var(--line)]/75 bg-[var(--bg-panel)]/65 px-2.5 py-2 text-[11px] leading-relaxed text-[var(--ink-muted)]">
            {role.ability}
          </p>
        ) : null}

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-[var(--ink)]">
              {t('editor:customQuickActions.listTitle', { count: items.length })}
            </h4>
            {crossScriptSources.length > 0 ? (
              <button
                type="button"
                data-testid="custom-qa-cross-import-toggle"
                onClick={() => setShowCrossImport((prev) => !prev)}
                className="btn-ghost min-h-7 px-2 text-[11px] text-[var(--crystal)]"
              >
                {t('editor:customQuickActions.crossImportBtn', {
                  count: crossScriptSources.length,
                })}
              </button>
            ) : null}
          </div>

          {showCrossImport && crossScriptSources.length > 0 ? (
            <div
              data-testid="custom-qa-cross-import-panel"
              className="space-y-1.5 rounded-[2px] border border-[var(--crystal)]/35 bg-[var(--bg-panel)] px-3 py-2 text-xs"
            >
              <p className="text-[11px] text-[var(--ink-muted)]">
                {t('editor:customQuickActions.crossImportHint')}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {crossScriptSources.map((src) => (
                  <button
                    key={src.scopeKey}
                    type="button"
                    disabled={busy}
                    data-testid={`custom-qa-cross-import-${src.scopeKey}`}
                    onClick={() => void handleCopyFromSource(src)}
                    className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] text-[var(--ink)] transition-colors hover:border-[var(--crystal)]"
                  >
                    {src.scriptName} ({src.actions.length})
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {items.length === 0 ? (
            <p className="rounded-[2px] border border-dashed border-[var(--line)] px-3 py-3 text-center text-xs text-[var(--ink-muted)]">
              {t('editor:customQuickActions.emptyList')}
            </p>
          ) : (
            <ul className="space-y-1.5">
              {items.map((item, idx) => (
                <li
                  key={item.id}
                  data-testid={`custom-qa-item-${idx}`}
                  className={`rounded-[2px] border px-3 py-2 text-xs ${
                    editingId === item.id
                      ? 'border-[var(--brass)] bg-[var(--bg-panel)]'
                      : 'border-[var(--line)] bg-[var(--bg-elevated)]'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-[var(--ink)]">
                          {item.label}
                        </span>
                        {item.timing && item.timing !== 'any' ? (
                          <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)]">
                            {timingLabel(item.timing)}
                          </span>
                        ) : null}
                        {item.oncePerGame ? (
                          <span className="rounded-[2px] border border-[var(--accent-soft)]/45 bg-[var(--bg-deep)]/60 px-1.5 py-0.5 text-[10px] text-[var(--accent-soft)]">
                            {t('editor:customQuickActions.onceBadge')}
                          </span>
                        ) : null}
                        {item.steps && item.steps.length > 1 ? (
                          <span className="rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-panel)] px-1.5 py-0.5 text-[10px] text-[var(--brass)]">
                            {t('editor:customQuickActions.multiStepBadge', {
                              count: item.steps.length,
                            })}
                          </span>
                        ) : null}
                        {item.steps?.some((s) => s.kind === 'branch') ? (
                          <span className="rounded-[2px] border border-[var(--crystal)]/40 bg-[var(--bg-panel)] px-1.5 py-0.5 text-[10px] text-[var(--crystal)]">
                            {t('editor:customQuickActions.branchBadge')}
                          </span>
                        ) : null}
                        {item.statusEffect ? (
                          <span className="rounded-[2px] border border-[var(--crystal)]/40 bg-[var(--bg-panel)] px-1.5 py-0.5 text-[10px] text-[var(--crystal)]">
                            → {statusEffectBadgeLabel(item.statusEffect)}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-1 break-all text-[11px] text-[var(--ink-muted)]">
                        <EventLogText text={item.template} roles={allScriptRoles} players={[]} />
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={busy || idx === 0}
                        aria-label={t('editor:customQuickActions.moveUp')}
                        onClick={() => void handleMove(idx, -1)}
                        className="btn-ghost min-h-7 px-1.5 text-[11px] disabled:opacity-35"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        disabled={busy || idx === items.length - 1}
                        aria-label={t('editor:customQuickActions.moveDown')}
                        onClick={() => void handleMove(idx, 1)}
                        className="btn-ghost min-h-7 px-1.5 text-[11px] disabled:opacity-35"
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        data-testid={`custom-qa-edit-${idx}`}
                        onClick={() => startEdit(item)}
                        className="btn-ghost min-h-7 px-2 text-[11px]"
                      >
                        {t('common:actions.edit')}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        data-testid={`custom-qa-delete-${idx}`}
                        onClick={() => void handleDelete(item.id)}
                        className="btn-ghost-danger min-h-7 px-2 text-[11px] text-[var(--danger)]"
                      >
                        {t('common:actions.delete')}
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/75 p-3">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-[var(--ink)]">
              {editingId
                ? t('editor:customQuickActions.formEditTitle')
                : t('editor:customQuickActions.formAddTitle')}
            </h4>
            <div className="flex items-center gap-1.5">
              {!editingId ? (
                <button
                  type="button"
                  data-testid="custom-qa-presets-toggle"
                  onClick={() => setShowPresets((prev) => !prev)}
                  className="btn-ghost min-h-7 px-2 text-[11px] text-[var(--ink-muted)]"
                >
                  {t('editor:customQuickActions.presetsToggle')}
                </button>
              ) : null}
              {editingId ? (
                <button
                  type="button"
                  onClick={resetForm}
                  className="btn-ghost min-h-7 px-2 text-[11px]"
                >
                  {t('editor:customQuickActions.cancelEdit')}
                </button>
              ) : null}
            </div>
          </div>

          {showPresets && !editingId ? (
            <div
              data-testid="custom-qa-presets-bar"
              className="mb-2.5 flex flex-wrap gap-1.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] p-2"
            >
              {presets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`custom-qa-preset-${preset.id}`}
                  onClick={() => applyPreset(preset)}
                  className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-0.5 text-[11px] text-[var(--ink)] transition-colors hover:border-[var(--brass)]"
                >
                  {preset.name}
                </button>
              ))}
            </div>
          ) : null}

          <div className="space-y-2.5">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--ink-muted)]">
                {t('editor:customQuickActions.labelField')}
              </label>
              <input
                ref={labelRef}
                type="text"
                maxLength={80}
                data-testid="custom-qa-label-input"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={t('editor:customQuickActions.labelPlaceholder')}
                className="min-h-9 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
              />
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <label className="text-[11px] font-medium text-[var(--ink-muted)]">
                  {steps.length > 1
                    ? t('editor:customQuickActions.stepsTitle', {
                        count: steps.length,
                        max: MAX_CUSTOM_QUICK_ACTION_STEPS,
                      })
                    : t('editor:customQuickActions.templateField')}
                </label>
                <span className="text-[10px] text-[var(--ink-muted)]">
                  {t('editor:customQuickActions.colorHint')}
                </span>
              </div>
              <div className="space-y-2">
                {steps.map((step, idx) => (
                  <StepEditorCard
                    key={step.id}
                    step={step}
                    index={idx}
                    totalSteps={steps.length}
                    priorSlots={collectEditorSlotsBeforeStep(steps, idx, locale)}
                    allScriptRoles={allScriptRoles}
                    isScriptGlobal={isScriptGlobal}
                    hideActorStatusTarget={hideActorStatusTarget}
                    onChange={(nextStep) =>
                      setSteps((prev) =>
                        prev.map((it) => (it.id === step.id ? nextStep : it)),
                      )
                    }
                    onMove={(delta) =>
                      setSteps((prev) => {
                        const target = idx + delta
                        if (target < 0 || target >= prev.length) return prev
                        const copy = prev.slice()
                        const [moved] = copy.splice(idx, 1)
                        if (!moved) return prev
                        copy.splice(target, 0, moved)
                        return copy
                      })
                    }
                    onRemove={() =>
                      setSteps((prev) =>
                        prev.length <= 1 ? prev : prev.filter((it) => it.id !== step.id),
                      )
                    }
                  />
                ))}
              </div>
              {steps.length < MAX_CUSTOM_QUICK_ACTION_STEPS ? (
                <button
                  type="button"
                  data-testid="custom-qa-add-step-btn"
                  onClick={() =>
                    setSteps((prev) => [
                      ...prev,
                      { kind: 'template', id: makeStepId(), template: '' },
                    ])
                  }
                  className="btn-secondary min-h-8 px-3 text-[11px]"
                >
                  {t('editor:customQuickActions.addStepBtn')}
                </button>
              ) : null}
              <p className="text-[10px] leading-relaxed text-[var(--ink-muted)]">
                {t('editor:customQuickActions.syntaxTip')}
              </p>
            </div>

            {previewDraft ? (
              <div
                data-testid="custom-qa-live-preview"
                className="rounded-[2px] border border-[var(--line)]/75 bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11px]"
              >
                <span className="mr-1.5 text-[var(--ink-muted)]">
                  {t('editor:customQuickActions.previewLabel')}
                </span>
                <EventLogText text={previewDraft} roles={allScriptRoles} players={[]} />
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[11px] text-[var(--ink-muted)]">
                  {t('editor:customQuickActions.timingLabel')}
                </span>
                {TIMING_OPTIONS.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    aria-pressed={timing === opt}
                    onClick={() => setTiming(opt)}
                    className={`rounded-[2px] border px-2 py-0.5 text-[11px] transition-colors ${
                      timing === opt
                        ? 'border-[var(--brass)] bg-[var(--bg-elevated)] font-medium text-[var(--ink)]'
                        : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)]'
                    }`}
                  >
                    {timingLabel(opt)}
                  </button>
                ))}
              </div>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--ink)]">
                <input
                  type="checkbox"
                  data-testid="custom-qa-once-checkbox"
                  checked={oncePerGame}
                  onChange={(e) => setOncePerGame(e.target.checked)}
                />
                <span>{t('editor:customQuickActions.oncePerGameLabel')}</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={!canSaveForm || busy}
                data-testid="custom-qa-save-btn"
                onClick={() => void handleSaveForm()}
                className="btn-secondary min-h-8 px-3 text-xs font-medium"
              >
                {editingId
                  ? t('editor:customQuickActions.updateItemBtn')
                  : t('editor:customQuickActions.addItemBtn')}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-[var(--line)] bg-[var(--bg-panel)] px-4 py-2.5">
        <span className="text-[11px] text-[var(--ink-muted)]">
          {t('editor:customQuickActions.scopeNote')}
        </span>
        <button
          type="button"
          disabled={busy}
          data-testid="custom-qa-done-btn"
          onClick={() => void handleDone()}
          className="btn-primary min-h-8 px-3.5 text-xs"
        >
          {t('editor:customQuickActions.doneBtn')}
        </button>
      </div>
    </GrimoireDialogSurface>
  )
}

/**
 * Per-script & per-role modal for authoring free-template quick actions with placeholders.
 */
export function CustomRoleQuickActionsModal({
  open,
  role,
  ...rest
}: CustomRoleQuickActionsModalProps) {
  return (
    <AnimatePresence>
      {open && (role || rest.isScriptGlobal || rest.groupScopeKey) ? (
        <ModalBody
          key={`${rest.scriptName}:${rest.groupScopeKey ? 'group-mode' : role?.id ?? '__script__'}:${rest.isScriptGlobal ? 'g' : 'r'}:${rest.initialDraft?.template ?? ''}`}
          role={role}
          {...rest}
        />
      ) : null}
    </AnimatePresence>
  )
}
