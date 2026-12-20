import type { Dispatch } from 'react'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import type { CustomQuickActionStep, Match, RoleDef } from '@/domain'
import {
  collectCustomQuickActionPipelineStatusEffects,
  collectDeclaredSlotsBeforeStep,
  getStepInteractiveSlots,
  hasAnyPipelineStatusEffect,
  isCustomQuickActionPipelineComplete,
  isQuickActionStepComplete,
  normalizeQuickActionSteps,
  renderCustomQuickActionPipeline,
  resolveStepActiveFragments,
} from '@/lib/customRoleQuickActions'
import { getGroupEntityLabel } from '@/lib/groupHighlight'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { MOTION_EASE, MOTION_EASE_IN, MOTION_SPRINGS, motionSpring } from '../../lib/motionPrefs'
import {
  resolveActiveSubject,
  resolveActionPrefix,
  type RecordComposerAction,
  type RecordComposerState,
} from '../../lib/recordComposerMachine'
import { EventLogText } from '../EventLogText'
import { CustomQuickBranchPicker } from './CustomQuickBranchPicker'
import { CustomQuickSlotFields } from './CustomQuickSlotFields'

export interface RecordCustomActionStepProps {
  match: Match
  state: RecordComposerState
  dispatch: Dispatch<RecordComposerAction>
  sortedPlayers: readonly EffectivePlayer[]
  groupedScriptRoles: [string, RoleDef[]][]
  showQuickDigits?: boolean
}

function StepProgressRuler({
  steps,
  activeIndex,
  values,
  branchPicks,
  motionOn,
  dispatch,
}: {
  steps: readonly CustomQuickActionStep[]
  activeIndex: number
  values: Readonly<Record<string, string | string[]>>
  branchPicks: Readonly<Record<string, string[]>>
  motionOn: boolean
  dispatch: Dispatch<RecordComposerAction>
}) {
  const { locale, t } = useLocale('composer')
  if (steps.length <= 1) return null

  return (
    <LayoutGroup id="custom-qa-step-ruler">
      <div
        role="tablist"
        aria-label={t('customQuickStep.previewTitle')}
        className="flex flex-wrap items-center gap-1.5 border-b border-[var(--line)]/75 pb-2"
      >
        {steps.map((step, idx) => {
          const active = idx === activeIndex
          const done = isQuickActionStepComplete(steps, idx, values, branchPicks, locale)
          const label = step.title || `${idx + 1}`
          return (
            <button
              key={step.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`custom-qa-ruler-step-${idx}`}
              onClick={() =>
                dispatch({ type: 'SET_CUSTOM_QUICK_ACTION_STEP_INDEX', stepIndex: idx })
              }
              className={`relative inline-flex min-h-7 items-center gap-1 rounded-[2px] border px-2 py-0.5 text-[11px] transition-colors touch-manipulation ${
                active
                  ? 'border-[var(--brass)] text-[var(--accent)] font-semibold'
                  : done
                    ? 'border-[var(--crystal)]/45 bg-[var(--bg-panel)] text-[var(--crystal)]'
                    : 'border-[var(--line)] bg-[var(--bg-panel)]/70 text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {active ? (
                <motion.span
                  layoutId="custom-qa-ruler-pill"
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-[2px] bg-[var(--bg-elevated)]"
                  transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                />
              ) : null}
              <span className="relative z-10 tabular-nums">
                {String(idx + 1).padStart(2, '0')}
              </span>
              <span className="relative z-10 truncate max-w-28">{label}</span>
              {done && !active ? <span className="relative z-10">✓</span> : null}
            </button>
          )
        })}
      </div>
    </LayoutGroup>
  )
}

export function RecordCustomActionStep({
  match,
  state,
  dispatch,
  sortedPlayers,
  groupedScriptRoles,
  showQuickDigits = false,
}: RecordCustomActionStepProps) {
  const { locale, t } = useLocale('composer')
  const motionOn = useMotionEnabled()
  const qa = state.pending.pendingCustomQuickAction
  if (!qa) return null

  const steps = normalizeQuickActionSteps(qa)
  const stepIndex = Math.max(0, Math.min(state.pending.customQuickActionStepIndex, steps.length - 1))
  const activeStep = steps[stepIndex]!
  const values = state.pending.customQuickActionValues
  const branchPicks = state.pending.customQuickActionBranchPicks
  const isGlobal = Boolean(qa.isScriptGlobal)
  const isLastStep = stepIndex >= steps.length - 1
  const subject =
    isGlobal
      ? null
      : qa.groupActorId === 'storyteller'
        ? {
            actorToken: getGroupEntityLabel('storyteller', locale),
            memberPlayerIds: [] as string[],
            actionPrefix: '',
          }
        : (() => {
            const resolved = resolveActiveSubject(state, {
              match,
              activePhasePlayers: sortedPlayers,
            })
            if (!resolved) return null
            return {
              actorToken: resolved.actorToken,
              memberPlayerIds: resolved.memberPlayerIds,
              actionPrefix: resolveActionPrefix(state, resolved, 'active'),
            }
          })()

  const activeSlots = getStepInteractiveSlots(steps, stepIndex, branchPicks, locale)
  const priorSlots = collectDeclaredSlotsBeforeStep(steps, stepIndex, branchPicks, locale)
  const stepComplete = isQuickActionStepComplete(steps, stepIndex, values, branchPicks, locale)
  const allComplete = isCustomQuickActionPipelineComplete(qa, values, branchPicks, locale)
  const hasStatus = !state.pending.claimActionMode && hasAnyPipelineStatusEffect(qa, branchPicks)
  const isSingleClickableSlot =
    activeSlots.length === 1 &&
    (activeSlots[0]!.kind === 'target' ||
      activeSlots[0]!.kind === 'group' ||
      activeSlots[0]!.kind === 'role' ||
      activeSlots[0]!.kind === 'choice')
  const canSingleSlotAutoCommit =
    isLastStep
      ? !state.text.trim() && !state.session?.editingEventId && !hasStatus && isSingleClickableSlot
      : isSingleClickableSlot

  const previewText =
    isGlobal || subject
      ? renderCustomQuickActionPipeline(qa, {
          actorToken: subject ? subject.actorToken : '',
          actionPrefix: subject ? subject.actionPrefix : '',
          claimMode: subject ? state.pending.claimActionMode : false,
          values,
          branchPicks,
          roles: match.script.roles,
          locale,
          previewMode: true,
        })
      : qa.template

  const statusAffectedCount = hasStatus
    ? new Set(
        collectCustomQuickActionPipelineStatusEffects(qa, branchPicks, {
          values,
          actorPlayerIds: subject?.memberPlayerIds ?? [],
          locale,
          players: sortedPlayers,
          roles: match.script.roles,
        }).map((p) => p.playerId),
      ).size
    : 0

  const statusSummary = (() => {
    const labels: string[] = []
    for (const s of steps) {
      for (const frag of resolveStepActiveFragments(s, branchPicks)) {
        if (!frag.statusEffect) continue
        const who = frag.statusEffect.target === 'actor' ? t('customQuickStep.statusActor') : t('customQuickStep.statusTarget')
        const what = frag.statusEffect.kind === 'custom' ? (frag.statusEffect.customLabel ?? '') : t(`customQuickStep.statusKinds.${frag.statusEffect.kind}`)
        const pair = `${who} → ${what}`
        if (!labels.includes(pair)) labels.push(pair)
      }
    }
    return labels.join(' · ')
  })()

  return (
    <div
      data-testid="custom-quick-action-step"
      className="flex flex-col gap-3 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3"
    >
      <StepProgressRuler
        steps={steps}
        activeIndex={stepIndex}
        values={values}
        branchPicks={branchPicks}
        motionOn={motionOn}
        dispatch={dispatch}
      />

      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          key={activeStep.id}
          initial={motionOn ? { opacity: 0, x: 10 } : false}
          animate={{ opacity: 1, x: 0 }}
          exit={
            motionOn
              ? { opacity: 0, x: -10, pointerEvents: 'none', transition: { duration: 0.14, ease: MOTION_EASE_IN } }
              : { opacity: 0, pointerEvents: 'none' }
          }
          transition={motionOn ? { duration: 0.2, ease: MOTION_EASE } : { duration: 0 }}
          className="space-y-3"
        >
          {activeStep.kind === 'branch' ? (
            <CustomQuickBranchPicker
              step={activeStep}
              branchPicks={branchPicks}
              match={match}
              sortedPlayers={sortedPlayers}
              showQuickDigits={showQuickDigits}
              dispatch={dispatch}
            />
          ) : null}

          {activeSlots.length > 0 ? (
            <CustomQuickSlotFields
              slots={activeSlots}
              values={values}
              match={match}
              sortedPlayers={sortedPlayers}
              groupedScriptRoles={groupedScriptRoles}
              showQuickDigits={showQuickDigits}
              canSingleSlotAutoCommit={canSingleSlotAutoCommit}
              dispatch={dispatch}
            />
          ) : priorSlots.length > 0 && activeStep.kind === 'template' ? (
            <p className="text-[11px] text-[var(--crystal)]">
              {t('customQuickStep.reusedSlotBadge')}: {priorSlots.map((s) => `{${s.key.replace(':', '')}}`).join(', ')}
            </p>
          ) : null}
        </motion.div>
      </AnimatePresence>

      {hasStatus ? (
        <label className="flex cursor-pointer items-center justify-between gap-2 rounded-[2px] border border-[var(--crystal)]/35 bg-[var(--bg-panel)]/70 px-2.5 py-1.5 text-xs">
          <span className="inline-flex items-center gap-2 text-[var(--ink)]">
            <input
              type="checkbox"
              data-testid="custom-qa-sync-status-checkbox"
              checked={state.pending.customQuickActionSyncStatus}
              onChange={(e) => dispatch({ type: 'SET_CUSTOM_QUICK_ACTION_SYNC_STATUS', checked: e.target.checked })}
            />
            <span>
              {statusAffectedCount > 0
                ? t('customQuickStep.syncStatusLabelWithCount', {
                    effect: statusSummary,
                    count: statusAffectedCount,
                  })
                : t('customQuickStep.syncStatusLabel', { effect: statusSummary })}
            </span>
          </span>
        </label>
      ) : null}

      {canSingleSlotAutoCommit && activeSlots.length === 1 ? (
        <p className="text-[11px] text-[var(--ink-muted)]">
          {isLastStep ? t('customQuickStep.singleClickCommitHint') : t('customQuickStep.autoAdvanceHint')}
        </p>
      ) : null}

      <div
        data-testid="custom-qa-composer-preview"
        className="rounded-[2px] border border-[var(--line)]/80 bg-[var(--bg-panel)]/75 px-3 py-2 text-xs"
      >
        <span className="mb-1 block text-[11px] text-[var(--ink-muted)]">{t('customQuickStep.previewTitle')}</span>
        <EventLogText text={previewText} roles={match.script.roles} players={sortedPlayers} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <button
          type="button"
          data-record-back-btn="true"
          data-testid="custom-qa-prev-btn"
          onClick={() =>
            stepIndex > 0
              ? dispatch({ type: 'SET_CUSTOM_QUICK_ACTION_STEP_INDEX', stepIndex: stepIndex - 1 })
              : dispatch({ type: 'NAVIGATE_BACK', target: 'player-from-custom-quick-action' })
          }
          className="btn-secondary min-h-9 px-3 text-xs text-[var(--ink)]"
        >
          {stepIndex > 0 ? t('customQuickStep.prevStepBtn') : t('modal.backStep')}
        </button>
        <div className="flex flex-wrap items-center gap-2">
          {!isLastStep ? (
            <button
              type="button"
              disabled={!stepComplete}
              data-testid="custom-qa-next-btn"
              onClick={() => dispatch({ type: 'SET_CUSTOM_QUICK_ACTION_STEP_INDEX', stepIndex: stepIndex + 1 })}
              className="btn-primary min-h-9 px-4 text-xs"
            >
              {t('customQuickStep.nextStepBtn')}
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={!allComplete}
                data-testid="custom-qa-append-btn"
                onClick={() => dispatch({ type: 'CONFIRM_CUSTOM_QUICK_ACTION', commitDirectly: false })}
                className="btn-secondary min-h-9 px-3 text-xs text-[var(--ink)]"
              >
                {t('modal.addToDraftContinue')}
              </button>
              <button
                type="button"
                disabled={!allComplete}
                data-testid="custom-qa-commit-btn"
                onClick={() => dispatch({ type: 'CONFIRM_CUSTOM_QUICK_ACTION', commitDirectly: true })}
                className="btn-primary min-h-9 px-3.5 text-xs"
              >
                {t('modal.writeRecord')}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
