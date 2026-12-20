import { useState, type Dispatch } from 'react'
import type { Match, RoleDef } from '@/domain'
import type { CustomTemplateSlot } from '@/lib/customRoleQuickActions'
import { resolvePlayerMentionColor } from '@/lib/customTextCompose'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import { localizeRoleName } from '@/lib/roleLocalization'
import { useLocale } from '../../hooks/useLocale'
import { getFactionLabel } from '../../lib/factionColor'
import {
  getGroupEntityOptions,
  groupEntitySelectValue,
} from '../../lib/groupRecordActions'
import {
  playerOptionLabel,
  toneClass,
  type RecordComposerAction,
} from '../../lib/recordComposerMachine'
import { EventLogText } from '../EventLogText'
import { RoleMentionInput } from '../RoleMentionInput'

function GroupSlotField({
  slot,
  curVal,
  bindQuickDigits,
  canSingleSlotAutoCommit,
  dispatch,
}: {
  slot: CustomTemplateSlot
  curVal: string | string[] | undefined
  bindQuickDigits: boolean
  canSingleSlotAutoCommit: boolean
  dispatch: Dispatch<RecordComposerAction>
}) {
  const { locale, t } = useLocale('composer')
  const selectedVal = typeof curVal === 'string' ? curVal : ''
  const options = getGroupEntityOptions(locale)

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
        <span className="font-medium text-[var(--ink)]">{slot.label}</span>
        {selectedVal ? (
          <button
            type="button"
            onClick={() =>
              dispatch({ type: 'SET_CUSTOM_QUICK_ACTION_VALUE', key: slot.key, value: '' })
            }
            className="text-[11px] text-[var(--accent-soft)] touch-manipulation"
          >
            {t('chooseSteps.clearSelection')}
          </button>
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {options.map((opt, idx) => {
          const val = groupEntitySelectValue(opt.id)
          const selected = selectedVal === val
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={selected}
              data-testid={`custom-qa-slot-${slot.key}-group-${opt.id}`}
              data-quick-pick-index={bindQuickDigits && idx < 9 ? idx + 1 : undefined}
              onClick={() =>
                dispatch({
                  type: 'SET_CUSTOM_QUICK_ACTION_VALUE',
                  key: slot.key,
                  value: selected ? '' : val,
                  autoCommitIfSingleSlot: canSingleSlotAutoCommit && !selected,
                })
              }
              className={`flex min-h-10 items-center justify-between gap-1.5 rounded-[2px] border px-2.5 py-1.5 text-left text-xs font-medium touch-manipulation transition-colors ${toneClass(opt.tone)} ${
                selected
                  ? 'border-[var(--accent)] bg-[var(--bg-elevated)]'
                  : 'border-[var(--line)] bg-[var(--bg-panel)] hover:border-[var(--brass)]'
              }`}
            >
              <span className="truncate">{opt.label}</span>
              {bindQuickDigits && idx < 9 ? (
                <span className="hidden shrink-0 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/70 px-1 text-[10px] font-normal text-[var(--ink-muted)] sm:inline-block">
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

function PlayerSlotField({
  slot,
  curVal,
  match,
  sortedPlayers,
  bindQuickDigits,
  canSingleSlotAutoCommit,
  dispatch,
}: {
  slot: CustomTemplateSlot
  curVal: string | string[] | undefined
  match: Match
  sortedPlayers: readonly EffectivePlayer[]
  bindQuickDigits: boolean
  canSingleSlotAutoCommit: boolean
  dispatch: Dispatch<RecordComposerAction>
}) {
  const { locale, t } = useLocale('composer')
  const isMulti = slot.kind === 'players'
  const selectedId = typeof curVal === 'string' ? curVal : ''
  const selectedIds = Array.isArray(curVal) ? curVal : []

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
        <span className="font-medium text-[var(--ink)]">
          {isMulti ? `${slot.label} (${selectedIds.length})` : slot.label}
        </span>
        {!isMulti && selectedId ? (
          <button
            type="button"
            onClick={() =>
              dispatch({ type: 'SET_CUSTOM_QUICK_ACTION_VALUE', key: slot.key, value: '' })
            }
            className="text-[11px] text-[var(--accent-soft)] touch-manipulation"
          >
            {t('chooseSteps.clearSelection')}
          </button>
        ) : null}
      </div>
      <div className="grid max-h-48 grid-cols-2 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-3">
        {sortedPlayers.map((p, idx) => {
          const selected = isMulti ? selectedIds.includes(p.id) : selectedId === p.id
          const role = match.script.roles.find((r) => r.id === p.roleId)
          const color = resolvePlayerMentionColor(role, p.alignment, p.alignmentColor)
          return (
            <button
              key={p.id}
              type="button"
              aria-pressed={selected}
              data-testid={`custom-qa-slot-${slot.key}-player-${p.seatIndex + 1}`}
              data-quick-pick-index={bindQuickDigits && !isMulti && idx < 9 ? idx + 1 : undefined}
              onClick={() =>
                isMulti
                  ? dispatch({
                      type: 'TOGGLE_CUSTOM_QUICK_ACTION_PLAYER',
                      key: slot.key,
                      playerId: p.id,
                    })
                  : dispatch({
                      type: 'SET_CUSTOM_QUICK_ACTION_VALUE',
                      key: slot.key,
                      value: selected ? '' : p.id,
                      autoCommitIfSingleSlot: canSingleSlotAutoCommit && !selected,
                    })
              }
              className={`flex min-h-10 items-center justify-between gap-1.5 rounded-[2px] border px-2.5 py-1.5 text-left text-xs touch-manipulation transition-colors ${
                selected
                  ? 'border-[var(--accent)] bg-[var(--bg-elevated)] font-medium'
                  : 'border-[var(--line)] bg-[var(--bg-panel)]'
              }`}
            >
              <span className="truncate" style={color ? { color } : undefined}>
                {playerOptionLabel(match, p, locale)}
              </span>
              {isMulti && selected ? (
                <span className="shrink-0 text-[10px] font-semibold text-[var(--accent)] tabular-nums">
                  #{selectedIds.indexOf(p.id) + 1}
                </span>
              ) : !isMulti && bindQuickDigits && idx < 9 ? (
                <span className="hidden shrink-0 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/70 px-1 text-[10px] text-[var(--ink-muted)] sm:inline-block">
                  {idx + 1}
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
      <div className="space-y-1 border-t border-[var(--line)]/60 pt-1.5">
        <span className="block text-[11px] text-[var(--ink-muted)]">
          {t('customQuickStep.orPickGroupLabel')}
        </span>
        <div className="flex flex-wrap gap-1">
          {getGroupEntityOptions(locale).map((opt) => {
            const val = groupEntitySelectValue(opt.id)
            const pickedIdx = selectedIds.indexOf(val)
            const selected = isMulti ? pickedIdx >= 0 : selectedId === val
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={selected}
                data-testid={`custom-qa-slot-${slot.key}-group-${opt.id}`}
                onClick={() =>
                  isMulti
                    ? dispatch({
                        type: 'TOGGLE_CUSTOM_QUICK_ACTION_PLAYER',
                        key: slot.key,
                        playerId: val,
                      })
                    : dispatch({
                        type: 'SET_CUSTOM_QUICK_ACTION_VALUE',
                        key: slot.key,
                        value: selected ? '' : val,
                        autoCommitIfSingleSlot: canSingleSlotAutoCommit && !selected,
                      })
                }
                className={`inline-flex min-h-7 items-center gap-1 rounded-[2px] border px-2 py-0.5 text-[11px] font-medium touch-manipulation transition-colors ${toneClass(opt.tone)} ${
                  selected
                    ? 'border-[var(--accent)] bg-[var(--bg-elevated)]'
                    : 'border-[var(--line)] bg-[var(--bg-panel)] hover:border-[var(--brass)]'
                }`}
              >
                <span>{opt.label}</span>
                {isMulti && selected ? (
                  <span className="text-[10px] font-semibold text-[var(--accent)] tabular-nums">
                    #{pickedIdx + 1}
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function ChoiceSlotField({
  slot,
  curVal,
  match,
  sortedPlayers,
  bindQuickDigits,
  canSingleSlotAutoCommit,
  dispatch,
}: {
  slot: CustomTemplateSlot
  curVal: string | string[] | undefined
  match: Match
  sortedPlayers: readonly EffectivePlayer[]
  bindQuickDigits: boolean
  canSingleSlotAutoCommit: boolean
  dispatch: Dispatch<RecordComposerAction>
}) {
  const { t } = useLocale('composer')
  const isMulti = slot.kind === 'choices'
  const pickedVal = typeof curVal === 'string' ? curVal : ''
  const pickedList = Array.isArray(curVal) ? curVal : []
  const opts = slot.options ?? []

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-[var(--ink)]">
          {isMulti ? `${slot.label} (${pickedList.length})` : slot.label}
        </span>
        {isMulti ? (
          <span className="text-[11px] text-[var(--ink-muted)]">
            {t('customQuickStep.branchMultiHint')}
          </span>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {opts.map((opt, idx) => {
          const pickedIdx = pickedList.indexOf(opt)
          const selected = isMulti ? pickedIdx >= 0 : pickedVal === opt
          return (
            <button
              key={opt}
              type="button"
              aria-pressed={selected}
              data-testid={`custom-qa-slot-${slot.key}-choice-${idx}`}
              data-quick-pick-index={bindQuickDigits && !isMulti && idx < 9 ? idx + 1 : undefined}
              onClick={() =>
                isMulti
                  ? dispatch({
                      type: 'TOGGLE_CUSTOM_QUICK_ACTION_CHOICE',
                      key: slot.key,
                      option: opt,
                    })
                  : dispatch({
                      type: 'SET_CUSTOM_QUICK_ACTION_VALUE',
                      key: slot.key,
                      value: selected ? '' : opt,
                      autoCommitIfSingleSlot: canSingleSlotAutoCommit && !selected,
                    })
              }
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-[2px] border px-3 py-1.5 text-xs touch-manipulation transition-colors ${
                selected
                  ? 'border-[var(--accent)] bg-[var(--bg-elevated)] font-medium text-[var(--ink)]'
                  : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink)] hover:border-[var(--brass)]'
              }`}
            >
              <EventLogText text={opt} roles={match.script.roles} players={sortedPlayers} />
              {isMulti && selected ? (
                <span className="text-[10px] font-semibold text-[var(--accent)] tabular-nums">
                  #{pickedIdx + 1}
                </span>
              ) : !isMulti && bindQuickDigits && idx < 9 ? (
                <span className="hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/70 px-1 text-[10px] text-[var(--ink-muted)] sm:inline-block">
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

/** Renders interactive input widgets for a list of newly introduced template slots. */
export function CustomQuickSlotFields({
  slots,
  values,
  match,
  sortedPlayers,
  groupedScriptRoles,
  showQuickDigits,
  canSingleSlotAutoCommit,
  dispatch,
}: {
  slots: readonly CustomTemplateSlot[]
  values: Readonly<Record<string, string | string[]>>
  match: Match
  sortedPlayers: readonly EffectivePlayer[]
  groupedScriptRoles: [string, RoleDef[]][]
  showQuickDigits: boolean
  canSingleSlotAutoCommit: boolean
  dispatch: Dispatch<RecordComposerAction>
}) {
  const { locale, t } = useLocale('composer')
  const [roleQueries, setRoleQueries] = useState<Record<string, string>>({})
  const firstUnsetQuickKey = slots.find((s) => {
    if (s.kind !== 'target' && s.kind !== 'group' && s.kind !== 'choice') return false
    return !(typeof values[s.key] === 'string' && String(values[s.key]).trim())
  })?.key

  return (
    <div className="space-y-3">
      {slots.map((slot) => {
        const curVal = values[slot.key]
        const bindQuickDigits = showQuickDigits && firstUnsetQuickKey === slot.key

        if (slot.kind === 'group') {
          return (
            <GroupSlotField
              key={slot.key}
              slot={slot}
              curVal={curVal}
              bindQuickDigits={bindQuickDigits}
              canSingleSlotAutoCommit={canSingleSlotAutoCommit}
              dispatch={dispatch}
            />
          )
        }
        if (slot.kind === 'target' || slot.kind === 'players') {
          return (
            <PlayerSlotField
              key={slot.key}
              slot={slot}
              curVal={curVal}
              match={match}
              sortedPlayers={sortedPlayers}
              bindQuickDigits={bindQuickDigits}
              canSingleSlotAutoCommit={canSingleSlotAutoCommit}
              dispatch={dispatch}
            />
          )
        }
        if (slot.kind === 'choice' || slot.kind === 'choices') {
          return (
            <ChoiceSlotField
              key={slot.key}
              slot={slot}
              curVal={curVal}
              match={match}
              sortedPlayers={sortedPlayers}
              bindQuickDigits={bindQuickDigits}
              canSingleSlotAutoCommit={canSingleSlotAutoCommit}
              dispatch={dispatch}
            />
          )
        }
        if (slot.kind === 'role') {
          const selectedRoleId = typeof curVal === 'string' ? curVal : ''
          const q = (roleQueries[slot.key] ?? '').trim().toLowerCase()
          return (
            <div key={slot.key} className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--ink)]">{slot.label}</span>
                <input
                  type="text"
                  value={roleQueries[slot.key] ?? ''}
                  onChange={(e) => setRoleQueries((p) => ({ ...p, [slot.key]: e.target.value }))}
                  placeholder={t('customQuickStep.filterRolePlaceholder')}
                  className="min-h-7 w-40 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-[11px] text-[var(--ink)] outline-none focus:border-[var(--brass)]"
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
                                  autoCommitIfSingleSlot: canSingleSlotAutoCommit && !selected,
                                })
                              }
                              className={`rounded-[2px] border px-2.5 py-1 text-xs touch-manipulation transition-colors ${
                                selected
                                  ? 'border-[var(--accent)] bg-[var(--bg-elevated)] font-medium text-[var(--ink)]'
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
        if (slot.kind === 'number') {
          const numVal = typeof curVal === 'string' ? curVal : ''
          return (
            <div key={slot.key} className="space-y-1.5">
              <span className="block text-xs font-medium text-[var(--ink)]">{slot.label}</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {['0', '1', '2', '3', '4', '5', '6', '7'].map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={numVal === n}
                    onClick={() => dispatch({ type: 'SET_CUSTOM_QUICK_ACTION_VALUE', key: slot.key, value: n })}
                    className={`min-h-8 min-w-8 rounded-[2px] border px-2 text-xs touch-manipulation ${
                      numVal === n
                        ? 'border-[var(--accent)] bg-[var(--bg-elevated)] font-semibold text-[var(--ink)]'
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
                  onChange={(e) => dispatch({ type: 'SET_CUSTOM_QUICK_ACTION_VALUE', key: slot.key, value: e.target.value })}
                  placeholder={t('customQuickStep.numberPlaceholder')}
                  className="min-h-8 w-24 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                />
              </div>
            </div>
          )
        }
        const textVal = typeof curVal === 'string' ? curVal : ''
        return (
          <div key={slot.key} className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--ink)]">{slot.label}</label>
            <RoleMentionInput
              id={`custom-qa-text-${slot.key}`}
              rows={2}
              value={textVal}
              roles={match.script.roles}
              players={sortedPlayers}
              onChange={(value) => dispatch({ type: 'SET_CUSTOM_QUICK_ACTION_VALUE', key: slot.key, value })}
              placeholder={t('customQuickStep.textPlaceholder', { label: slot.label })}
              className="w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
            />
          </div>
        )
      })}
    </div>
  )
}
