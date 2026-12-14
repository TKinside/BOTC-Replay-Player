import { useState, type Dispatch } from 'react'
import type { Match, RoleDef } from '@/domain'
import {
  isCustomQuickActionComplete,
  isSingleAutoCommitCustomAction,
  parseCustomQuickActionTemplate,
  renderCustomQuickActionTemplate,
} from '@/lib/customRoleQuickActions'
import { resolvePlayerMentionColor } from '@/lib/customTextCompose'
import { localizeRoleName } from '@/lib/roleLocalization'
import { useLocale } from '../../hooks/useLocale'
import { getFactionLabel } from '../../lib/factionColor'
import {
  playerOptionLabel,
  resolveActiveSubject,
  resolveActionPrefix,
  type RecordComposerAction,
  type RecordComposerState,
} from '../../lib/recordComposerMachine'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import { EventLogText } from '../EventLogText'
import { RoleMentionInput } from '../RoleMentionInput'

export interface RecordCustomActionStepProps {
  match: Match
  state: RecordComposerState
  dispatch: Dispatch<RecordComposerAction>
  sortedPlayers: readonly EffectivePlayer[]
  groupedScriptRoles: [string, RoleDef[]][]
  showQuickDigits?: boolean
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
  const [roleQueries, setRoleQueries] = useState<Record<string, string>>({})
  const qa = state.pending.pendingCustomQuickAction
  if (!qa) return null

  const parsed = parseCustomQuickActionTemplate(qa.template, locale)
  const values = state.pending.customQuickActionValues
  const isComplete = isCustomQuickActionComplete(qa.template, values)
  const isGlobal = Boolean(qa.isScriptGlobal)
  const subject = isGlobal
    ? null
    : resolveActiveSubject(state, { match, activePhasePlayers: sortedPlayers })
  const canSingleSlotAutoCommit =
    !state.text.trim() &&
    !state.session?.editingEventId &&
    isSingleAutoCommitCustomAction(qa.template, locale)
  const firstUnsetQuickKey = parsed.slots.find((s) => {
    if (s.kind !== 'target' && s.kind !== 'choice') return false
    return !(typeof values[s.key] === 'string' && String(values[s.key]).trim())
  })?.key

  const previewText =
    isGlobal || subject
      ? renderCustomQuickActionTemplate(qa.template, {
          actorToken: subject ? subject.actorToken : '',
          actionPrefix: subject
            ? resolveActionPrefix(state, subject, 'active')
            : '',
          claimMode: subject ? state.pending.claimActionMode : false,
          values,
          roles: match.script.roles,
          locale,
          previewMode: true,
        })
      : qa.template

  const statusSummaryLabel = (() => {
    const eff = qa.statusEffect
    if (!eff) return ''
    const who =
      eff.target === 'actor'
        ? t('customQuickStep.statusActor')
        : t('customQuickStep.statusTarget')
    const what =
      eff.kind === 'custom'
        ? eff.customLabel ?? ''
        : t(`customQuickStep.statusKinds.${eff.kind}`)
    return `${who} → ${what}`
  })()

  return (
    <div
      data-testid="custom-quick-action-step"
      className="flex flex-col gap-3 rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3"
    >
      {parsed.slots.map((slot) => {
        const curVal = values[slot.key]

        if (slot.kind === 'target') {
          const selectedId = typeof curVal === 'string' ? curVal : ''
          const bindQuickDigits =
            showQuickDigits && firstUnsetQuickKey === slot.key
          return (
            <div key={slot.key} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                <span className="font-medium text-[var(--ink)]">{slot.label}</span>
                {selectedId ? (
                  <button
                    type="button"
                    onClick={() =>
                      dispatch({
                        type: 'SET_CUSTOM_QUICK_ACTION_VALUE',
                        key: slot.key,
                        value: '',
                      })
                    }
                    className="text-[11px] text-[var(--accent-soft)] touch-manipulation"
                  >
                    {t('chooseSteps.clearSelection')}
                  </button>
                ) : null}
              </div>
              <div className="grid max-h-48 grid-cols-2 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-3">
                {sortedPlayers.map((p, idx) => {
                  const selected = selectedId === p.id
                  const role = match.script.roles.find((r) => r.id === p.roleId)
                  const color = resolvePlayerMentionColor(
                    role,
                    p.alignment,
                    p.alignmentColor,
                  )
                  return (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={selected}
                      data-testid={`custom-qa-slot-${slot.key}-player-${p.seatIndex + 1}`}
                      data-quick-pick-index={
                        bindQuickDigits && idx < 9 ? idx + 1 : undefined
                      }
                      onClick={() =>
                        dispatch({
                          type: 'SET_CUSTOM_QUICK_ACTION_VALUE',
                          key: slot.key,
                          value: selected ? '' : p.id,
                          autoCommitIfSingleSlot:
                            canSingleSlotAutoCommit && !selected,
                        })
                      }
                      className={`flex min-h-10 items-center justify-between gap-1.5 rounded-md border px-2.5 py-1.5 text-left text-xs touch-manipulation transition ${
                        selected
                          ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] font-medium'
                          : 'border-[var(--line)] bg-[var(--bg-panel)]'
                      }`}
                    >
                      <span
                        className="truncate"
                        style={color ? { color } : undefined}
                      >
                        {playerOptionLabel(match, p, locale)}
                      </span>
                      {bindQuickDigits && idx < 9 ? (
                        <span className="hidden shrink-0 rounded border border-[var(--line)] bg-[var(--bg-deep)]/70 px-1 text-[10px] text-[var(--ink-muted)] sm:inline-block">
                          {idx + 1}
                        </span>
                      ) : null}
                    </button>
                  )
                })}
              </div>
            </div>
          )
        }

        if (slot.kind === 'players') {
          const selectedIds = Array.isArray(curVal) ? curVal : []
          return (
            <div key={slot.key} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                <span className="font-medium text-[var(--ink)]">
                  {slot.label} ({selectedIds.length})
                </span>
              </div>
              <div className="grid max-h-48 grid-cols-2 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-3">
                {sortedPlayers.map((p) => {
                  const selected = selectedIds.includes(p.id)
                  const role = match.script.roles.find((r) => r.id === p.roleId)
                  const color = resolvePlayerMentionColor(
                    role,
                    p.alignment,
                    p.alignmentColor,
                  )
                  return (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={selected}
                      data-testid={`custom-qa-slot-${slot.key}-player-${p.seatIndex + 1}`}
                      onClick={() =>
                        dispatch({
                          type: 'TOGGLE_CUSTOM_QUICK_ACTION_PLAYER',
                          key: slot.key,
                          playerId: p.id,
                        })
                      }
                      className={`flex min-h-10 items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs touch-manipulation transition ${
                        selected
                          ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] font-medium'
                          : 'border-[var(--line)] bg-[var(--bg-panel)]'
                      }`}
                    >
                      <span
                        className="truncate"
                        style={color ? { color } : undefined}
                      >
                        {playerOptionLabel(match, p, locale)}
                      </span>
                      {selected ? (
                        <span className="shrink-0 text-[10px] text-[var(--accent-soft)]">
                          #{selectedIds.indexOf(p.id) + 1}
                        </span>
                      ) : null}
                    </button>
                  )
                })}
              </div>
            </div>
          )
        }

        if (slot.kind === 'role') {
          const selectedRoleId = typeof curVal === 'string' ? curVal : ''
          const q = (roleQueries[slot.key] ?? '').trim().toLowerCase()
          return (
            <div key={slot.key} className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--ink)]">
                  {slot.label}
                </span>
                <input
                  type="text"
                  value={roleQueries[slot.key] ?? ''}
                  onChange={(e) =>
                    setRoleQueries((prev) => ({
                      ...prev,
                      [slot.key]: e.target.value,
                    }))
                  }
                  placeholder={t('customQuickStep.filterRolePlaceholder')}
                  className="min-h-7 w-40 rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-[11px] text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                />
              </div>
              <div className="max-h-48 space-y-2 overflow-y-auto pr-0.5">
                {groupedScriptRoles.map(([faction, list]) => {
                  const visible = q
                    ? list.filter(
                        (r) =>
                          localizeRoleName(r, locale).toLowerCase().includes(q) ||
                          r.name.toLowerCase().includes(q) ||
                          r.id.toLowerCase().includes(q),
                      )
                    : list
                  if (visible.length === 0) return null
                  return (
                    <div key={faction} className="space-y-1">
                      <p className="text-[11px] text-[var(--ink-muted)]">
                        {getFactionLabel(faction as RoleDef['faction'], locale)}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {visible.map((r) => {
                          const selected = selectedRoleId === r.id
                          return (
                            <button
                              key={r.id}
                              type="button"
                              aria-pressed={selected}
                              data-testid={`custom-qa-slot-${slot.key}-role-${r.id}`}
                              onClick={() =>
                                dispatch({
                                  type: 'SET_CUSTOM_QUICK_ACTION_VALUE',
                                  key: slot.key,
                                  value: selected ? '' : r.id,
                                  autoCommitIfSingleSlot:
                                    canSingleSlotAutoCommit && !selected,
                                })
                              }
                              className={`rounded border px-2.5 py-1 text-xs touch-manipulation transition ${
                                selected
                                  ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] font-medium text-[var(--ink)]'
                                  : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink)]'
                              }`}
                            >
                              {localizeRoleName(r, locale)}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )
        }

        if (slot.kind === 'choice') {
          const pickedVal = typeof curVal === 'string' ? curVal : ''
          const opts = slot.options ?? []
          const bindQuickDigits =
            showQuickDigits && firstUnsetQuickKey === slot.key
          return (
            <div key={slot.key} className="space-y-1.5">
              <span className="block text-xs font-medium text-[var(--ink)]">
                {slot.label}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {opts.map((opt, idx) => {
                  const selected = pickedVal === opt
                  return (
                    <button
                      key={opt}
                      type="button"
                      aria-pressed={selected}
                      data-testid={`custom-qa-slot-${slot.key}-choice-${idx}`}
                      data-quick-pick-index={
                        bindQuickDigits && idx < 9 ? idx + 1 : undefined
                      }
                      onClick={() =>
                        dispatch({
                          type: 'SET_CUSTOM_QUICK_ACTION_VALUE',
                          key: slot.key,
                          value: selected ? '' : opt,
                          autoCommitIfSingleSlot:
                            canSingleSlotAutoCommit && !selected,
                        })
                      }
                      className={`inline-flex min-h-9 items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs touch-manipulation transition ${
                        selected
                          ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] font-medium text-[var(--ink)]'
                          : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink)] hover:border-[var(--brass)]'
                      }`}
                    >
                      <span>{opt}</span>
                      {bindQuickDigits && idx < 9 ? (
                        <span className="hidden rounded border border-[var(--line)] bg-[var(--bg-deep)]/70 px-1 text-[10px] text-[var(--ink-muted)] sm:inline-block">
                          {idx + 1}
                        </span>
                      ) : null}
                    </button>
                  )
                })}
              </div>
            </div>
          )
        }

        if (slot.kind === 'number') {
          const numVal = typeof curVal === 'string' ? curVal : ''
          return (
            <div key={slot.key} className="space-y-1.5">
              <span className="block text-xs font-medium text-[var(--ink)]">
                {slot.label}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {['0', '1', '2', '3', '4', '5', '6', '7'].map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={numVal === n}
                    onClick={() =>
                      dispatch({
                        type: 'SET_CUSTOM_QUICK_ACTION_VALUE',
                        key: slot.key,
                        value: n,
                      })
                    }
                    className={`min-h-8 min-w-8 rounded border px-2 text-xs touch-manipulation ${
                      numVal === n
                        ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] font-semibold text-[var(--ink)]'
                        : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink)]'
                    }`}
                  >
                    {n}
                  </button>
                ))}
                <input
                  type="text"
                  data-testid={`custom-qa-slot-${slot.key}-input`}
                  value={numVal}
                  onChange={(e) =>
                    dispatch({
                      type: 'SET_CUSTOM_QUICK_ACTION_VALUE',
                      key: slot.key,
                      value: e.target.value,
                    })
                  }
                  placeholder={t('customQuickStep.numberPlaceholder')}
                  className="min-h-8 w-24 rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                />
              </div>
            </div>
          )
        }

        const textVal = typeof curVal === 'string' ? curVal : ''
        return (
          <div key={slot.key} className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--ink)]">
              {slot.label}
            </label>
            <RoleMentionInput
              id={`custom-qa-text-${slot.key}`}
              rows={2}
              value={textVal}
              roles={match.script.roles}
              players={sortedPlayers}
              onChange={(value) =>
                dispatch({
                  type: 'SET_CUSTOM_QUICK_ACTION_VALUE',
                  key: slot.key,
                  value,
                })
              }
              placeholder={t('customQuickStep.textPlaceholder', {
                label: slot.label,
              })}
              className="w-full rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
            />
          </div>
        )
      })}

      {qa.statusEffect && !state.pending.claimActionMode ? (
        <label className="flex cursor-pointer items-center justify-between gap-2 rounded border border-[var(--crystal)]/35 bg-[var(--bg-panel)]/70 px-2.5 py-1.5 text-xs">
          <span className="inline-flex items-center gap-2 text-[var(--ink)]">
            <input
              type="checkbox"
              data-testid="custom-qa-sync-status-checkbox"
              checked={state.pending.customQuickActionSyncStatus}
              onChange={(e) =>
                dispatch({
                  type: 'SET_CUSTOM_QUICK_ACTION_SYNC_STATUS',
                  checked: e.target.checked,
                })
              }
            />
            <span>
              {t('customQuickStep.syncStatusLabel', {
                effect: statusSummaryLabel,
              })}
            </span>
          </span>
        </label>
      ) : null}

      {canSingleSlotAutoCommit ? (
        <p className="text-[11px] text-[var(--ink-muted)]">
          {t('customQuickStep.singleClickCommitHint')}
        </p>
      ) : null}

      <div className="rounded border border-[var(--line)]/80 bg-[var(--bg-panel)]/75 px-3 py-2 text-xs">
        <span className="mb-1 block text-[11px] text-[var(--ink-muted)]">
          {t('customQuickStep.previewTitle')}
        </span>
        <EventLogText
          text={previewText}
          roles={match.script.roles}
          players={sortedPlayers}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <button
          type="button"
          data-record-back-btn="true"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'player-from-custom-quick-action',
            })
          }
          className="btn-secondary min-h-9 px-3 text-xs text-[var(--ink)]"
        >
          {t('modal.backStep')}
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!isComplete}
            data-testid="custom-qa-append-btn"
            onClick={() =>
              dispatch({
                type: 'CONFIRM_CUSTOM_QUICK_ACTION',
                commitDirectly: false,
              })
            }
            className="btn-secondary min-h-9 px-3 text-xs text-[var(--ink)]"
          >
            {t('modal.addToDraftContinue')}
          </button>
          <button
            type="button"
            disabled={!isComplete}
            data-testid="custom-qa-commit-btn"
            onClick={() =>
              dispatch({
                type: 'CONFIRM_CUSTOM_QUICK_ACTION',
                commitDirectly: true,
              })
            }
            className="btn-primary min-h-9 px-3.5 text-xs"
          >
            {t('modal.writeRecord')}
          </button>
        </div>
      </div>
    </div>
  )
}
