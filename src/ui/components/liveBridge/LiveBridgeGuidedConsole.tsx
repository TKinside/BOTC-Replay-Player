import { useMemo } from 'react'
import type { Match } from '@/domain'
import {
  GUIDED_FREE_TEXT_ACTION_ID,
  type GuidedActionDraft,
  type GuidedActionOutput,
  type GuidedActionSlotMeta,
  type GuidedHudCommand,
  type GuidedQueueItem,
} from '@/lib/liveBridge'
import type { AbilityTruthHint } from '@/lib/abilityTruthHelper'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import { localizeRoleName } from '@/lib/roleLocalization'
import { useLocale } from '../../hooks/useLocale'
import { EventLogText } from '../EventLogText'

const QUICK_NUMBERS = ['0', '1', '2', '3', '4', '5', '6', '7'] as const

export interface LiveBridgeGuidedConsoleProps {
  match: Match
  directConnected: boolean
  queue: readonly GuidedQueueItem[]
  players: readonly EffectivePlayer[]
  selectedPlayerId: string | null
  activeItem: GuidedQueueItem | null
  activeDraft: GuidedActionDraft | null
  activeSlotMeta: GuidedActionSlotMeta | null
  activeTruthHint: AbilityTruthHint | null
  activeOutput: GuidedActionOutput | null
  truthPrefillLabel: string | undefined
  waitingPlayerIds: ReadonlySet<string>
  sendingPrompt: boolean
  committing: boolean
  onCommand: (command: GuidedHudCommand) => void
}

export function LiveBridgeGuidedConsole({
  match,
  directConnected,
  queue,
  players,
  selectedPlayerId,
  activeItem,
  activeDraft,
  activeSlotMeta,
  activeTruthHint,
  activeOutput,
  truthPrefillLabel,
  waitingPlayerIds,
  sendingPrompt,
  committing,
  onCommand,
}: LiveBridgeGuidedConsoleProps) {
  const { locale, t } = useLocale('editor')

  const sortedSeats = useMemo(
    () => [...players].sort((a, b) => a.seatIndex - b.seatIndex),
    [players],
  )

  const showPromptBox =
    activeSlotMeta !== null && activeSlotMeta.archetype !== 'one_way_info'
  const showFreeTextInput =
    activeDraft?.actionId === GUIDED_FREE_TEXT_ACTION_ID ||
    Boolean(activeSlotMeta?.templateSlots?.some((s) => s.kind === 'text'))

  const hasInterference =
    (activeTruthHint?.interferenceWarnings.length ?? 0) > 0 ||
    Boolean(activeItem?.isImpaired)
  const effectiveAlsoSend =
    activeOutput?.effectiveAlsoSendReply ?? Boolean(activeDraft?.alsoSendReply)
  const effectiveReplyText = activeDraft?.playerReplyEdited
    ? activeDraft.playerReplyText
    : (activeOutput?.playerReplyText ?? '')
  const canCommit = Boolean(activeOutput?.canCommit && activeOutput?.logText)
  const canSendAndCommit =
    directConnected &&
    canCommit &&
    effectiveAlsoSend &&
    effectiveReplyText.trim().length > 0 &&
    !committing
  const canSendPrompt =
    directConnected &&
    Boolean(activeDraft?.promptText.trim()) &&
    !sendingPrompt

  return (
    <div
      data-testid="live-bridge-guided-console"
      className="flex min-w-0 flex-col gap-2.5"
    >
      {/* Queue Strip + Ad-hoc Seat Selector */}
      <section className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <h4 className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ink)]">
            <span
              aria-hidden="true"
              className="size-1.5 rotate-45 bg-[var(--accent)]"
            />
            <span>{t('liveBridge.guided.queueTitle')}</span>
            <span className="font-normal text-[var(--ink-muted)] tabular-nums">
              ({queue.length})
            </span>
          </h4>
          <select
            aria-label={t('liveBridge.guided.adhocAria')}
            data-testid="guided-adhoc-seat-select"
            value={selectedPlayerId ?? ''}
            onChange={(e) => {
              if (e.target.value) {
                onCommand({ kind: 'select_actor', playerId: e.target.value })
              }
            }}
            className="min-h-6 max-w-[9.5rem] rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
          >
            <option value="">{t('liveBridge.guided.adhocPlaceholder')}</option>
            {sortedSeats.map((p) => (
              <option key={p.id} value={p.id}>
                {p.seatIndex + 1}. {p.name}
              </option>
            ))}
          </select>
        </div>

        {queue.length === 0 ? (
          <p className="rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-panel)]/55 px-2.5 py-2 text-[11px] text-[var(--ink-muted)]">
            {t('liveBridge.guided.queueEmpty')}
          </p>
        ) : (
          <div className="flex flex-wrap gap-1">
            {queue.map((item) => {
              const selected = item.playerId === selectedPlayerId
              const waiting = waitingPlayerIds.has(item.playerId)
              return (
                <button
                  key={item.playerId}
                  type="button"
                  data-testid={`guided-queue-chip-${item.seatIndex + 1}`}
                  aria-pressed={selected}
                  onClick={() =>
                    onCommand({
                      kind: 'select_actor',
                      playerId: item.playerId,
                    })
                  }
                  className={`inline-flex min-h-7 items-center gap-1 rounded-[2px] border px-2 py-0.5 text-[11px] transition-colors ${
                    selected
                      ? 'border-[var(--accent)] bg-[var(--bg-panel)] font-semibold text-[var(--accent)]'
                      : item.settled
                        ? 'border-[var(--line)] bg-[var(--bg-elevated)]/70 text-[var(--ink-muted)]'
                        : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink)] hover:border-[var(--brass)]'
                  }`}
                >
                  <span className="tabular-nums">
                    {item.seatIndex + 1}.{item.playerName}
                  </span>
                  <span className="text-[10px] text-[var(--crystal)]">
                    {item.roleName}
                  </span>
                  {item.settled ? (
                    <span className="text-[9.5px] text-[var(--ink-muted)]">
                      ✓
                    </span>
                  ) : null}
                  {waiting ? (
                    <span
                      aria-label={t('liveBridge.guided.waitingBadge')}
                      className="size-1.5 rounded-full bg-[var(--brass)]"
                    />
                  ) : null}
                  {item.isImpaired ? (
                    <span className="rounded-[2px] border border-[var(--accent)]/50 px-0.5 text-[9px] text-[var(--accent)]">
                      {t('liveBridge.guided.impairedBadge')}
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        )}
      </section>

      {/* Active Actor Workspace */}
      {!activeItem || !activeDraft || !activeSlotMeta ? (
        <p className="rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-panel)]/55 px-3 py-4 text-center text-xs text-[var(--ink-muted)]">
          {t('liveBridge.guided.noActorSelected')}
        </p>
      ) : (
        <div className="flex flex-col gap-2.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-2.5">
          {/* Actor Header + Action Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[var(--line)]/75 pb-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-[var(--ink)] tabular-nums">
                {activeItem.seatIndex + 1}号 {activeItem.playerName}
              </span>
              <span className="rounded-[2px] border border-[var(--crystal)]/55 bg-[var(--bg-elevated)] px-1.5 py-0.2 text-[10px] font-medium text-[var(--crystal)]">
                {activeItem.roleName}
              </span>
              {activeItem.trueRoleName ? (
                <span className="rounded-[2px] border border-[var(--accent)]/60 bg-[var(--bg-elevated)] px-1.5 py-0.2 text-[10px] font-medium text-[var(--accent)]">
                  {t('liveBridge.guided.trueRoleBadge', {
                    role: activeItem.trueRoleName,
                  })}
                </span>
              ) : null}
              {activeItem.isDead ? (
                <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-1 py-0.2 text-[9.5px] text-[var(--ink-muted)]">
                  {t('liveBridge.guided.deadBadge')}
                </span>
              ) : null}
            </div>
            {activeItem.suggestions.length > 1 ? (
              <select
                aria-label={t('liveBridge.guided.actionLabel')}
                data-testid="guided-action-select"
                value={activeDraft.actionId}
                onChange={(e) =>
                  onCommand({
                    kind: 'select_action',
                    actionId: e.target.value,
                  })
                }
                className="min-h-6 max-w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
              >
                {activeItem.suggestions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            ) : null}
          </div>

          {/* Truth Hint Banner */}
          {activeTruthHint || activeItem.isImpaired ? (
            <div
              data-testid="guided-truth-banner"
              className={`flex flex-col gap-1.5 rounded-[2px] border px-2.5 py-2 text-[11px] ${
                hasInterference
                  ? 'border-[var(--accent)]/65 bg-[var(--bg-elevated)] text-[var(--accent)]'
                  : 'border-[var(--crystal)]/55 bg-[var(--bg-elevated)] text-[var(--crystal)]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 leading-snug">
                  <span className="font-semibold">
                    {t('liveBridge.guided.truthTitle')}：
                  </span>
                  <span>
                    {activeTruthHint?.summary ??
                      activeItem.impairmentSummary ??
                      t('liveBridge.poisonedWarning')}
                  </span>
                </div>
                {truthPrefillLabel ? (
                  <button
                    type="button"
                    data-testid="guided-apply-truth-btn"
                    onClick={() => onCommand({ kind: 'apply_truth_prefill' })}
                    className="btn-secondary min-h-6 shrink-0 border-[var(--brass)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink)]"
                  >
                    {t('liveBridge.guided.applyTruthBtn')}
                  </button>
                ) : null}
              </div>
              {activeTruthHint?.interferenceWarnings.length ? (
                <div className="flex flex-wrap gap-1">
                  {activeTruthHint.interferenceWarnings.map((warn) => (
                    <span
                      key={warn}
                      className="rounded-[2px] border border-[var(--accent)]/50 bg-[var(--bg-panel)] px-1.5 py-0.2 text-[10px] text-[var(--accent)]"
                    >
                      {warn}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Outbound ST Prompt Section */}
          {showPromptBox ? (
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-1.5 text-[10.5px]">
                <label
                  htmlFor="guided-prompt-textarea"
                  className="font-medium text-[var(--ink-muted)]"
                >
                  {t('liveBridge.guided.promptLabel')}
                </label>
                {activeDraft.promptSent ? (
                  <span className="text-[10px] font-medium text-[var(--crystal)]">
                    {t('liveBridge.guided.promptSentBadge')}
                  </span>
                ) : null}
              </div>
              <div className="flex items-stretch gap-1.5">
                <textarea
                  id="guided-prompt-textarea"
                  rows={2}
                  data-testid="guided-prompt-input"
                  value={activeDraft.promptText}
                  placeholder={t('liveBridge.guided.promptPlaceholder')}
                  onChange={(e) =>
                    onCommand({
                      kind: 'set_prompt_text',
                      text: e.target.value,
                    })
                  }
                  className="min-w-0 flex-1 resize-none rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] leading-snug text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!canSendPrompt}
                  data-testid="guided-send-prompt-btn"
                  onClick={() => onCommand({ kind: 'send_prompt' })}
                  className="btn-secondary shrink-0 border-[var(--crystal)]/65 px-2.5 text-[11px] font-medium text-[var(--crystal)] disabled:opacity-45"
                >
                  {sendingPrompt
                    ? t('liveBridge.guided.sendingPrompt')
                    : t('liveBridge.guided.sendPromptBtn')}
                </button>
              </div>
              {!directConnected ? (
                <p className="text-[10px] text-[var(--ink-muted)]">
                  {t('liveBridge.guided.directOnlyHint')}
                </p>
              ) : null}
            </div>
          ) : null}

          {/* Live Transcript Bubbles */}
          {activeDraft.transcript.length > 0 ? (
            <div
              data-testid="guided-transcript"
              className="flex flex-col gap-1 border-l-2 border-[var(--brass)]/60 pl-2 text-[11px]"
            >
              <span className="text-[10px] font-medium text-[var(--ink-muted)]">
                {t('liveBridge.guided.transcriptTitle')}
              </span>
              {activeDraft.transcript.map((turn) => (
                <div
                  key={`${turn.seq}-${turn.direction}`}
                  className={`rounded-[2px] px-2 py-1 leading-snug ${
                    turn.direction === 'st_to_player'
                      ? 'bg-[var(--bg-elevated)] text-[var(--crystal)]'
                      : 'bg-[var(--bg-deep)]/65 text-[var(--ink)]'
                  }`}
                >
                  <span className="mr-1 font-semibold">{turn.senderName}:</span>
                  <span>{turn.text}</span>
                  {turn.parsedNote ? (
                    <span className="ml-1.5 inline-block rounded-[2px] border border-[var(--crystal)]/45 bg-[var(--bg-elevated)] px-1 py-0.2 text-[9.5px] font-medium text-[var(--crystal)]">
                      {turn.parsedNote}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}

          {/* Slot Controls: Target Seats */}
          {activeSlotMeta.expectPlayerCount > 0 ? (
            <div className="flex flex-col gap-1">
              <span className="text-[10.5px] font-medium text-[var(--ink-muted)]">
                {t('liveBridge.guided.targetsLabel', {
                  count: activeSlotMeta.expectPlayerCount,
                })}
              </span>
              <div className="grid grid-cols-2 gap-1">
                {sortedSeats.map((p) => {
                  const picked = activeDraft.selectedTargetIds.includes(p.id)
                  return (
                    <button
                      key={p.id}
                      type="button"
                      data-testid={`guided-target-seat-${p.seatIndex + 1}`}
                      aria-pressed={picked}
                      onClick={() =>
                        onCommand({ kind: 'toggle_target', playerId: p.id })
                      }
                      className={`min-h-7 rounded-[2px] border px-2 py-0.5 text-left text-[11px] leading-tight transition-colors ${
                        picked
                          ? 'border-[var(--accent)] bg-[var(--bg-elevated)] font-semibold text-[var(--accent)]'
                          : 'border-[var(--line)] bg-[var(--bg-elevated)]/75 text-[var(--ink)] hover:border-[var(--brass)]'
                      }`}
                    >
                      <span className="tabular-nums">
                        {p.seatIndex + 1}. {p.name}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}

          {/* Slot Controls: Script Role */}
          {activeSlotMeta.needsRole ? (
            <div className="flex flex-col gap-1">
              <label
                htmlFor="guided-role-select"
                className="text-[10.5px] font-medium text-[var(--ink-muted)]"
              >
                {t('liveBridge.guided.roleLabel')}
              </label>
              <select
                id="guided-role-select"
                data-testid="guided-role-select"
                value={activeDraft.selectedRoleId}
                onChange={(e) =>
                  onCommand({ kind: 'set_role', roleId: e.target.value })
                }
                className="min-h-7 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1 text-xs text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
              >
                <option value="">
                  {t('liveBridge.guided.rolePlaceholder')}
                </option>
                {match.script.roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {localizeRoleName(r, locale)}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {/* Slot Controls: Yes / No */}
          {activeSlotMeta.needsYesNo ? (
            <div className="flex flex-col gap-1">
              <span className="text-[10.5px] font-medium text-[var(--ink-muted)]">
                {t('liveBridge.guided.yesNoLabel')}
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  data-testid="guided-yes-btn"
                  aria-pressed={activeDraft.yesNo === 'yes'}
                  onClick={() => onCommand({ kind: 'set_yes_no', value: 'yes' })}
                  className={`min-h-8 rounded-[2px] border px-2.5 text-xs font-medium transition-colors ${
                    activeDraft.yesNo === 'yes'
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-[#FBF8F0]'
                      : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink)] hover:border-[var(--brass)]'
                  }`}
                >
                  {t('liveBridge.guided.yesBtn')}
                </button>
                <button
                  type="button"
                  data-testid="guided-no-btn"
                  aria-pressed={activeDraft.yesNo === 'no'}
                  onClick={() => onCommand({ kind: 'set_yes_no', value: 'no' })}
                  className={`min-h-8 rounded-[2px] border px-2.5 text-xs font-medium transition-colors ${
                    activeDraft.yesNo === 'no'
                      ? 'border-[var(--crystal)] bg-[var(--crystal)] text-[#FBF8F0]'
                      : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink)] hover:border-[var(--brass)]'
                  }`}
                >
                  {t('liveBridge.guided.noBtn')}
                </button>
              </div>
            </div>
          ) : null}

          {/* Slot Controls: Number + Suffix */}
          {activeSlotMeta.needsNumber ? (
            <div className="flex flex-col gap-1.5">
              <span className="text-[10.5px] font-medium text-[var(--ink-muted)]">
                {t('liveBridge.guided.numberLabel')}
              </span>
              <div className="grid grid-cols-4 gap-1">
                {QUICK_NUMBERS.map((num) => {
                  const active = activeDraft.numberValue === num
                  return (
                    <button
                      key={num}
                      type="button"
                      data-testid={`guided-num-btn-${num}`}
                      aria-pressed={active}
                      onClick={() =>
                        onCommand({ kind: 'set_number', value: num })
                      }
                      className={`min-h-7 rounded-[2px] border text-xs font-medium tabular-nums transition-colors ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-[#FBF8F0]'
                          : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink)] hover:border-[var(--brass)]'
                      }`}
                    >
                      {num}
                    </button>
                  )
                })}
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  inputMode="numeric"
                  data-testid="guided-number-input"
                  value={activeDraft.numberValue}
                  onChange={(e) =>
                    onCommand({
                      kind: 'set_number',
                      value: e.target.value,
                    })
                  }
                  className="min-h-7 w-16 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-xs text-[var(--ink)] tabular-nums focus:border-[var(--brass)] focus:outline-none"
                />
                <input
                  type="text"
                  data-testid="guided-number-suffix-input"
                  value={activeDraft.numberSuffix}
                  placeholder={t('liveBridge.guided.numberSuffixPlaceholder')}
                  onChange={(e) =>
                    onCommand({
                      kind: 'set_number',
                      value: activeDraft.numberValue,
                      suffix: e.target.value,
                    })
                  }
                  className="min-h-7 min-w-0 flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-xs text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
                />
              </div>
            </div>
          ) : null}

          {/* Slot Controls: Alignment */}
          {activeSlotMeta.needsAlignment ? (
            <div className="flex flex-col gap-1">
              <span className="text-[10.5px] font-medium text-[var(--ink-muted)]">
                {t('liveBridge.guided.alignmentLabel')}
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  data-testid="guided-align-good-btn"
                  aria-pressed={activeDraft.alignment === 'good'}
                  onClick={() =>
                    onCommand({ kind: 'set_alignment', value: 'good' })
                  }
                  className={`min-h-8 rounded-[2px] border px-2.5 text-xs font-medium transition-colors ${
                    activeDraft.alignment === 'good'
                      ? 'border-[var(--crystal)] bg-[var(--crystal)] text-[#FBF8F0]'
                      : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink)] hover:border-[var(--brass)]'
                  }`}
                >
                  {t('liveBridge.guided.goodBtn')}
                </button>
                <button
                  type="button"
                  data-testid="guided-align-evil-btn"
                  aria-pressed={activeDraft.alignment === 'evil'}
                  onClick={() =>
                    onCommand({ kind: 'set_alignment', value: 'evil' })
                  }
                  className={`min-h-8 rounded-[2px] border px-2.5 text-xs font-medium transition-colors ${
                    activeDraft.alignment === 'evil'
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-[#FBF8F0]'
                      : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink)] hover:border-[var(--brass)]'
                  }`}
                >
                  {t('liveBridge.guided.evilBtn')}
                </button>
              </div>
            </div>
          ) : null}

          {/* Slot Controls: Preset Choices */}
          {activeSlotMeta.choiceOptions &&
          activeSlotMeta.choiceOptions.length > 0 ? (
            <div className="flex flex-col gap-1">
              <span className="text-[10.5px] font-medium text-[var(--ink-muted)]">
                {t('liveBridge.guided.choiceLabel')}
              </span>
              <div className="flex flex-wrap gap-1">
                {activeSlotMeta.choiceOptions.map((opt) => {
                  const picked = activeDraft.choiceValue === opt
                  return (
                    <button
                      key={opt}
                      type="button"
                      aria-pressed={picked}
                      onClick={() =>
                        onCommand({ kind: 'set_choice', value: opt })
                      }
                      className={`min-h-7 rounded-[2px] border px-2 text-[11px] transition-colors ${
                        picked
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-[#FBF8F0]'
                          : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink)] hover:border-[var(--brass)]'
                      }`}
                    >
                      {opt}
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}

          {/* Slot Controls: Free Text */}
          {showFreeTextInput ? (
            <div className="flex flex-col gap-1">
              <label
                htmlFor="guided-freetext-input"
                className="text-[10.5px] font-medium text-[var(--ink-muted)]"
              >
                {t('liveBridge.guided.freeTextLabel')}
              </label>
              <textarea
                id="guided-freetext-input"
                rows={2}
                data-testid="guided-freetext-input"
                value={activeDraft.freeText}
                placeholder={t('liveBridge.guided.freeTextPlaceholder')}
                onChange={(e) =>
                  onCommand({ kind: 'set_free_text', text: e.target.value })
                }
                className="w-full resize-none rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1 text-xs leading-snug text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
              />
            </div>
          ) : null}

          {/* Decline Toggle */}
          <label className="flex cursor-pointer items-center justify-between gap-2 rounded-[2px] border border-[var(--line)]/80 bg-[var(--bg-elevated)]/65 px-2 py-1.5 text-[11px] text-[var(--ink)]">
            <span>{t('liveBridge.guided.declineLabel')}</span>
            <input
              type="checkbox"
              data-testid="guided-decline-toggle"
              checked={activeDraft.declined}
              onChange={(e) =>
                onCommand({
                  kind: 'toggle_declined',
                  declined: e.target.checked,
                })
              }
              className="size-3.5 shrink-0 accent-[var(--accent)]"
            />
          </label>

          {/* Editable Player Reply + Sync Chat Toggle */}
          <div className="flex flex-col gap-1 border-t border-[var(--line)]/75 pt-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="guided-reply-input"
                className="text-[10.5px] font-medium text-[var(--ink-muted)]"
              >
                {t('liveBridge.guided.replyLabel')}
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1 text-[10.5px] text-[var(--ink)]">
                <input
                  type="checkbox"
                  data-testid="guided-also-send-toggle"
                  checked={effectiveAlsoSend}
                  onChange={(e) =>
                    onCommand({
                      kind: 'toggle_also_send_reply',
                      enabled: e.target.checked,
                    })
                  }
                  className="size-3 accent-[var(--crystal)]"
                />
                <span>{t('liveBridge.guided.alsoSendReply')}</span>
              </label>
            </div>
            <textarea
              id="guided-reply-input"
              rows={2}
              data-testid="guided-reply-input"
              value={effectiveReplyText}
              placeholder={t('liveBridge.guided.replyPlaceholder')}
              onChange={(e) =>
                onCommand({ kind: 'set_reply_text', text: e.target.value })
              }
              className="w-full resize-none rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] leading-snug text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
            />
          </div>

          {/* Exact Folio Log Preview */}
          <div className="flex flex-col gap-1">
            <span className="text-[10.5px] font-medium text-[var(--ink-muted)]">
              {t('liveBridge.guided.logPreviewLabel')}
            </span>
            <div
              data-testid="guided-log-preview"
              className="min-h-8 rounded-[2px] border border-[var(--brass)]/55 bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs leading-snug text-[var(--ink)]"
            >
              {activeOutput?.logText ? (
                <EventLogText
                  text={activeOutput.logText}
                  roles={match.script.roles}
                  players={match.players}
                />
              ) : (
                <span className="text-[11px] text-[var(--ink-muted)]">
                  {t('liveBridge.guided.logPreviewEmpty')}
                </span>
              )}
            </div>
          </div>

          {/* Feedback / Error Banner */}
          {activeDraft.lastFeedback ? (
            <p
              role="status"
              data-testid="guided-feedback-banner"
              className="text-[10.5px] leading-snug text-[var(--crystal)]"
            >
              {activeDraft.lastFeedback}
            </p>
          ) : null}
          {activeDraft.lastError ? (
            <p
              role="alert"
              data-testid="guided-error-banner"
              className="rounded-[2px] border border-[var(--danger)]/45 bg-[var(--bg-elevated)] px-2 py-1 text-[10.5px] leading-snug text-[var(--danger)]"
            >
              {activeDraft.lastError}
            </p>
          ) : null}

          {/* Commit & Navigation Footer */}
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <button
              type="button"
              disabled={!canSendAndCommit}
              data-testid="guided-send-commit-btn"
              onClick={() => onCommand({ kind: 'commit', sendChat: true })}
              className="btn-primary min-h-8 flex-1 px-2.5 py-1 text-[11px] disabled:opacity-45"
            >
              {committing
                ? t('liveBridge.guided.committing')
                : t('liveBridge.guided.sendAndCommitBtn')}
            </button>
            <button
              type="button"
              disabled={!canCommit || committing}
              data-testid="guided-commit-only-btn"
              onClick={() => onCommand({ kind: 'commit', sendChat: false })}
              className="btn-secondary min-h-8 px-2.5 py-1 text-[11px] disabled:opacity-45"
            >
              {t('liveBridge.guided.commitOnlyBtn')}
            </button>
            <button
              type="button"
              data-testid="guided-next-btn"
              onClick={() => onCommand({ kind: 'next_unsettled' })}
              className="btn-secondary min-h-8 px-2 py-1 text-[11px]"
            >
              {t('liveBridge.guided.nextBtn')}
            </button>
            <button
              type="button"
              data-testid="guided-reset-btn"
              onClick={() => onCommand({ kind: 'reset_actor' })}
              className="btn-ghost min-h-8 px-1.5 py-1 text-[11px] text-[var(--ink-muted)]"
            >
              {t('liveBridge.guided.resetBtn')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
