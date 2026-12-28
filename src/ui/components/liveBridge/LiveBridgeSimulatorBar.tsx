import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import {
  buildSampleTbOpeningGrimoireJson,
  type SimulatorEventPayload,
} from '../../lib/liveBridgeApi'
import { motionExitTransition, motionTransition } from '../../lib/motionPrefs'

export interface LiveBridgeSimulatorBarProps {
  roomId: string
  pairCode: string | null
  simulatorPaired: boolean
  simulatorIsNight: boolean
  pendingDebouncedCount: number
  onPairSimulator: () => Promise<boolean>
  onPushSimulatedEvents: (
    events: readonly SimulatorEventPayload[],
  ) => Promise<boolean>
  onFlushDebouncer: () => void
  defaultExpanded?: boolean
}

export function LiveBridgeSimulatorBar({
  pairCode,
  simulatorPaired,
  simulatorIsNight,
  pendingDebouncedCount,
  onPairSimulator,
  onPushSimulatedEvents,
  onFlushDebouncer,
  defaultExpanded = true,
}: LiveBridgeSimulatorBarProps) {
  const { t } = useLocale('editor')
  const motionOn = useMotionEnabled()
  const [expanded, setExpanded] = useState(defaultExpanded)
  const [busy, setBusy] = useState(false)
  const [lastFeedback, setLastFeedback] = useState<string | null>(null)
  const [simError, setSimError] = useState<string | null>(null)

  const nextPhaseShort = simulatorIsNight ? 'D' : 'N'

  async function runAction(
    label: string,
    buildEvents: () => SimulatorEventPayload[],
  ) {
    if (busy) return
    setBusy(true)
    setSimError(null)
    try {
      if (!simulatorPaired) {
        const pairedOk = await onPairSimulator()
        if (!pairedOk) {
          setSimError(t('liveBridge.waitingForPair'))
          return
        }
      }
      const ok = await onPushSimulatedEvents(buildEvents())
      if (ok) {
        setLastFeedback(t('liveBridge.simulator.lastAction', { label }))
      }
    } catch (err) {
      setSimError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      data-testid="live-bridge-simulator-bar"
      className="rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-panel)]"
    >
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
        <button
          type="button"
          data-testid="sim-panel-toggle-btn"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[11px] font-semibold text-[var(--ink)]"
        >
          <span
            aria-hidden="true"
            className="size-1.5 shrink-0 rotate-45 bg-[var(--brass)]"
          />
          <span className="truncate">{t('liveBridge.simulator.toggleLabel')}</span>
          <span
            className={`shrink-0 rounded-[2px] border px-1 py-0.2 text-[10px] font-normal ${
              simulatorPaired
                ? 'border-[var(--crystal)]/55 bg-[var(--bg-elevated)] text-[var(--crystal)]'
                : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink-muted)]'
            }`}
          >
            {simulatorPaired
              ? t('liveBridge.simulator.statusPaired')
              : t('liveBridge.simulator.statusUnpaired')}
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          {!simulatorPaired && pairCode ? (
            <button
              type="button"
              disabled={busy}
              data-testid="sim-pair-now-btn"
              onClick={() => {
                setBusy(true)
                setSimError(null)
                void onPairSimulator()
                  .catch((err) => {
                    setSimError(err instanceof Error ? err.message : String(err))
                  })
                  .finally(() => setBusy(false))
              }}
              className="btn-secondary min-h-6 px-2 py-0.5 text-[10px]"
            >
              {t('liveBridge.simulator.pairNowBtn')}
            </button>
          ) : null}
          <button
            type="button"
            aria-label={t('liveBridge.simulator.toggleLabel')}
            onClick={() => setExpanded((v) => !v)}
            className="px-1 text-[10px] text-[var(--ink-muted)] hover:text-[var(--ink)]"
          >
            {expanded ? '▴' : '▾'}
          </button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {expanded ? (
          <motion.div
            key="sim-body"
            initial={motionOn ? { opacity: 0, y: -4 } : false}
            animate={{ opacity: 1, y: 0 }}
            exit={
              motionOn
                ? {
                    opacity: 0,
                    y: -4,
                    transition: motionExitTransition(true, 0.14),
                  }
                : { opacity: 0 }
            }
            transition={motionTransition(motionOn, 0.18)}
            className="border-t border-[var(--line)]/80 px-2.5 py-2"
          >
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={busy}
                data-testid="sim-send-opening-btn"
                onClick={() =>
                  void runAction(t('liveBridge.simulator.sendOpening'), () => [
                    {
                      kind: 'snapshot',
                      grimoireJson: buildSampleTbOpeningGrimoireJson(),
                      isNight: true,
                      roomLabel: 'TB-Sim',
                    },
                  ])
                }
                className="btn-secondary min-h-7 justify-start whitespace-normal px-2 py-1 text-left text-[11px] leading-tight"
              >
                {t('liveBridge.simulator.sendOpening')}
              </button>

              <button
                type="button"
                disabled={busy}
                data-testid="sim-toggle-phase-btn"
                onClick={() =>
                  void runAction(
                    t('liveBridge.simulator.togglePhase', {
                      next: nextPhaseShort,
                    }),
                    () => [
                      {
                        kind: 'phase_toggle',
                        isNight: !simulatorIsNight,
                      },
                    ],
                  )
                }
                className="btn-secondary min-h-7 justify-start whitespace-normal px-2 py-1 text-left text-[11px] leading-tight"
              >
                {t('liveBridge.simulator.togglePhase', {
                  next: nextPhaseShort,
                })}
              </button>

              <button
                type="button"
                disabled={busy}
                data-testid="sim-poison-add-btn"
                onClick={() =>
                  void runAction(t('liveBridge.simulator.poisonAdd'), () => [
                    {
                      kind: 'seat_state_diff',
                      seatIndex: 1,
                      playerName: '晓梅',
                      addedReminders: [{ role: 'poisoner', name: '中毒' }],
                    },
                  ])
                }
                className="btn-secondary min-h-7 justify-start whitespace-normal px-2 py-1 text-left text-[11px] leading-tight"
              >
                {t('liveBridge.simulator.poisonAdd')}
              </button>

              <button
                type="button"
                disabled={busy}
                data-testid="sim-poison-undo-btn"
                onClick={() =>
                  void runAction(t('liveBridge.simulator.poisonUndo'), () => [
                    {
                      kind: 'seat_state_diff',
                      seatIndex: 1,
                      playerName: '晓梅',
                      removedReminders: [{ role: 'poisoner', name: '中毒' }],
                    },
                  ])
                }
                className="btn-secondary min-h-7 justify-start whitespace-normal px-2 py-1 text-left text-[11px] leading-tight"
              >
                {t('liveBridge.simulator.poisonUndo')}
              </button>

              <button
                type="button"
                disabled={busy || pendingDebouncedCount === 0}
                data-testid="sim-poison-flush-btn"
                onClick={() => {
                  onFlushDebouncer()
                  setLastFeedback(
                    t('liveBridge.simulator.lastAction', {
                      label: t('liveBridge.simulator.poisonFlush'),
                    }),
                  )
                }}
                className="btn-secondary min-h-7 justify-start whitespace-normal border-[var(--brass)]/70 px-2 py-1 text-left text-[11px] leading-tight disabled:opacity-45"
              >
                {t('liveBridge.simulator.poisonFlush')}
                {pendingDebouncedCount > 0 ? ` (${pendingDebouncedCount})` : ''}
              </button>

              <button
                type="button"
                disabled={busy}
                data-testid="sim-ft-chat-btn"
                onClick={() =>
                  void runAction(t('liveBridge.simulator.ftChat'), () => [
                    {
                      kind: 'st_chat_message',
                      playerId: 'sim-p1',
                      seatIndex: 0,
                      playerName: '阿明',
                      direction: 'player_to_st',
                      senderName: '阿明',
                      text: '今晚查 2号 和 5号',
                    },
                    {
                      kind: 'st_chat_message',
                      playerId: 'sim-p1',
                      seatIndex: 0,
                      playerName: '阿明',
                      direction: 'st_to_player',
                      senderName: '说书人',
                      text: '是',
                    },
                  ])
                }
                className="btn-secondary min-h-7 justify-start whitespace-normal px-2 py-1 text-left text-[11px] leading-tight"
              >
                {t('liveBridge.simulator.ftChat')}
              </button>

              <button
                type="button"
                disabled={busy}
                data-testid="sim-wraith-mirror-btn"
                onClick={() =>
                  void runAction(t('liveBridge.simulator.wraithMirror'), () => [
                    {
                      kind: 'st_chat_message',
                      playerId: 'sim-p1',
                      seatIndex: 0,
                      playerName: '阿明',
                      direction: 'player_to_st',
                      senderName: '阿明',
                      text: '[亡魂][阿明 -> 说书人]: 今晚查 2号 和 5号',
                    },
                  ])
                }
                className="btn-secondary min-h-7 justify-start whitespace-normal px-2 py-1 text-left text-[11px] leading-tight"
              >
                {t('liveBridge.simulator.wraithMirror')}
              </button>

              <button
                type="button"
                disabled={busy}
                data-testid="sim-chatter-btn"
                onClick={() =>
                  void runAction(t('liveBridge.simulator.chatterMsg'), () => [
                    {
                      kind: 'st_chat_message',
                      playerId: 'sim-p3',
                      seatIndex: 2,
                      playerName: '子涵',
                      direction: 'player_to_st',
                      senderName: '子涵',
                      text: '请问酒鬼被占卜师查会显示恶魔吗？',
                    },
                    {
                      kind: 'st_chat_message',
                      playerId: 'sim-p7',
                      seatIndex: 6,
                      playerName: '墨尘',
                      direction: 'player_to_st',
                      senderName: '墨尘',
                      text: '哈哈今晚大家发言都好快',
                    },
                  ])
                }
                className="btn-secondary min-h-7 justify-start whitespace-normal px-2 py-1 text-left text-[11px] leading-tight"
              >
                {t('liveBridge.simulator.chatterMsg')}
              </button>

              <button
                type="button"
                disabled={busy}
                data-testid="sim-savant-chat-btn"
                onClick={() =>
                  void runAction(t('liveBridge.simulator.savantChat'), () => [
                    {
                      kind: 'st_chat_message',
                      playerId: 'sim-savant',
                      playerName: '博学者',
                      direction: 'player_to_st',
                      senderName: '博学者',
                      text: '来找说书人听今天博学者的两条信息',
                    },
                    {
                      kind: 'st_chat_message',
                      playerId: 'sim-savant',
                      playerName: '博学者',
                      direction: 'st_to_player',
                      senderName: '说书人',
                      text: '第一条：当前在场存在一名处于醉酒或中毒状态的外来者；第二条：恶魔两侧至少与一名首夜获取过信息的镇民相邻，两条信息一真一假。',
                    },
                  ])
                }
                className="btn-secondary min-h-7 justify-start whitespace-normal px-2 py-1 text-left text-[11px] leading-tight"
              >
                {t('liveBridge.simulator.savantChat')}
              </button>

              <button
                type="button"
                disabled={busy}
                data-testid="sim-vote-exec-btn"
                onClick={() =>
                  void runAction(t('liveBridge.simulator.voteExec'), () => [
                    {
                      kind: 'vote_recorded',
                      nominator: '阿明',
                      nominee: '苍穹',
                      type: '处决',
                      mode: '睁眼',
                      votes: 5,
                      majority: 4,
                      votedPlayers: ['阿明', '晓梅', '子涵', '思远', '景行'],
                    },
                    {
                      kind: 'execution_marked',
                      seatIndex: 7,
                      playerName: '苍穹',
                    },
                  ])
                }
                className="btn-secondary min-h-7 justify-start whitespace-normal px-2 py-1 text-left text-[11px] leading-tight"
              >
                {t('liveBridge.simulator.voteExec')}
              </button>

              <button
                type="button"
                disabled={busy}
                data-testid="sim-imp-kill-btn"
                onClick={() =>
                  void runAction(t('liveBridge.simulator.impKill'), () => [
                    {
                      kind: 'seat_state_diff',
                      seatIndex: 5,
                      playerName: '景行',
                      isDead: true,
                      prevIsDead: false,
                    },
                  ])
                }
                className="btn-secondary col-span-2 min-h-7 justify-start whitespace-normal px-2 py-1 text-left text-[11px] leading-tight"
              >
                {t('liveBridge.simulator.impKill')}
              </button>
            </div>

            {lastFeedback ? (
              <p
                data-testid="sim-last-feedback"
                className="mt-1.5 truncate text-[10px] text-[var(--crystal)]"
              >
                {lastFeedback}
              </p>
            ) : null}
            {simError ? (
              <p className="mt-1 text-[10px] text-[var(--danger)]">{simError}</p>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </section>
  )
}
