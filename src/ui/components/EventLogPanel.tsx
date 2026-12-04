import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  EventImageAttachment,
  ManualPlayerStatusOverrides,
  Match,
  StatusPatch,
  UpdateEventPatch,
} from '@/domain'
import { formatPhaseLabel } from '@/domain'
import { readEventImages } from '@/lib/imageAttachments'
import { derivePlayerTimeline } from '@/lib/playerTimeline'
import { deriveLivePlayerStatuses } from '@/lib/playerStatusSync'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { useRecordComposer } from '../hooks/useRecordComposer'
import { isPlayerActorOrTargetId } from '../lib/groupRecordActions'
import {
  resolveSelectedPhaseId,
  syncSelectedPhaseAfterListChange,
} from '../lib/recordFlowHistory'
import { EditEventModal } from './EditEventModal'
import { EventLogText } from './EventLogText'
import { PhaseComposer } from './PhaseComposer'
import { PhaseTimeline } from './PhaseTimeline'
import { SeatingStatusPanel } from './SeatingStatusPanel'

interface EventLogPanelProps {
  match: Match
  onAdvancePhase: () => void
  onRemovePhase: (phaseId: string) => void
  onRemoveEvent: (eventId: string) => void
  onReorderEvent: (
    eventId: string,
    targetPhaseId: string,
    targetIndex: number,
  ) => void
  onUpdateEvent: (eventId: string, patch: UpdateEventPatch) => void
  onUpdateStatusOverrides?: (overrides: ManualPlayerStatusOverrides) => void
  onRecordEvent: (input: {
    typeId: string
    text?: string
    phaseId: string
    actorPlayerIds?: string[]
    targetPlayerIds?: string[]
    payload?: Record<string, unknown>
    images?: EventImageAttachment[]
    statusApply?: StatusPatch[]
  }) => void
}

export function EventLogPanel({
  match,
  onAdvancePhase,
  onRemovePhase,
  onRemoveEvent,
  onReorderEvent,
  onUpdateEvent,
  onUpdateStatusOverrides,
  onRecordEvent,
}: EventLogPanelProps) {
  const [editingEventId, setEditingEventId] = useState<string | null>(null)
  const [pendingDeleteEventId, setPendingDeleteEventId] = useState<
    string | null
  >(null)
  const [pendingDeletePhaseId, setPendingDeletePhaseId] = useState<
    string | null
  >(null)
  const [lightboxImage, setLightboxImage] =
    useState<EventImageAttachment | null>(null)

  const eventsByPhase = useMemo(() => {
    return match.phases.map((phase) => ({
      phase,
      events: match.events.filter((e) => e.phaseId === phase.id),
    }))
  }, [match])

  const [selectedPhaseId, setSelectedPhaseId] = useState<string | null>(
    () => match.phases[match.phases.length - 1]?.id ?? null,
  )
  const prevPhaseIdsRef = useRef<string[]>(match.phases.map((p) => p.id))

  useEffect(() => {
    const nextIds = match.phases.map((p) => p.id)
    const prevIds = prevPhaseIdsRef.current
    prevPhaseIdsRef.current = nextIds
    setSelectedPhaseId((cur) =>
      syncSelectedPhaseAfterListChange({
        currentSelectedPhaseId: cur,
        prevPhaseIds: prevIds,
        nextPhaseIds: nextIds,
      }),
    )
  }, [match.phases])

  const lastPhaseId = match.phases[match.phases.length - 1]?.id
  const canDeleteLast = match.phases.length > 1

  const effectiveSelectedPhaseId = resolveSelectedPhaseId(
    selectedPhaseId,
    match.phases,
  )
  const selectedPhase = effectiveSelectedPhaseId
    ? match.phases.find((p) => p.id === effectiveSelectedPhaseId)
    : undefined

  const timeline = useMemo(() => derivePlayerTimeline(match), [match])
  const liveStatusSync = useMemo(
    () => deriveLivePlayerStatuses(match, timeline),
    [match, timeline],
  )

  const {
    state: composerState,
    dispatch,
    handleSeatClick,
    handleSelectDraftImages,
    activePhasePlayers,
    sortedPlayers,
    cognitiveOverrideRoles,
    groupedScriptRoles,
    customTextActions,
    finalCustomPreview,
    pendingPlayer,
    pendingPlayerEffectiveRole,
    pendingAbilityReport,
    chooseConditionEval,
    inPlayRoleIds,
    learnNumberSuffixChips,
    seatSelectionMode,
    previewText,
    previewIcons,
  } = useRecordComposer({
    match,
    timeline,
    defaultPhaseId: effectiveSelectedPhaseId,
    onRecordEvent,
  })

  const isDesktop = useMediaQuery('(min-width: 1024px)')

  const composer = composerState.session
  const activePhase = composer
    ? match.phases.find((p) => p.id === composer.phaseId)
    : undefined

  const isPlayerLockedCustom = Boolean(
    composer?.mode === 'custom' && composer.lockedActorPlayerId,
  )
  const isActorLocked = Boolean(
    composer?.lockedActorGroupId || composer?.lockedActorPlayerId,
  )
  const selectedActorId =
    composerState.actorIds[composerState.actorSlotIndex] ?? ''
  const selectedTargetId =
    composerState.targetIds[composerState.targetSlotIndex] ?? ''
  const selectedPlayerId = isPlayerLockedCustom
    ? composer?.lockedActorPlayerId
    : composerState.pickField === 'actor' && !isActorLocked
      ? isPlayerActorOrTargetId(selectedActorId)
        ? selectedActorId
        : undefined
      : isPlayerActorOrTargetId(selectedTargetId)
        ? selectedTargetId
        : undefined

  const pendingDeleteEvent = pendingDeleteEventId
    ? match.events.find((e) => e.id === pendingDeleteEventId)
    : undefined

  const pendingDeletePhase = pendingDeletePhaseId
    ? match.phases.find((p) => p.id === pendingDeletePhaseId)
    : undefined
  const pendingDeletePhaseEventCount = pendingDeletePhase
    ? match.events.filter((e) => e.phaseId === pendingDeletePhase.id).length
    : 0

  const editingEvent = editingEventId
    ? match.events.find((e) => e.id === editingEventId)
    : undefined

  useEffect(() => {
    if (
      !composer &&
      !pendingDeleteEventId &&
      !pendingDeletePhaseId &&
      !lightboxImage
    ) {
      return
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (lightboxImage) {
        setLightboxImage(null)
        return
      }
      if (pendingDeleteEventId) {
        setPendingDeleteEventId(null)
        return
      }
      if (pendingDeletePhaseId) {
        setPendingDeletePhaseId(null)
        return
      }
      dispatch({ type: 'CLOSE_COMPOSER' })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [
    composer,
    pendingDeleteEventId,
    pendingDeletePhaseId,
    lightboxImage,
    dispatch,
  ])

  return (
    <div className="flex flex-col gap-0 lg:grid lg:grid-cols-[minmax(17.5rem,22rem)_minmax(0,1fr)] lg:items-start lg:gap-5 xl:grid-cols-[minmax(20.5rem,27.5rem)_minmax(0,1fr)]">
      <div className="sticky top-11 z-10 mb-3 lg:top-14 lg:mb-0 lg:self-start">
        <SeatingStatusPanel
          match={match}
          effectivePlayers={timeline.latestPlayers}
          initialPlayers={timeline.initialPlayers}
          selectedPlayerId={selectedPlayerId || undefined}
          seatSelectionMode={isDesktop ? seatSelectionMode : null}
          onCancelSeatSelection={() => dispatch({ type: 'CANCEL_SEAT_SELECTION' })}
          onUpdateStatusOverrides={onUpdateStatusOverrides}
          pickFieldLabel={
            isDesktop && seatSelectionMode?.active
              ? seatSelectionMode.prompt
              : !composer
                ? selectedPhase
                  ? `点选记录至「${formatPhaseLabel(selectedPhase.kind, selectedPhase.index)}」`
                  : '点选记录玩家动作'
                : composer.mode === 'record'
                  ? '点选选择玩家动作'
                  : composer.mode === 'image'
                    ? '正在添加图片'
                    : isPlayerLockedCustom
                      ? '点选插入 &玩家引用'
                      : composerState.pickField === 'actor' && !isActorLocked
                        ? composerState.actorIds.length === 0
                          ? '点选填入行动者（先点 + 添加）'
                          : `点选填入行动者 ${composerState.actorSlotIndex + 1}`
                        : composerState.targetIds.length === 0
                          ? '点选填入目标（先点 + 添加）'
                          : `点选填入目标 ${composerState.targetSlotIndex + 1}`
          }
          onSelectPlayer={(playerId) => {
            if (isDesktop && seatSelectionMode?.active) {
              dispatch({
                type: 'PICK_SEAT_IN_MODE',
                playerId,
                defaultPhaseId: effectiveSelectedPhaseId,
              })
              return
            }
            handleSeatClick(playerId)
          }}
        />
      </div>

      <div className="min-w-0">
        <div
          data-testid="log-composer-toolbar"
          className="mb-4 flex flex-col gap-3 lg:sticky lg:top-14 lg:z-20"
        >
          <div className="grimoire-card flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <label className="flex min-w-0 items-center gap-2 text-xs text-[var(--ink-muted)]">
                <span className="shrink-0">阶段</span>
                <select
                  aria-label="当前录入阶段"
                  value={effectiveSelectedPhaseId ?? ''}
                  onChange={(e) => {
                    const nextId = e.target.value
                    setSelectedPhaseId(nextId)
                    if (composer) {
                      dispatch({ type: 'SET_SESSION_PHASE', phaseId: nextId })
                    }
                  }}
                  className="min-h-9 rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-1 text-xs font-medium text-[var(--ink)]"
                >
                  {match.phases.map((p) => (
                    <option key={p.id} value={p.id}>
                      {formatPhaseLabel(p.kind, p.index)}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['record', '记录'],
                  ['custom', '自定义文本'],
                  ['image', '图片'],
                ] as const
              ).map(([mode, label]) => {
                const active = composer?.mode === mode
                const targetPhaseId =
                  effectiveSelectedPhaseId ?? lastPhaseId ?? match.phases[0]?.id
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={active}
                    disabled={!targetPhaseId}
                    onClick={() => {
                      if (!targetPhaseId) return
                      dispatch({
                        type: 'SWITCH_MODE',
                        phaseId: targetPhaseId,
                        mode,
                      })
                    }}
                    className={`min-h-9 rounded-md border px-2.5 py-1 text-xs font-medium transition touch-manipulation ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent)]/12 text-[var(--accent)]'
                        : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink)] hover:border-[var(--brass)]'
                    }`}
                  >
                    {label}
                  </button>
                )
              })}
              <button
                type="button"
                onClick={onAdvancePhase}
                className="min-h-9 rounded-md bg-[var(--accent)] px-3 py-1 text-xs font-medium text-[#fbf8f0] touch-manipulation hover:bg-[var(--accent-soft)]"
              >
                下一阶段
              </button>
            </div>
          </div>

          {isDesktop && composer && activePhase && (
            <PhaseComposer
              variant="docked"
              hideInlinePlayerGrid
              match={match}
              activePhase={activePhase}
              timeline={timeline}
              liveStatusSync={liveStatusSync}
              state={composerState}
              dispatch={dispatch}
              activePhasePlayers={activePhasePlayers}
              sortedPlayers={sortedPlayers}
              cognitiveOverrideRoles={cognitiveOverrideRoles}
              groupedScriptRoles={groupedScriptRoles}
              customTextActions={customTextActions}
              finalCustomPreview={finalCustomPreview}
              pendingPlayer={pendingPlayer}
              pendingPlayerEffectiveRole={pendingPlayerEffectiveRole}
              pendingAbilityReport={pendingAbilityReport}
              chooseConditionEval={chooseConditionEval}
              inPlayRoleIds={inPlayRoleIds}
              learnNumberSuffixChips={learnNumberSuffixChips}
              previewText={previewText}
              previewIcons={previewIcons}
              onSelectDraftImages={(files) =>
                void handleSelectDraftImages(files)
              }
              onClose={() => dispatch({ type: 'CLOSE_COMPOSER' })}
            />
          )}
        </div>

        <PhaseTimeline
          match={match}
          timeline={timeline}
          eventsByPhase={eventsByPhase}
          effectiveSelectedPhaseId={effectiveSelectedPhaseId}
          lastPhaseId={lastPhaseId}
          canDeleteLast={canDeleteLast}
          onReorderEvent={onReorderEvent}
          onEditEvent={setEditingEventId}
          onRequestDeleteEvent={setPendingDeleteEventId}
          onRequestDeletePhase={setPendingDeletePhaseId}
          onOpenLightbox={setLightboxImage}
        />
      </div>

      {!isDesktop && composer && activePhase && (
        <div
          className="fixed inset-0 z-40 flex items-end justify-center p-3 sm:items-center"
          style={{ background: 'var(--overlay)' }}
          role="presentation"
          onClick={() => dispatch({ type: 'CLOSE_COMPOSER' })}
        >
          <PhaseComposer
            variant="modal"
            hideInlinePlayerGrid={false}
            match={match}
            activePhase={activePhase}
            timeline={timeline}
            liveStatusSync={liveStatusSync}
            state={composerState}
            dispatch={dispatch}
            activePhasePlayers={activePhasePlayers}
            sortedPlayers={sortedPlayers}
            cognitiveOverrideRoles={cognitiveOverrideRoles}
            groupedScriptRoles={groupedScriptRoles}
            customTextActions={customTextActions}
            finalCustomPreview={finalCustomPreview}
            pendingPlayer={pendingPlayer}
            pendingPlayerEffectiveRole={pendingPlayerEffectiveRole}
            pendingAbilityReport={pendingAbilityReport}
            chooseConditionEval={chooseConditionEval}
            inPlayRoleIds={inPlayRoleIds}
            learnNumberSuffixChips={learnNumberSuffixChips}
            previewText={previewText}
            previewIcons={previewIcons}
            onSelectDraftImages={(files) => void handleSelectDraftImages(files)}
            onClose={() => dispatch({ type: 'CLOSE_COMPOSER' })}
          />
        </div>
      )}

      {editingEvent && (
        <EditEventModal
          key={editingEvent.id}
          match={match}
          event={editingEvent}
          playersBeforeEvent={
            timeline.playersBeforeEvent.get(editingEvent.id) ??
            timeline.initialPlayers
          }
          onClose={() => setEditingEventId(null)}
          onSave={(eventId, patch) => {
            onUpdateEvent(eventId, patch)
            setEditingEventId(null)
          }}
        />
      )}

      {pendingDeleteEvent && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center p-3 sm:items-center"
          style={{ background: 'var(--overlay)' }}
          role="presentation"
          onClick={() => setPendingDeleteEventId(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-event-dialog-title"
            className="w-full max-w-sm rounded-xl border border-[var(--line)] bg-[var(--bg-panel)] p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3
              id="delete-event-dialog-title"
              className="text-base font-medium text-[var(--ink)]"
            >
              确认删除这条记录？
            </h3>
            {(pendingDeleteEvent.text ||
              readEventImages(pendingDeleteEvent).length > 0) && (
              <div className="mt-2.5 rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/60 px-3 py-2 text-sm leading-snug text-[var(--ink)]">
                {pendingDeleteEvent.text ? (
                  <EventLogText
                    text={pendingDeleteEvent.text}
                    roles={match.script.roles}
                    players={
                      timeline.playersBeforeEvent.get(pendingDeleteEvent.id) ??
                      timeline.initialPlayers
                    }
                  />
                ) : null}
                {readEventImages(pendingDeleteEvent).length > 0 && (
                  <p className="text-xs text-[var(--ink-muted)]">
                    含 {readEventImages(pendingDeleteEvent).length} 张附图
                  </p>
                )}
              </div>
            )}
            <p className="mt-2.5 text-xs leading-relaxed text-[var(--ink-muted)]">
              删除后无法撤销，相关玩家的角色与阵营状态会按剩余记录重新计算。
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPendingDeleteEventId(null)}
                className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink)] touch-manipulation"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = pendingDeleteEvent.id
                  setPendingDeleteEventId(null)
                  onRemoveEvent(id)
                }}
                className="min-h-10 rounded-md bg-[var(--danger)] px-3 py-2 text-sm font-medium text-white touch-manipulation"
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingDeletePhase && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center p-3 sm:items-center"
          style={{ background: 'var(--overlay)' }}
          role="presentation"
          onClick={() => setPendingDeletePhaseId(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-phase-dialog-title"
            className="w-full max-w-sm rounded-xl border border-[var(--line)] bg-[var(--bg-panel)] p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3
              id="delete-phase-dialog-title"
              className="text-base font-medium text-[var(--ink)]"
            >
              确认删除「{formatPhaseLabel(pendingDeletePhase.kind, pendingDeletePhase.index)}」？
            </h3>
            <p className="mt-2.5 text-xs leading-relaxed text-[var(--ink-muted)]">
              {pendingDeletePhaseEventCount > 0
                ? `该阶段包含 ${pendingDeletePhaseEventCount} 条记录，删除后将一并清除且无法撤销。`
                : '删除后无法撤销，将回到上一个游戏阶段。'}
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPendingDeletePhaseId(null)}
                className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink)] touch-manipulation"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = pendingDeletePhase.id
                  setPendingDeletePhaseId(null)
                  onRemovePhase(id)
                }}
                className="min-h-10 rounded-md bg-[var(--danger)] px-3 py-2 text-sm font-medium text-white touch-manipulation"
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}

      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(15, 17, 21, 0.82)' }}
          role="presentation"
          onClick={() => setLightboxImage(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="图片预览"
            className="relative flex max-h-[90dvh] max-w-[92vw] flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={lightboxImage.dataUrl}
              alt={lightboxImage.caption ?? '日志附图大图'}
              className="max-h-[80dvh] max-w-full rounded-lg bg-black/20 object-contain shadow-2xl"
            />
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              className="min-h-10 rounded-md border border-white/20 bg-black/60 px-4 py-1.5 text-sm text-white touch-manipulation hover:bg-black/80"
            >
              关闭预览
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
