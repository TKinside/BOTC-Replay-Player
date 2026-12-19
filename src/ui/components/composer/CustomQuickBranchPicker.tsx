import type { Dispatch } from 'react'
import type {
  CustomQuickActionBranchOption,
  CustomQuickActionStep,
  Match,
} from '@/domain'
import { makeSubBranchPickKey } from '@/lib/customRoleQuickActions'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import { useLocale } from '../../hooks/useLocale'
import type { RecordComposerAction } from '../../lib/recordComposerMachine'
import { EventLogText } from '../EventLogText'

function SubBranchRow({
  stepId,
  parentBranch,
  pickedIds,
  match,
  sortedPlayers,
  dispatch,
}: {
  stepId: string
  parentBranch: CustomQuickActionBranchOption
  pickedIds: readonly string[]
  match: Match
  sortedPlayers: readonly EffectivePlayer[]
  dispatch: Dispatch<RecordComposerAction>
}) {
  const { t } = useLocale('composer')
  const subs = parentBranch.subBranches ?? []
  if (subs.length === 0) return null
  const isMulti = Boolean(parentBranch.subMultiSelect)

  return (
    <div
      data-testid={`custom-qa-subbranch-${parentBranch.id}`}
      className="space-y-1.5 border-l-2 border-[var(--brass)]/50 pl-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)]">
        <span className="font-medium text-[var(--ink)]">
          {parentBranch.subPrompt || t('customQuickStep.subBranchTitle')}
        </span>
        <span>
          {isMulti ? t('customQuickStep.branchMultiHint') : t('customQuickStep.branchPickHint')}
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {subs.map((sb) => {
          const idx = pickedIds.indexOf(sb.id)
          const selected = idx >= 0
          const isSkip = !sb.template?.trim() && !sb.statusEffect
          return (
            <button
              key={sb.id}
              type="button"
              aria-pressed={selected}
              data-testid={`custom-qa-branch-${stepId}-${parentBranch.id}-${sb.id}`}
              onClick={() =>
                dispatch({
                  type: 'SELECT_CUSTOM_QUICK_ACTION_BRANCH',
                  stepId,
                  parentBranchId: parentBranch.id,
                  branchId: sb.id,
                  multiSelect: isMulti,
                  autoAdvance: !isMulti,
                })
              }
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-[2px] border px-3 py-1.5 text-xs touch-manipulation transition-colors ${
                selected
                  ? 'border-[var(--accent)] bg-[var(--bg-elevated)] font-medium text-[var(--ink)]'
                  : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink)] hover:border-[var(--brass)]'
              }`}
            >
              <EventLogText text={sb.label} roles={match.script.roles} players={sortedPlayers} />
              {isSkip ? (
                <span className="rounded-[2px] border border-[var(--line)] px-1 text-[10px] text-[var(--ink-muted)]">
                  {t('customQuickStep.skipBranchBadge')}
                </span>
              ) : null}
              {isMulti && selected ? (
                <span className="text-[10px] font-semibold text-[var(--accent)] tabular-nums">
                  #{idx + 1}
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** Renders depth-1 branch pills and expands selected depth-2 sub-branches. */
export function CustomQuickBranchPicker({
  step,
  branchPicks,
  match,
  sortedPlayers,
  showQuickDigits,
  dispatch,
}: {
  step: Extract<CustomQuickActionStep, { kind: 'branch' }>
  branchPicks: Readonly<Record<string, readonly string[]>>
  match: Match
  sortedPlayers: readonly EffectivePlayer[]
  showQuickDigits: boolean
  dispatch: Dispatch<RecordComposerAction>
}) {
  const { t } = useLocale('composer')
  const isMulti = Boolean(step.multiSelect)
  const pickedIds = branchPicks[step.id] ?? []
  const selectedParents = step.branches.filter(
    (b) => pickedIds.includes(b.id) && b.subBranches && b.subBranches.length > 0,
  )

  return (
    <div className="space-y-2.5" data-testid={`custom-qa-branch-step-${step.id}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
        <span className="font-medium text-[var(--ink)]">
          {step.prompt || step.title || t('customQuickStep.branchPickHint')}
        </span>
        <span className="text-[11px]">
          {isMulti ? t('customQuickStep.branchMultiHint') : t('customQuickStep.branchPickHint')}
        </span>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {step.branches.map((br, idx) => {
          const pickedIdx = pickedIds.indexOf(br.id)
          const selected = pickedIdx >= 0
          const isSkip =
            !br.template?.trim() &&
            !br.statusEffect &&
            (!br.subBranches || br.subBranches.length === 0)
          return (
            <button
              key={br.id}
              type="button"
              aria-pressed={selected}
              data-testid={`custom-qa-branch-${step.id}-${br.id}`}
              data-quick-pick-index={
                showQuickDigits && !isMulti && idx < 9 ? idx + 1 : undefined
              }
              onClick={() =>
                dispatch({
                  type: 'SELECT_CUSTOM_QUICK_ACTION_BRANCH',
                  stepId: step.id,
                  branchId: br.id,
                  multiSelect: isMulti,
                  autoAdvance: !isMulti,
                })
              }
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-[2px] border px-3 py-1.5 text-xs touch-manipulation transition-colors ${
                selected
                  ? 'border-[var(--accent)] bg-[var(--bg-elevated)] font-medium text-[var(--ink)]'
                  : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink)] hover:border-[var(--brass)]'
              }`}
            >
              <EventLogText text={br.label} roles={match.script.roles} players={sortedPlayers} />
              {isSkip ? (
                <span className="rounded-[2px] border border-[var(--line)] px-1 text-[10px] text-[var(--ink-muted)]">
                  {t('customQuickStep.skipBranchBadge')}
                </span>
              ) : null}
              {isMulti && selected ? (
                <span className="text-[10px] font-semibold text-[var(--accent)] tabular-nums">
                  #{pickedIdx + 1}
                </span>
              ) : showQuickDigits && !isMulti && idx < 9 ? (
                <span className="hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/70 px-1 text-[10px] text-[var(--ink-muted)] sm:inline-block">
                  {idx + 1}
                </span>
              ) : null}
            </button>
          )
        })}
      </div>

      {selectedParents.map((parent) => (
        <SubBranchRow
          key={parent.id}
          stepId={step.id}
          parentBranch={parent}
          pickedIds={branchPicks[makeSubBranchPickKey(step.id, parent.id)] ?? []}
          match={match}
          sortedPlayers={sortedPlayers}
          dispatch={dispatch}
        />
      ))}
    </div>
  )
}
