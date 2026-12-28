import { useState } from 'react'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { formatPhaseLabel, type Match, type Phase } from '@/domain'
import type {
  BridgeFilteredChatterItem,
  BridgeMissingInfoCard,
  BridgePendingCard,
  BridgeSyncReviewActionId,
  BridgeSyncReviewItem,
  GuidedHudCommand,
  LiveBridgeSyncMode,
} from '@/lib/liveBridge'
import type { GuidedBridgeConsoleState } from '../../hooks/useGuidedBridgeConsole'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import type {
  LiveBridgeConnectionChannel,
  LiveBridgeSessionStatus,
} from '../../hooks/useLiveBridgeSession'
import {
  polishLiveBridgeChatWithByok,
  type SimulatorEventPayload,
} from '../../lib/liveBridgeApi'
import {
  MOTION_SPRINGS,
  motionExitTransition,
  motionSpring,
  motionTransition,
} from '../../lib/motionPrefs'
import { EventLogText } from '../EventLogText'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { LiveBridgeGuideModal } from './LiveBridgeGuideModal'
import { LiveBridgeGuidedConsole } from './LiveBridgeGuidedConsole'
import { LiveBridgeSimulatorBar } from './LiveBridgeSimulatorBar'

type DrawerTab = 'guided' | 'passive'

export interface LiveBridgeDrawerProps {
  match: Match
  activePhase: Phase | undefined
  roomId: string | null
  connectionChannel: LiveBridgeConnectionChannel
  pairCode: string | null
  status: LiveBridgeSessionStatus
  paired: boolean
  lastSeq: number
  error: string | null
  reconnecting?: boolean
  reconnectAttempt?: number
  maxReconnectAttempts?: number
  snapshotWarnings?: readonly string[]
  autoCommitSimpleQa: boolean
  syncMode: LiveBridgeSyncMode
  syncReviewItems: readonly BridgeSyncReviewItem[]
  pendingCards: readonly BridgePendingCard[]
  missingInfoCards: readonly BridgeMissingInfoCard[]
  filteredChatter: readonly BridgeFilteredChatterItem[]
  wraithStrippedCount: number
  pendingDebouncedCount: number
  simulatorPaired: boolean
  simulatorIsNight: boolean
  guidedConsole: GuidedBridgeConsoleState
  unsavedCustomScriptName?: string | null
  savingScriptToLibrary?: boolean
  onSaveScriptToLibrary?: () => Promise<void>
  onGuidedCommand: (command: GuidedHudCommand) => void
  onSetSyncMode: (mode: LiveBridgeSyncMode, manual?: boolean) => void
  onResolveSyncReview: (
    itemId: string,
    action: BridgeSyncReviewActionId,
  ) => Promise<void> | void
  onOpenConnectModal: () => void
  onRequestDirectSnapshot?: () => void
  onPause: () => void
  onResume: () => void
  onReconnect: () => void
  onDisconnect: () => Promise<void>
  onCloseDrawer: () => void
  onToggleAutoCommit: (next: boolean) => void
  onFlushDebouncer: () => void
  onPairSimulator: () => Promise<boolean>
  onPushSimulatedEvents: (
    events: readonly SimulatorEventPayload[],
  ) => Promise<boolean>
  onCommitPendingCard: (
    card: BridgePendingCard,
    overrideText?: string,
  ) => Promise<void>
  onDismissPendingCard: (cardId: string) => void
  onCommitMissingInfoCard: (card: BridgeMissingInfoCard) => Promise<void>
  onSalvageChatterItem: (item: BridgeFilteredChatterItem) => Promise<void>
}

export function LiveBridgeDrawer({
  match,
  activePhase,
  roomId,
  connectionChannel,
  pairCode,
  status,
  paired,
  lastSeq,
  error,
  reconnecting = false,
  reconnectAttempt,
  maxReconnectAttempts,
  snapshotWarnings,
  autoCommitSimpleQa,
  syncMode,
  syncReviewItems,
  pendingCards,
  missingInfoCards,
  filteredChatter,
  wraithStrippedCount,
  pendingDebouncedCount,
  simulatorPaired,
  simulatorIsNight,
  guidedConsole,
  unsavedCustomScriptName,
  savingScriptToLibrary,
  onSaveScriptToLibrary,
  onGuidedCommand,
  onSetSyncMode,
  onResolveSyncReview,
  onOpenConnectModal,
  onRequestDirectSnapshot,
  onPause,
  onResume,
  onReconnect,
  onDisconnect,
  onCloseDrawer,
  onToggleAutoCommit,
  onFlushDebouncer,
  onPairSimulator,
  onPushSimulatedEvents,
  onCommitPendingCard,
  onDismissPendingCard,
  onCommitMissingInfoCard,
  onSalvageChatterItem,
}: LiveBridgeDrawerProps) {
  const { locale, t } = useLocale('editor')
  const motionOn = useMotionEnabled()
  const [activeTab, setActiveTab] = useState<DrawerTab>('guided')
  const [chatterExpanded, setChatterExpanded] = useState(false)
  const [guideOpen, setGuideOpen] = useState(false)
  const [dismissedWarningsKey, setDismissedWarningsKey] = useState<
    string | null
  >(null)
  const [polishingCardId, setPolishingCardId] = useState<string | null>(null)
  const [cardNoticeById, setCardNoticeById] = useState<Record<string, string>>(
    {},
  )

  const activeWarnings = snapshotWarnings ?? []
  const warningsKey =
    activeWarnings.length > 0 ? activeWarnings.join('\n') : ''
  const showWarningsStrip =
    warningsKey.length > 0 && dismissedWarningsKey !== warningsKey

  const statusDotClass = reconnecting
    ? 'bg-[var(--brass)]'
    : status === 'connected'
      ? 'bg-[var(--crystal)]'
      : status === 'waiting_pair' || status === 'creating'
        ? 'bg-[var(--brass)]'
        : status === 'paused'
          ? 'bg-[var(--ink-muted)]'
          : 'bg-[var(--danger)]'

  const statusText = reconnecting
    ? t('liveBridge.stateReconnecting')
    : status === 'connected'
      ? t('liveBridge.stateConnected')
      : status === 'waiting_pair' || status === 'creating'
        ? t('liveBridge.stateWaiting')
        : status === 'paused'
          ? t('liveBridge.statePaused')
          : status === 'closed' || status === 'error'
            ? t('liveBridge.stateClosed')
            : t('liveBridge.stateDisconnected')

  const reconnectingLabel =
    typeof reconnectAttempt === 'number' &&
    typeof maxReconnectAttempts === 'number' &&
    maxReconnectAttempts > 0
      ? t('liveBridge.reconnectingBadgeWithAttempt', {
          attempt: Math.max(1, reconnectAttempt),
          max: maxReconnectAttempts,
        })
      : t('liveBridge.reconnectingBadge')

  const phaseLabel = activePhase
    ? formatPhaseLabel(activePhase.kind, activePhase.index, locale)
    : undefined

  async function handleAiPolishCommit(card: BridgePendingCard) {
    if (polishingCardId) return
    setPolishingCardId(card.id)
    setCardNoticeById((prev) => {
      const next = { ...prev }
      delete next[card.id]
      return next
    })
    try {
      const polished = await polishLiveBridgeChatWithByok({
        playerName: card.playerName,
        seatNumber:
          card.seatIndex !== undefined ? card.seatIndex + 1 : undefined,
        roleName: card.roleName,
        phaseLabel,
        turns: card.turns,
        locale,
      })
      await onCommitPendingCard(card, polished)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setCardNoticeById((prev) => ({ ...prev, [card.id]: msg }))
    } finally {
      setPolishingCardId(null)
    }
  }

  return (
    <motion.aside
      data-testid="live-bridge-drawer"
      aria-label={t('liveBridge.drawerTitle')}
      initial={motionOn ? { opacity: 0, x: 18 } : false}
      animate={{ opacity: 1, x: 0 }}
      exit={
        motionOn
          ? {
              opacity: 0,
              x: 14,
              pointerEvents: 'none',
              transition: motionExitTransition(true, 0.15),
            }
          : { opacity: 0, pointerEvents: 'none' }
      }
      transition={motionSpring(motionOn, MOTION_SPRINGS.gentle)}
      className="grimoire-sheet relative flex max-h-[calc(100vh-5.5rem)] flex-col overflow-hidden rounded-[2px] border border-[var(--brass)]/75 bg-[var(--bg-elevated)] lg:sticky lg:top-14"
    >
      <TarotCornerBrackets />

      {/* Top Status & Control Bar */}
      <div className="relative z-10 shrink-0 border-b border-[var(--line)] bg-[var(--bg-panel)] px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className={`size-2 shrink-0 rounded-full ${statusDotClass}`}
            />
            <h3 className="heading-section truncate text-xs font-semibold text-[var(--ink)]">
              {t('liveBridge.drawerTitle')}
            </h3>
            <span
              data-testid="live-bridge-drawer-status"
              className="shrink-0 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]"
            >
              {statusText}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              data-testid="live-bridge-open-guide-btn"
              onClick={() => setGuideOpen(true)}
              aria-label={t('liveBridge.guide.openBtnAria')}
              className="btn-secondary min-h-6 shrink-0 border-[var(--brass)]/70 px-2 py-0.5 text-[10px] text-[var(--ink)]"
            >
              {t('liveBridge.guide.openBtn')}
            </button>
            <button
              type="button"
              onClick={onCloseDrawer}
              aria-label={t('liveBridge.collapseAria')}
              className="btn-ghost min-h-6 shrink-0 px-1.5 text-xs text-[var(--ink-muted)]"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 text-[10px] text-[var(--ink-muted)]">
          <span className="font-mono tabular-nums">
            {connectionChannel === 'direct'
              ? t('liveBridge.directChannelLabel')
              : roomId
                ? t('liveBridge.roomShort', { id: roomId.slice(0, 8) })
                : t('liveBridge.stateDisconnected')}
            {lastSeq > 0
              ? ` · ${t('liveBridge.lastAppliedSeq', { seq: lastSeq })}`
              : ''}
          </span>
          <div className="flex flex-wrap items-center gap-1">
            {connectionChannel === 'direct' && onRequestDirectSnapshot ? (
              <button
                type="button"
                data-testid="live-bridge-direct-snapshot-btn"
                title={t('liveBridge.directAlignGrimoireTitle')}
                onClick={onRequestDirectSnapshot}
                className="btn-secondary min-h-6 border-[var(--crystal)]/75 bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] font-semibold text-[var(--crystal)]"
              >
                {t('liveBridge.directAlignGrimoireBtn')}
              </button>
            ) : null}
            <button
              type="button"
              data-testid="live-bridge-drawer-pair-btn"
              onClick={onOpenConnectModal}
              className="btn-secondary min-h-6 px-2 py-0.5 text-[10px]"
            >
              {t('liveBridge.pairCodeBtn')}
            </button>
            {roomId || connectionChannel === 'direct' ? (
              status === 'paused' ? (
                <button
                  type="button"
                  data-testid="live-bridge-resume-btn"
                  onClick={onResume}
                  className="btn-secondary min-h-6 px-2 py-0.5 text-[10px] text-[var(--crystal)]"
                >
                  {t('liveBridge.resumeBtn')}
                </button>
              ) : (status === 'closed' || status === 'error') && roomId ? (
                <button
                  type="button"
                  data-testid="live-bridge-reconnect-btn"
                  onClick={onReconnect}
                  className="btn-secondary min-h-6 px-2 py-0.5 text-[10px] text-[var(--accent)]"
                >
                  {t('liveBridge.reconnectBtn')}
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="live-bridge-pause-btn"
                  onClick={onPause}
                  className="btn-secondary min-h-6 px-2 py-0.5 text-[10px]"
                >
                  {t('liveBridge.pauseBtn')}
                </button>
              )
            ) : null}
            {roomId || connectionChannel === 'direct' ? (
              <button
                type="button"
                data-testid="live-bridge-disconnect-btn"
                onClick={() => void onDisconnect()}
                className="btn-ghost min-h-6 px-1.5 py-0.5 text-[10px] text-[var(--danger)]"
              >
                {t('liveBridge.disconnectBtn')}
              </button>
            ) : null}
          </div>
        </div>

        {reconnecting ? (
          <div
            role="status"
            data-testid="live-bridge-reconnecting-badge"
            className="mt-1.5 flex items-center gap-1.5 rounded-[2px] border border-[var(--brass)]/80 bg-[var(--bg-elevated)] px-2 py-1 text-[10.5px] font-medium text-[var(--accent)]"
          >
            <span
              aria-hidden="true"
              className="size-1.5 shrink-0 rotate-45 bg-[var(--brass)]"
            />
            <span className="min-w-0 leading-snug tabular-nums">
              {reconnectingLabel}
            </span>
          </div>
        ) : null}

        {error ? (
          <p className="mt-1.5 text-[10px] text-[var(--danger)]">{error}</p>
        ) : null}

        {/* Sync Mode Toggle Bar: Base Setup vs Review Changes */}
        <div className="mt-2 flex flex-col gap-1 border-t border-[var(--line)]/75 pt-2">
          <div className="flex items-center gap-2">
            <span className="shrink-0 text-[10px] font-semibold text-[var(--ink-muted)]">
              {t('liveBridge.syncMode.ruleLabel')}
            </span>
            <div
              data-testid="live-bridge-mode-toggle"
              role="group"
              aria-label={t('liveBridge.syncMode.ariaLabel')}
              className="grid min-w-0 flex-1 grid-cols-2 gap-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] p-0.5"
            >
              <button
                type="button"
                data-testid="live-bridge-mode-calibration"
                aria-pressed={syncMode === 'setup_calibration'}
                onClick={() => onSetSyncMode('setup_calibration', true)}
                className={`min-h-6 rounded-[2px] border px-2 py-0.5 text-[10.5px] transition-colors ${
                  syncMode === 'setup_calibration'
                    ? 'border-[var(--brass)] bg-[var(--brass)] font-semibold text-[#FBF8F0]'
                    : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {t('liveBridge.syncMode.calibration')}
              </button>
              <button
                type="button"
                data-testid="live-bridge-mode-recording"
                aria-pressed={syncMode === 'live_recording'}
                onClick={() => onSetSyncMode('live_recording', true)}
                className={`min-h-6 rounded-[2px] border px-2 py-0.5 text-[10.5px] transition-colors ${
                  syncMode === 'live_recording'
                    ? 'border-[var(--crystal)] bg-[var(--crystal)] font-semibold text-[#FBF8F0]'
                    : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {t('liveBridge.syncMode.recording')}
              </button>
            </div>
          </div>
          <p
            data-testid="live-bridge-mode-hint"
            className="text-[10px] leading-snug text-[var(--ink-muted)]"
          >
            {syncMode === 'setup_calibration'
              ? t('liveBridge.syncMode.calibrationHint')
              : t('liveBridge.syncMode.recordingHint')}
          </p>
        </div>

        {/* 2-Tab Switcher: Guided Console vs Review / Passive Inbox */}
        <LayoutGroup id="live-bridge-drawer-tabs">
          <div
            role="tablist"
            aria-label={t('liveBridge.tabs.ariaLabel')}
            className="mt-2 grid grid-cols-2 border-t border-[var(--line)]/75 pt-1"
          >
            {(
              [
                ['guided', t('liveBridge.tabs.guided'), 0],
                [
                  'passive',
                  t('liveBridge.tabs.passive'),
                  syncReviewItems.length + pendingCards.length,
                ],
              ] as const
            ).map(([tabId, label, badgeCount]) => {
              const active = activeTab === tabId
              return (
                <button
                  key={tabId}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`live-bridge-tab-${tabId}`}
                  onClick={() => setActiveTab(tabId)}
                  className={`relative flex min-h-8 items-center justify-center gap-1.5 px-2 py-1 text-xs transition-colors ${
                    active
                      ? 'font-semibold text-[var(--ink)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span className="truncate">{label}</span>
                  {badgeCount > 0 ? (
                    <span className="rounded-[2px] border border-[var(--accent)]/60 bg-[var(--bg-elevated)] px-1 py-0.2 text-[10px] font-semibold text-[var(--accent)] tabular-nums">
                      {badgeCount}
                    </span>
                  ) : null}
                  {active ? (
                    <motion.span
                      layoutId="live-bridge-drawer-tab-underline"
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-2 bottom-0 h-[2px] bg-[var(--accent)]"
                      transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                    />
                  ) : null}
                </button>
              )
            })}
          </div>
        </LayoutGroup>
      </div>

      {/* Scrollable Body */}
      <div className="relative z-10 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
        {/* Dismissible snapshot warnings notice strip */}
        <AnimatePresence initial={false}>
          {showWarningsStrip ? (
            <motion.div
              key="snapshot-warnings-strip"
              role="status"
              data-testid="live-bridge-snapshot-warnings"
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
              className="flex flex-col gap-1.5 rounded-[2px] border border-[var(--brass)]/80 bg-[var(--bg-panel)] px-2.5 py-2 text-[11px] text-[var(--ink)]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-semibold text-[var(--ink)]">
                  <span
                    aria-hidden="true"
                    className="size-1.5 shrink-0 rotate-45 bg-[var(--brass)]"
                  />
                  <span>{t('liveBridge.snapshotWarningsTitle')}</span>
                </span>
                <button
                  type="button"
                  data-testid="live-bridge-dismiss-warnings-btn"
                  aria-label={t('liveBridge.dismissWarningsAria')}
                  onClick={() => setDismissedWarningsKey(warningsKey)}
                  className="btn-ghost min-h-5 shrink-0 px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)]"
                >
                  {t('liveBridge.dismissBtn')}
                </button>
              </div>
              <ul className="flex flex-col gap-1 pl-3 text-[10.5px] leading-snug text-[var(--ink-muted)]">
                {activeWarnings.map((warning, idx) => (
                  <li key={`${idx}-${warning}`} className="list-disc">
                    {warning}
                  </li>
                ))}
              </ul>
            </motion.div>
          ) : null}
        </AnimatePresence>

        {/* Unsaved custom script banner */}
        {unsavedCustomScriptName && onSaveScriptToLibrary ? (
          <div
            data-testid="live-bridge-unsaved-script-banner"
            className="flex items-center justify-between gap-2 rounded-[2px] border border-[var(--brass)] bg-[var(--bg-panel)] px-2.5 py-2 text-[11px] text-[var(--ink)]"
          >
            <span className="min-w-0 leading-snug">
              {t('liveBridge.unsavedCustomScriptNotice', {
                name: unsavedCustomScriptName,
              })}
            </span>
            <button
              type="button"
              disabled={savingScriptToLibrary}
              data-testid="live-bridge-save-script-btn"
              onClick={() => void onSaveScriptToLibrary()}
              className="btn-secondary min-h-6 shrink-0 border-[var(--brass)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)] disabled:opacity-50"
            >
              {savingScriptToLibrary
                ? t('liveBridge.savingCustomScriptBtn')
                : t('liveBridge.saveCustomScriptBtn')}
            </button>
          </div>
        ) : null}

        {/* Debouncer notice bar (always visible when buffering) */}
        <AnimatePresence initial={false}>
          {pendingDebouncedCount > 0 ? (
            <motion.div
              key="debounce-notice"
              data-testid="live-bridge-debounce-banner"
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
              className="flex items-center justify-between gap-2 rounded-[2px] border border-[var(--brass)] bg-[var(--bg-panel)] px-2.5 py-2 text-[11px] text-[var(--ink)]"
            >
              <span className="min-w-0 leading-snug">
                {t('liveBridge.pendingDebounceNotice', {
                  count: pendingDebouncedCount,
                })}
              </span>
              <button
                type="button"
                data-testid="live-bridge-flush-debounce-btn"
                onClick={onFlushDebouncer}
                className="btn-secondary min-h-6 shrink-0 border-[var(--brass)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)]"
              >
                {t('liveBridge.flushDebounceBtn')}
              </button>
            </motion.div>
          ) : null}
        </AnimatePresence>

        <AnimatePresence mode="popLayout" initial={false}>
          {activeTab === 'guided' ? (
            <motion.div
              key="drawer-tab-guided"
              initial={motionOn ? { opacity: 0, y: 4 } : false}
              animate={{ opacity: 1, y: 0 }}
              exit={
                motionOn
                  ? {
                      opacity: 0,
                      y: -4,
                      pointerEvents: 'none',
                      transition: motionExitTransition(true, 0.13),
                    }
                  : { opacity: 0, pointerEvents: 'none' }
              }
              transition={motionTransition(motionOn, 0.18)}
              className="min-w-0"
            >
              <LiveBridgeGuidedConsole
                match={match}
                directConnected={connectionChannel === 'direct' && paired}
                queue={guidedConsole.queue}
                players={guidedConsole.players}
                selectedPlayerId={guidedConsole.selectedPlayerId}
                activeItem={guidedConsole.activeItem}
                activeDraft={guidedConsole.activeDraft}
                activeSlotMeta={guidedConsole.activeSlotMeta}
                activeTruthHint={guidedConsole.activeTruthHint}
                activeOutput={guidedConsole.activeOutput}
                truthPrefillLabel={guidedConsole.truthPrefillLabel}
                waitingPlayerIds={guidedConsole.waitingPlayerIds}
                sendingPrompt={guidedConsole.sendingPrompt}
                committing={guidedConsole.committing}
                onCommand={onGuidedCommand}
              />
            </motion.div>
          ) : (
            <motion.div
              key="drawer-tab-passive"
              initial={motionOn ? { opacity: 0, y: 4 } : false}
              animate={{ opacity: 1, y: 0 }}
              exit={
                motionOn
                  ? {
                      opacity: 0,
                      y: -4,
                      pointerEvents: 'none',
                      transition: motionExitTransition(true, 0.13),
                    }
                  : { opacity: 0, pointerEvents: 'none' }
              }
              transition={motionTransition(motionOn, 0.18)}
              className="flex min-w-0 flex-col gap-3"
            >
              {/* Auto-commit simple Q&A toggle (default OFF) */}
              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-[11px] text-[var(--ink)]">
                <span
                  className="min-w-0 truncate"
                  title={t('liveBridge.autoCommitHint')}
                >
                  {t('liveBridge.autoCommitLabel')}
                </span>
                <input
                  type="checkbox"
                  checked={autoCommitSimpleQa}
                  data-testid="live-bridge-auto-commit-toggle"
                  onChange={(e) => onToggleAutoCommit(e.target.checked)}
                  className="size-3.5 shrink-0 accent-[var(--accent)]"
                />
              </label>

              {/* Built-in Stage 1 Simulator (DEV only) */}
              {import.meta.env.DEV && roomId ? (
                <LiveBridgeSimulatorBar
                  roomId={roomId}
                  pairCode={pairCode}
                  simulatorPaired={simulatorPaired || paired}
                  simulatorIsNight={simulatorIsNight}
                  pendingDebouncedCount={pendingDebouncedCount}
                  onPairSimulator={onPairSimulator}
                  onPushSimulatedEvents={onPushSimulatedEvents}
                  onFlushDebouncer={onFlushDebouncer}
                />
              ) : null}

              {/* Section 0: Pending Grimoire State Review Cards */}
              <section
                data-testid="live-bridge-sync-review-section"
                className="flex flex-col gap-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ink)]">
                    <span
                      aria-hidden="true"
                      className="size-1.5 rotate-45 bg-[var(--brass)]"
                    />
                    <span>{t('liveBridge.syncReview.sectionTitle')}</span>
                  </h4>
                  <span className="text-[10px] text-[var(--ink-muted)] tabular-nums">
                    {syncReviewItems.length}
                  </span>
                </div>

                {syncReviewItems.length === 0 ? (
                  <p className="rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-panel)]/55 px-2.5 py-2 text-[11px] text-[var(--ink-muted)]">
                    {t('liveBridge.syncReview.empty')}
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    <AnimatePresence mode="popLayout" initial={false}>
                      {syncReviewItems.map((item) => (
                        <motion.article
                          key={item.id}
                          layout="position"
                          data-testid={`sync-review-item-${item.id}`}
                          initial={motionOn ? { opacity: 0, y: 6 } : false}
                          animate={{ opacity: 1, y: 0 }}
                          exit={
                            motionOn
                              ? {
                                  opacity: 0,
                                  scale: 0.98,
                                  transition: motionExitTransition(true, 0.14),
                                }
                              : { opacity: 0 }
                          }
                          transition={motionTransition(motionOn, 0.2)}
                          className="flex flex-col gap-1.5 rounded-[2px] border border-[var(--brass)]/65 bg-[var(--bg-panel)] p-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="text-xs font-semibold text-[var(--ink)]">
                              {item.title}
                            </span>
                            <span className="shrink-0 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.2 text-[9.5px] font-medium text-[var(--brass)]">
                              {t(`liveBridge.syncReview.kinds.${item.kind}`)}
                            </span>
                          </div>
                          <p className="text-[11px] leading-snug text-[var(--ink-muted)]">
                            {item.detail}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {item.actions.map((act) => {
                              const btnClass =
                                act.tone === 'primary'
                                  ? 'btn-primary min-h-7 px-2.5 py-1 text-[11px]'
                                  : act.tone === 'ghost'
                                    ? 'btn-ghost ml-auto min-h-7 px-2 py-1 text-[11px] text-[var(--ink-muted)]'
                                    : 'btn-secondary min-h-7 px-2.5 py-1 text-[11px]'
                              return (
                                <button
                                  key={act.id}
                                  type="button"
                                  data-testid={`sync-review-action-${act.id}`}
                                  onClick={() =>
                                    void onResolveSyncReview(item.id, act.id)
                                  }
                                  className={btnClass}
                                >
                                  {act.label}
                                </button>
                              )
                            })}
                          </div>
                        </motion.article>
                      ))}
                    </AnimatePresence>
                  </div>
                )}
              </section>

              {/* Section 1: Pending Action Cards */}
        <section
          data-testid="live-bridge-pending-section"
          className="flex flex-col gap-2"
        >
          <div className="flex items-center justify-between gap-2">
            <h4 className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ink)]">
              <span
                aria-hidden="true"
                className="size-1.5 rotate-45 bg-[var(--accent)]"
              />
              <span>{t('liveBridge.sectionPendingTitle')}</span>
            </h4>
            <span className="text-[10px] text-[var(--ink-muted)] tabular-nums">
              {pendingCards.length}
            </span>
          </div>

          {pendingCards.length === 0 ? (
            <p className="rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-panel)]/55 px-2.5 py-2 text-[11px] text-[var(--ink-muted)]">
              {t('liveBridge.sectionPendingEmpty')}
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              <AnimatePresence mode="popLayout" initial={false}>
                {pendingCards.map((card) => {
                  const seatPrefix =
                    card.seatIndex !== undefined ? `${card.seatIndex + 1}号 ` : ''
                  const hasInterference =
                    (card.truthHint?.interferenceWarnings.length ?? 0) > 0
                  const cardNotice = cardNoticeById[card.id]
                  const isPolishing = polishingCardId === card.id
                  return (
                    <motion.article
                      key={card.id}
                      layout="position"
                      data-testid={`live-bridge-pending-card-${card.id}`}
                      initial={motionOn ? { opacity: 0, y: 6 } : false}
                      animate={{ opacity: 1, y: 0 }}
                      exit={
                        motionOn
                          ? {
                              opacity: 0,
                              scale: 0.98,
                              transition: motionExitTransition(true, 0.14),
                            }
                          : { opacity: 0 }
                      }
                      transition={motionTransition(motionOn, 0.2)}
                      className="flex flex-col gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-[var(--ink)]">
                            {seatPrefix}
                            {card.playerName}
                          </span>
                          {card.roleName ? (
                            <span className="shrink-0 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.2 text-[10px] text-[var(--crystal)]">
                              {card.roleName}
                            </span>
                          ) : null}
                        </div>
                        {card.needsByokPolish ? (
                          <span className="shrink-0 rounded-[2px] border border-[var(--brass)]/70 bg-[var(--bg-elevated)] px-1.5 py-0.2 text-[10px] text-[var(--brass)]">
                            {t('liveBridge.needsAiHint')}
                          </span>
                        ) : null}
                      </div>

                      {/* Raw Q&A Bubbles */}
                      <div className="flex flex-col gap-1 border-l-2 border-[var(--line)] pl-2 text-[11px]">
                        {card.turns.map((turn) => (
                          <div
                            key={turn.seq}
                            className={`rounded-[2px] px-2 py-1 leading-snug ${
                              turn.direction === 'st_to_player'
                                ? 'bg-[var(--bg-elevated)] text-[var(--crystal)]'
                                : 'bg-[var(--bg-deep)]/60 text-[var(--ink)]'
                            }`}
                          >
                            <span className="mr-1 font-semibold">
                              {turn.senderName}:
                            </span>
                            <span>{turn.text}</span>
                          </div>
                        ))}
                      </div>

                      {/* Truth / Poison Interference Hint */}
                      {card.truthHint ? (
                        <div
                          data-testid="live-bridge-truth-hint"
                          className={`rounded-[2px] border px-2 py-1 text-[10.5px] leading-snug ${
                            hasInterference
                              ? 'border-[var(--accent)]/60 bg-[var(--bg-elevated)] text-[var(--accent)]'
                              : 'border-[var(--crystal)]/45 bg-[var(--bg-elevated)] text-[var(--crystal)]'
                          }`}
                        >
                          <span className="font-semibold">
                            {t('liveBridge.truthHintPrefix')}
                          </span>
                          <span>{card.truthHint.summary}</span>
                          {hasInterference ? (
                            <span className="ml-1.5 inline-block rounded-[2px] border border-[var(--accent)]/55 px-1 py-0.2 text-[9.5px] font-semibold text-[var(--accent)]">
                              {t('liveBridge.poisonedWarning')}
                            </span>
                          ) : null}
                        </div>
                      ) : null}

                      {/* Prefilled Standard Text */}
                      <div className="rounded-[2px] border border-[var(--line)]/80 bg-[var(--bg-elevated)] px-2 py-1.5 text-xs leading-snug text-[var(--ink)]">
                        <EventLogText
                          text={card.suggestedText}
                          roles={match.script.roles}
                          players={match.players}
                        />
                      </div>

                      {cardNotice ? (
                        <p
                          role="status"
                          data-testid="live-bridge-ai-notice"
                          className="text-[10.5px] leading-snug text-[var(--accent)]"
                        >
                          {cardNotice}
                        </p>
                      ) : null}

                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <button
                          type="button"
                          data-testid="live-bridge-commit-card-btn"
                          onClick={() => void onCommitPendingCard(card)}
                          className="btn-primary min-h-7 px-2.5 py-1 text-[11px]"
                        >
                          {t('liveBridge.writeLogBtn')}
                        </button>
                        {card.needsByokPolish ? (
                          <button
                            type="button"
                            disabled={isPolishing}
                            data-testid="live-bridge-ai-polish-btn"
                            onClick={() => void handleAiPolishCommit(card)}
                            className="btn-secondary min-h-7 border-[var(--brass)] px-2.5 py-1 text-[11px] text-[var(--ink)]"
                          >
                            {isPolishing
                              ? t('liveBridge.aiPolishing')
                              : t('liveBridge.aiPolishWriteBtn')}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          data-testid="live-bridge-dismiss-card-btn"
                          onClick={() => onDismissPendingCard(card.id)}
                          className="btn-ghost ml-auto min-h-7 px-2 py-1 text-[11px] text-[var(--ink-muted)]"
                        >
                          {t('liveBridge.ignoreBtn')}
                        </button>
                      </div>
                    </motion.article>
                  )
                })}
              </AnimatePresence>
            </div>
          )}
        </section>

        {/* Section 2: Missing Night Info Roles */}
        {activePhase?.kind === 'night' ? (
          <section
            data-testid="live-bridge-missing-section"
            className="flex flex-col gap-2 border-t border-[var(--line)]/80 pt-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ink)]">
                <span
                  aria-hidden="true"
                  className="size-1.5 rotate-45 bg-[var(--crystal)]"
                />
                <span>{t('liveBridge.sectionMissingTitle')}</span>
              </h4>
              <span className="text-[10px] text-[var(--ink-muted)] tabular-nums">
                {missingInfoCards.length}
              </span>
            </div>

            {missingInfoCards.length === 0 ? (
              <p className="rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-panel)]/55 px-2.5 py-2 text-[11px] text-[var(--ink-muted)]">
                {t('liveBridge.sectionMissingEmpty')}
              </p>
            ) : (
              <div className="flex flex-col gap-1.5">
                <AnimatePresence mode="popLayout" initial={false}>
                  {missingInfoCards.map((card) => (
                    <motion.div
                      key={card.id}
                      layout="position"
                      data-testid={`live-bridge-missing-card-${card.playerId}`}
                      initial={motionOn ? { opacity: 0, y: 4 } : false}
                      animate={{ opacity: 1, y: 0 }}
                      exit={
                        motionOn
                          ? {
                              opacity: 0,
                              transition: motionExitTransition(true, 0.14),
                            }
                          : { opacity: 0 }
                      }
                      transition={motionTransition(motionOn, 0.18)}
                      className="flex flex-col gap-1.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5 text-xs">
                          <span className="truncate font-semibold text-[var(--ink)]">
                            {card.seatIndex + 1}号 {card.playerName}
                          </span>
                          <span className="shrink-0 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.2 text-[10px] text-[var(--crystal)]">
                            {card.roleName}
                          </span>
                        </div>
                        <button
                          type="button"
                          data-testid="live-bridge-missing-insert-btn"
                          onClick={() => void onCommitMissingInfoCard(card)}
                          className="btn-secondary min-h-6 shrink-0 px-2 py-0.5 text-[10.5px]"
                        >
                          {t('liveBridge.quickInsertBtn')}
                        </button>
                      </div>
                      {card.truthHint ? (
                        <p className="text-[10.5px] leading-snug text-[var(--ink-muted)]">
                          <span className="font-medium text-[var(--crystal)]">
                            {t('liveBridge.truthHintPrefix')}
                          </span>
                          {card.truthHint.summary}
                        </p>
                      ) : null}
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            )}
          </section>
        ) : null}

        {/* Section 3: Collapsible Filtered Chatter */}
        <section
          data-testid="live-bridge-chatter-section"
          className="flex flex-col gap-1.5 border-t border-[var(--line)]/80 pt-2.5"
        >
          <button
            type="button"
            data-testid="live-bridge-chatter-toggle"
            aria-expanded={chatterExpanded}
            onClick={() => setChatterExpanded((v) => !v)}
            className="flex items-center justify-between gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-left text-[11px] font-medium text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)]"
          >
            <span>
              {t('liveBridge.sectionChatterTitle', {
                count: filteredChatter.length,
              })}
            </span>
            <span aria-hidden="true" className="text-[10px]">
              {chatterExpanded ? '▴' : '▾'}
            </span>
          </button>

          {wraithStrippedCount > 0 ? (
            <p
              data-testid="live-bridge-wraith-count"
              className="px-1 text-[10px] text-[var(--ink-muted)] tabular-nums"
            >
              {t('liveBridge.wraithStrippedCount', {
                count: wraithStrippedCount,
              })}
            </p>
          ) : null}

          <AnimatePresence initial={false}>
            {chatterExpanded ? (
              <motion.div
                key="chatter-list"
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
                className="flex flex-col gap-1.5"
              >
                {filteredChatter.length === 0 ? (
                  <p className="px-1 py-1 text-[11px] text-[var(--ink-muted)]">
                    {t('liveBridge.chatterEmpty')}
                  </p>
                ) : (
                  filteredChatter.map((item) => (
                    <div
                      key={item.id}
                      data-testid={`live-bridge-chatter-item-${item.seq}`}
                      className="flex flex-col gap-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 px-2.5 py-2 text-[11px]"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate font-medium text-[var(--ink)]">
                          {item.seatIndex !== undefined
                            ? `${item.seatIndex + 1}号 `
                            : ''}
                          {item.playerName}
                          {item.roleName ? ` · ${item.roleName}` : ''}
                        </span>
                        <span className="shrink-0 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.2 text-[9.5px] text-[var(--ink-muted)]">
                          {t(`liveBridge.filterReasons.${item.reason}`)}
                        </span>
                      </div>
                      <p className="leading-snug text-[var(--ink-muted)]">
                        {item.text}
                      </p>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          data-testid="live-bridge-salvage-chatter-btn"
                          onClick={() => void onSalvageChatterItem(item)}
                          className="btn-secondary min-h-6 px-2 py-0.5 text-[10px]"
                        >
                          {t('liveBridge.salvageBtn')}
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </motion.div>
            ) : null}
          </AnimatePresence>
        </section>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <LiveBridgeGuideModal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
      />
    </motion.aside>
  )
}
