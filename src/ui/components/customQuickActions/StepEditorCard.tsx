import { useRef } from 'react'
import type { CustomQuickActionStep, RoleDef } from '@/domain'
import {
  getNextNumberedToken,
  parseCustomQuickActionTemplate,
  type CustomTemplateSlot,
  type CustomTemplateTokenKind,
} from '@/lib/customRoleQuickActions'
import { useLocale } from '../../hooks/useLocale'
import { getGroupEntityOptions } from '../../lib/groupRecordActions'
import { toneClass } from '../../lib/recordComposerMachine'
import { RoleMentionInput } from '../RoleMentionInput'
import {
  BranchStepEditor,
  CompactStatusEffectRow,
} from './BranchStepEditor'

const TOKEN_CHIPS: readonly {
  kind: CustomTemplateTokenKind
  zhToken: string
  enToken: string
}[] = [
  { kind: 'actor', zhToken: '{actor}', enToken: '{actor}' },
  { kind: 'target', zhToken: '{target}', enToken: '{target}' },
  { kind: 'players', zhToken: '{players}', enToken: '{players}' },
  { kind: 'group', zhToken: '{group}', enToken: '{group}' },
  { kind: 'role', zhToken: '{role}', enToken: '{role}' },
  { kind: 'choice', zhToken: '{choice:是|否}', enToken: '{choice:Yes|No}' },
  { kind: 'choices', zhToken: '{choices:选项A|选项B|选项C}', enToken: '{choices:A|B|C}' },
  { kind: 'number', zhToken: '{number}', enToken: '{number}' },
  { kind: 'text', zhToken: '{text}', enToken: '{text}' },
]

function slotKeyToToken(slot: CustomTemplateSlot): string {
  return slot.key.includes(':')
    ? `{${slot.key.replace(':', '')}}`
    : `{${slot.key}}`
}

function makeBranchSeedId(suffix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `br-${crypto.randomUUID().slice(0, 6)}-${suffix}`
  }
  return `br-${Date.now().toString(36)}-${suffix}`
}

/** Single step editor card supporting template mode (with color tinting) and 2-level branch mode. */
export function StepEditorCard({
  step,
  index,
  totalSteps,
  priorSlots,
  allScriptRoles,
  isScriptGlobal,
  hideActorStatusTarget,
  onChange,
  onMove,
  onRemove,
}: {
  step: CustomQuickActionStep
  index: number
  totalSteps: number
  priorSlots: readonly CustomTemplateSlot[]
  allScriptRoles: readonly RoleDef[]
  isScriptGlobal: boolean
  hideActorStatusTarget?: boolean
  onChange: (next: CustomQuickActionStep) => void
  onMove: (delta: -1 | 1) => void
  onRemove: () => void
}) {
  const { locale, t } = useLocale()
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const isFirst = index === 0
  const visibleTokens = TOKEN_CHIPS.filter(
    (c) => !isScriptGlobal || c.kind !== 'actor',
  )
  const parsedDraft =
    step.kind === 'template'
      ? parseCustomQuickActionTemplate(step.template, locale)
      : null
  const combinedSlots =
    parsedDraft ? [...priorSlots, ...parsedDraft.slots] : [...priorSlots]
  const nextTargetToken = getNextNumberedToken(combinedSlots, 'target')
  const nextRoleToken = getNextNumberedToken(combinedSlots, 'role')
  const nextGroupToken = getNextNumberedToken(combinedSlots, 'group')

  function insertToken(token: string) {
    if (step.kind !== 'template') return
    const el = textareaRef.current
    if (!el) {
      onChange({ ...step, template: `${step.template}${token}` })
      return
    }
    const start = el.selectionStart ?? step.template.length
    const end = el.selectionEnd ?? start
    const next = `${step.template.slice(0, start)}${token}${step.template.slice(end)}`
    onChange({ ...step, template: next })
    const nextPos = start + token.length
    window.requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(nextPos, nextPos)
    })
  }

  function switchKind(nextKind: 'template' | 'branch') {
    if (nextKind === step.kind) return
    if (nextKind === 'template') {
      onChange({
        kind: 'template',
        id: step.id,
        title: step.title,
        template: isScriptGlobal ? '' : isFirst ? '{actor}' : '',
      })
    } else {
      onChange({
        kind: 'branch',
        id: step.id,
        title: step.title,
        prompt: '',
        branches: [
          { id: makeBranchSeedId('1'), label: '', template: '' },
          { id: makeBranchSeedId('2'), label: '', template: '' },
        ],
      })
    }
  }

  return (
    <div
      data-testid={`custom-qa-step-card-${index}`}
      className="space-y-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)]/65 p-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {totalSteps > 1 ? (
            <span className="rounded-[2px] border border-[var(--brass)]/50 bg-[var(--bg-panel)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--brass)] tabular-nums">
              {t('editor:customQuickActions.stepNumberLabel', { index: index + 1 })}
            </span>
          ) : null}
          <div className="inline-flex rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-0.5 text-[10px]">
            {(['template', 'branch'] as const).map((k) => (
              <button
                key={k}
                type="button"
                data-testid={`custom-qa-step-${index}-kind-${k}`}
                onClick={() => switchKind(k)}
                className={`rounded-[2px] px-2 py-0.5 transition-colors ${
                  step.kind === k
                    ? 'bg-[var(--bg-elevated)] font-semibold text-[var(--accent)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {k === 'template'
                  ? t('editor:customQuickActions.stepKindTemplate')
                  : t('editor:customQuickActions.stepKindBranch')}
              </button>
            ))}
          </div>
        </div>
        {totalSteps > 1 ? (
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={index === 0}
              onClick={() => onMove(-1)}
              className="btn-ghost min-h-6 px-1.5 text-[11px] disabled:opacity-35"
              aria-label={t('editor:customQuickActions.moveUp')}
            >
              ↑
            </button>
            <button
              type="button"
              disabled={index === totalSteps - 1}
              onClick={() => onMove(1)}
              className="btn-ghost min-h-6 px-1.5 text-[11px] disabled:opacity-35"
              aria-label={t('editor:customQuickActions.moveDown')}
            >
              ↓
            </button>
            <button
              type="button"
              onClick={onRemove}
              className="btn-ghost-danger min-h-6 px-1.5 text-[11px] text-[var(--danger)]"
            >
              {t('common:actions.delete')}
            </button>
          </div>
        ) : null}
      </div>

      {totalSteps > 1 ? (
        <input
          type="text"
          maxLength={40}
          value={step.title ?? ''}
          onChange={(e) => onChange({ ...step, title: e.target.value })}
          placeholder={t('editor:customQuickActions.stepTitlePlaceholder')}
          className="min-h-7 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 text-[11px] text-[var(--ink)] outline-none focus:border-[var(--brass)]"
        />
      ) : null}

      {step.kind === 'template' ? (
        <div className="space-y-1.5">
          {priorSlots.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {priorSlots.map((slot) => {
                const tok = slotKeyToToken(slot)
                return (
                  <button
                    key={slot.key}
                    type="button"
                    onClick={() => insertToken(tok)}
                    className="rounded-[2px] border border-[var(--crystal)]/40 bg-[var(--bg-panel)] px-2 py-0.5 text-[10px] text-[var(--crystal)] hover:border-[var(--crystal)]"
                  >
                    {t('editor:customQuickActions.reuseTokenPrefix')} {tok}
                  </button>
                )
              })}
              {nextTargetToken !== '{target}' ? (
                <button
                  type="button"
                  onClick={() => insertToken(nextTargetToken)}
                  className="rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-panel)] px-2 py-0.5 text-[10px] text-[var(--ink)] hover:border-[var(--brass)]"
                >
                  + {t('editor:customQuickActions.newTargetToken', { token: nextTargetToken })}
                </button>
              ) : null}
              {nextRoleToken !== '{role}' ? (
                <button
                  type="button"
                  onClick={() => insertToken(nextRoleToken)}
                  className="rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-panel)] px-2 py-0.5 text-[10px] text-[var(--ink)] hover:border-[var(--brass)]"
                >
                  + {t('editor:customQuickActions.newRoleToken', { token: nextRoleToken })}
                </button>
              ) : null}
              {nextGroupToken !== '{group}' ? (
                <button
                  type="button"
                  onClick={() => insertToken(nextGroupToken)}
                  className="rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-panel)] px-2 py-0.5 text-[10px] text-[var(--ink)] hover:border-[var(--brass)]"
                >
                  + {t('editor:customQuickActions.newGroupToken', { token: nextGroupToken })}
                </button>
              ) : null}
            </div>
          ) : null}
          <div className="flex flex-wrap gap-1">
            {visibleTokens.map((chip) => (
              <button
                key={chip.kind}
                type="button"
                data-testid={
                  isFirst ? `custom-qa-token-${chip.kind}` : `custom-qa-step-${index}-token-${chip.kind}`
                }
                onClick={() =>
                  insertToken(locale === 'en' ? chip.enToken : chip.zhToken)
                }
                className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-0.5 text-[11px] text-[var(--ink)] transition-colors hover:border-[var(--brass)]"
              >
                + {t(`editor:customQuickActions.tokens.${chip.kind}`)}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-0.5 text-[10px] text-[var(--ink-muted)]">
              {t('editor:customQuickActions.insertGroupLabelTitle')}
            </span>
            {getGroupEntityOptions(locale).map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={
                  isFirst
                    ? `custom-qa-insert-group-${opt.id}`
                    : `custom-qa-step-${index}-insert-group-${opt.id}`
                }
                onClick={() => insertToken(opt.label)}
                className={`rounded-[2px] border border-[var(--line)]/85 bg-[var(--bg-panel)] px-1.5 py-0.5 text-[10px] font-medium transition-colors hover:border-[var(--brass)] ${toneClass(opt.tone)}`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <RoleMentionInput
            textareaRef={textareaRef}
            rows={totalSteps === 1 ? 3 : 2}
            maxLength={600}
            data-testid={isFirst ? 'custom-qa-template-input' : `custom-qa-step-${index}-template-input`}
            value={step.template}
            roles={allScriptRoles}
            players={[]}
            onChange={(template) => onChange({ ...step, template })}
            placeholder={t('editor:customQuickActions.templatePlaceholder')}
            className="w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
          />
          <CompactStatusEffectRow
            value={step.statusEffect}
            isScriptGlobal={isScriptGlobal}
            hideActorStatusTarget={hideActorStatusTarget}
            onChange={(statusEffect) => onChange({ ...step, statusEffect })}
          />
        </div>
      ) : (
        <BranchStepEditor
          stepIndex={index}
          prompt={step.prompt ?? ''}
          multiSelect={Boolean(step.multiSelect)}
          branches={step.branches}
          allScriptRoles={allScriptRoles}
          isScriptGlobal={isScriptGlobal}
          hideActorStatusTarget={hideActorStatusTarget}
          priorSlots={priorSlots}
          onPromptChange={(prompt) => onChange({ ...step, prompt })}
          onMultiSelectChange={(multiSelect) => onChange({ ...step, multiSelect })}
          onBranchesChange={(branches) => onChange({ ...step, branches })}
        />
      )}
    </div>
  )
}
