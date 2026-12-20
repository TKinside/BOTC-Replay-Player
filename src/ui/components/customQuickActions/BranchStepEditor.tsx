import { useState } from 'react'
import type {
  CustomQuickActionBranchOption,
  CustomQuickActionLeafBranch,
  CustomQuickActionStatusEffect,
  CustomQuickActionStatusKind,
  CustomQuickActionStatusTarget,
  RoleDef,
} from '@/domain'
import {
  MAX_BRANCH_OPTIONS,
  type CustomTemplateSlot,
} from '@/lib/customRoleQuickActions'
import { useLocale } from '../../hooks/useLocale'
import { RoleMentionInput } from '../RoleMentionInput'

const STATUS_KIND_OPTIONS: readonly (CustomQuickActionStatusKind | 'none')[] = [
  'none',
  'poisoned',
  'drunk',
  'mad',
  'dead',
  'revived',
  'custom',
]

function makeBranchId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 6)}`
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`
}

export function CompactStatusEffectRow({
  value,
  isScriptGlobal,
  hideActorStatusTarget = false,
  onChange,
}: {
  value: CustomQuickActionStatusEffect | undefined
  isScriptGlobal: boolean
  hideActorStatusTarget?: boolean
  onChange: (next: CustomQuickActionStatusEffect | undefined) => void
}) {
  const { t } = useLocale()
  const hideActor = isScriptGlobal || hideActorStatusTarget
  const kind: CustomQuickActionStatusKind | 'none' = value?.kind ?? 'none'
  const target: CustomQuickActionStatusTarget = hideActor
    ? 'target'
    : (value?.target ?? 'target')
  const customLabel = value?.customLabel ?? ''

  return (
    <div className="space-y-1.5 border-t border-[var(--line)]/60 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[10px] text-[var(--ink-muted)]">
          {t('editor:customQuickActions.statusEffectLabel')}
        </span>
        {kind !== 'none' && !hideActor ? (
          <div className="flex items-center gap-1">
            {(['target', 'actor'] as const).map((tgt) => (
              <button
                key={tgt}
                type="button"
                aria-pressed={target === tgt}
                data-testid={`custom-qa-status-target-${tgt}`}
                onClick={() =>
                  onChange(
                    kind === 'custom'
                      ? { target: tgt, kind, customLabel }
                      : { target: tgt, kind },
                  )
                }
                className={`rounded-[2px] border px-1.5 py-0.5 text-[10px] ${
                  target === tgt
                    ? 'border-[var(--crystal)] bg-[var(--bg-elevated)] font-medium text-[var(--crystal)]'
                    : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)]'
                }`}
              >
                {tgt === 'target'
                  ? t('editor:customQuickActions.statusTargetTarget')
                  : t('editor:customQuickActions.statusTargetActor')}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-1">
        {STATUS_KIND_OPTIONS.map((opt) => (
          <button
            key={opt}
            type="button"
            aria-pressed={kind === opt}
            onClick={() => {
              if (opt === 'none') onChange(undefined)
              else if (opt === 'custom') {
                onChange({ target, kind: 'custom', customLabel })
              } else {
                onChange({ target, kind: opt })
              }
            }}
            className={`rounded-[2px] border px-2 py-0.5 text-[10px] transition-colors ${
              kind === opt
                ? 'border-[var(--crystal)] bg-[var(--bg-elevated)] font-medium text-[var(--crystal)]'
                : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)]'
            }`}
          >
            {t(`editor:customQuickActions.statusKinds.${opt}`)}
          </button>
        ))}
      </div>
      {kind === 'custom' ? (
        <input
          type="text"
          maxLength={24}
          value={customLabel}
          onChange={(e) =>
            onChange({ target, kind: 'custom', customLabel: e.target.value })
          }
          placeholder={t('editor:customQuickActions.statusCustomPlaceholder')}
          className="min-h-7 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-[11px] text-[var(--ink)] outline-none focus:border-[var(--brass)]"
        />
      ) : null}
    </div>
  )
}

function LeafBranchItemEditor({
  branch,
  allScriptRoles,
  isScriptGlobal,
  hideActorStatusTarget,
  testIdPrefix,
  onChange,
  onRemove,
}: {
  branch: CustomQuickActionLeafBranch
  allScriptRoles: readonly RoleDef[]
  isScriptGlobal: boolean
  hideActorStatusTarget?: boolean
  testIdPrefix: string
  onChange: (next: CustomQuickActionLeafBranch) => void
  onRemove: () => void
}) {
  const { t } = useLocale()
  return (
    <div className="space-y-1.5 rounded-[2px] border border-[var(--line)]/80 bg-[var(--bg-elevated)] p-2">
      <div className="flex items-start gap-1.5">
        <div className="min-w-0 flex-1">
          <RoleMentionInput
            rows={1}
            maxLength={60}
            value={branch.label}
            roles={allScriptRoles}
            players={[]}
            data-testid={`${testIdPrefix}-label`}
            onChange={(label) => onChange({ ...branch, label })}
            placeholder={t('editor:customQuickActions.branchOptionLabelPlaceholder')}
            className="min-h-8 w-full resize-none rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
          />
        </div>
        <button
          type="button"
          onClick={onRemove}
          className="btn-ghost-danger min-h-8 shrink-0 px-2 text-[11px] text-[var(--danger)]"
        >
          {t('common:actions.delete')}
        </button>
      </div>
      <RoleMentionInput
        rows={2}
        maxLength={600}
        value={branch.template ?? ''}
        roles={allScriptRoles}
        players={[]}
        data-testid={`${testIdPrefix}-template`}
        onChange={(template) => onChange({ ...branch, template })}
        placeholder={t('editor:customQuickActions.branchOptionTemplatePlaceholder')}
        className="w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
      />
      <CompactStatusEffectRow
        value={branch.statusEffect}
        isScriptGlobal={isScriptGlobal}
        hideActorStatusTarget={hideActorStatusTarget}
        onChange={(statusEffect) => onChange({ ...branch, statusEffect })}
      />
    </div>
  )
}

function PrimaryBranchCard({
  branch,
  index,
  stepIndex,
  allScriptRoles,
  isScriptGlobal,
  hideActorStatusTarget,
  priorSlots,
  onChange,
  onRemove,
}: {
  branch: CustomQuickActionBranchOption
  index: number
  stepIndex: number
  allScriptRoles: readonly RoleDef[]
  isScriptGlobal: boolean
  hideActorStatusTarget?: boolean
  priorSlots: readonly CustomTemplateSlot[]
  onChange: (next: CustomQuickActionBranchOption) => void
  onRemove: () => void
}) {
  const { t } = useLocale()
  const [subExpanded, setSubExpanded] = useState(
    Boolean(branch.subBranches && branch.subBranches.length > 0),
  )
  const subBranches = branch.subBranches ?? []
  const prefix = `custom-qa-step-${stepIndex}-branch-${index}`

  function addSubBranch() {
    if (subBranches.length >= MAX_BRANCH_OPTIONS) return
    const nextSub: CustomQuickActionLeafBranch = {
      id: makeBranchId('sb'),
      label: '',
      template: '',
    }
    setSubExpanded(true)
    onChange({ ...branch, subBranches: [...subBranches, nextSub] })
  }

  return (
    <div
      data-testid={prefix}
      className="space-y-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] p-2.5"
    >
      <div className="flex items-start gap-1.5">
        <span className="mt-1.5 inline-flex size-5 shrink-0 items-center justify-center rounded-[2px] border border-[var(--brass)]/40 bg-[var(--bg-panel)] text-[10px] font-medium text-[var(--brass)] tabular-nums">
          {index + 1}
        </span>
        <div className="min-w-0 flex-1 space-y-1.5">
          <RoleMentionInput
            rows={1}
            maxLength={60}
            value={branch.label}
            roles={allScriptRoles}
            players={[]}
            data-testid={`${prefix}-label`}
            onChange={(label) => onChange({ ...branch, label })}
            placeholder={t('editor:customQuickActions.branchOptionLabelPlaceholder')}
            className="min-h-8 w-full resize-none rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
          />
          {priorSlots.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {priorSlots.map((slot) => {
                const tok = slot.key.includes(':')
                  ? `{${slot.key.replace(':', '')}}`
                  : `{${slot.key}}`
                return (
                  <button
                    key={slot.key}
                    type="button"
                    onClick={() =>
                      onChange({ ...branch, template: `${branch.template ?? ''}${tok}` })
                    }
                    className="rounded-[2px] border border-[var(--crystal)]/40 bg-[var(--bg-panel)] px-1.5 py-0.5 text-[10px] text-[var(--crystal)]"
                  >
                    {t('editor:customQuickActions.reuseTokenPrefix')} {tok}
                  </button>
                )
              })}
            </div>
          ) : null}
          <RoleMentionInput
            rows={2}
            maxLength={600}
            value={branch.template ?? ''}
            roles={allScriptRoles}
            players={[]}
            data-testid={`${prefix}-template`}
            onChange={(template) => onChange({ ...branch, template })}
            placeholder={t('editor:customQuickActions.branchOptionTemplatePlaceholder')}
            className="w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
          />
        </div>
        <button
          type="button"
          onClick={onRemove}
          className="btn-ghost-danger min-h-8 shrink-0 px-2 text-[11px] text-[var(--danger)]"
        >
          {t('common:actions.delete')}
        </button>
      </div>

      <CompactStatusEffectRow
        value={branch.statusEffect}
        isScriptGlobal={isScriptGlobal}
        hideActorStatusTarget={hideActorStatusTarget}
        onChange={(statusEffect) => onChange({ ...branch, statusEffect })}
      />

      <div className="border-t border-dashed border-[var(--line)] pt-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            data-testid={`${prefix}-add-sub`}
            onClick={() => {
              if (!subExpanded || subBranches.length === 0) addSubBranch()
              else setSubExpanded(false)
            }}
            className="text-[11px] font-medium text-[var(--crystal)] hover:underline"
          >
            {subExpanded && subBranches.length > 0
              ? `▾ ${t('editor:customQuickActions.addSubBranchBtn')} (${subBranches.length})`
              : t('editor:customQuickActions.addSubBranchBtn')}
          </button>
          {subExpanded && subBranches.length > 0 ? (
            <label className="inline-flex cursor-pointer items-center gap-1 text-[10px] text-[var(--ink-muted)]">
              <input
                type="checkbox"
                checked={Boolean(branch.subMultiSelect)}
                onChange={(e) =>
                  onChange({ ...branch, subMultiSelect: e.target.checked })
                }
              />
              <span>{t('editor:customQuickActions.subBranchMultiSelect')}</span>
            </label>
          ) : null}
        </div>
        {subExpanded && subBranches.length > 0 ? (
          <div className="mt-2 space-y-1.5 border-l-2 border-[var(--brass)]/45 pl-2.5">
            <input
              type="text"
              maxLength={80}
              value={branch.subPrompt ?? ''}
              onChange={(e) => onChange({ ...branch, subPrompt: e.target.value })}
              placeholder={t('editor:customQuickActions.subBranchPromptPlaceholder')}
              className="min-h-7 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 text-[11px] text-[var(--ink)] outline-none focus:border-[var(--brass)]"
            />
            {subBranches.map((sb, sbIdx) => (
              <LeafBranchItemEditor
                key={sb.id}
                branch={sb}
                allScriptRoles={allScriptRoles}
                isScriptGlobal={isScriptGlobal}
                testIdPrefix={`${prefix}-sub-${sbIdx}`}
                onChange={(nextSb) =>
                  onChange({
                    ...branch,
                    subBranches: subBranches.map((it) =>
                      it.id === sb.id ? nextSb : it,
                    ),
                  })
                }
                onRemove={() =>
                  onChange({
                    ...branch,
                    subBranches: subBranches.filter((it) => it.id !== sb.id),
                  })
                }
              />
            ))}
            {subBranches.length < MAX_BRANCH_OPTIONS ? (
              <button
                type="button"
                onClick={addSubBranch}
                className="btn-secondary min-h-7 px-2.5 text-[10px]"
              >
                {t('editor:customQuickActions.addSubBranchBtn')}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}

/** Editor body for a conditional branch step (supports depth-1 and depth-2 sub-branches). */
export function BranchStepEditor({
  stepIndex,
  prompt,
  multiSelect,
  branches,
  allScriptRoles,
  isScriptGlobal,
  hideActorStatusTarget,
  priorSlots,
  onPromptChange,
  onMultiSelectChange,
  onBranchesChange,
}: {
  stepIndex: number
  prompt: string
  multiSelect: boolean
  branches: readonly CustomQuickActionBranchOption[]
  allScriptRoles: readonly RoleDef[]
  isScriptGlobal: boolean
  hideActorStatusTarget?: boolean
  priorSlots: readonly CustomTemplateSlot[]
  onPromptChange: (next: string) => void
  onMultiSelectChange: (next: boolean) => void
  onBranchesChange: (next: CustomQuickActionBranchOption[]) => void
}) {
  const { t } = useLocale()
  function addBranch() {
    if (branches.length >= MAX_BRANCH_OPTIONS) return
    onBranchesChange([
      ...branches,
      { id: makeBranchId('br'), label: '', template: '' },
    ])
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          maxLength={80}
          value={prompt}
          onChange={(e) => onPromptChange(e.target.value)}
          placeholder={t('editor:customQuickActions.branchPromptPlaceholder')}
          className="min-h-8 min-w-0 flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
        />
        <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px] text-[var(--ink)]">
          <input
            type="checkbox"
            data-testid={`custom-qa-step-${stepIndex}-multiselect`}
            checked={multiSelect}
            onChange={(e) => onMultiSelectChange(e.target.checked)}
          />
          <span>{t('editor:customQuickActions.branchMultiSelect')}</span>
        </label>
      </div>
      <div className="space-y-2">
        {branches.map((br, idx) => (
          <PrimaryBranchCard
            key={br.id}
            branch={br}
            index={idx}
            stepIndex={stepIndex}
            allScriptRoles={allScriptRoles}
            isScriptGlobal={isScriptGlobal}
            hideActorStatusTarget={hideActorStatusTarget}
            priorSlots={priorSlots}
            onChange={(nextBr) =>
              onBranchesChange(branches.map((it) => (it.id === br.id ? nextBr : it)))
            }
            onRemove={() => onBranchesChange(branches.filter((it) => it.id !== br.id))}
          />
        ))}
      </div>
      {branches.length < MAX_BRANCH_OPTIONS ? (
        <button
          type="button"
          data-testid={`custom-qa-step-${stepIndex}-add-branch`}
          onClick={addBranch}
          className="btn-secondary min-h-8 px-3 text-[11px]"
        >
          {t('editor:customQuickActions.addBranchBtn')}
        </button>
      ) : null}
    </div>
  )
}
