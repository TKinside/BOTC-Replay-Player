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
import { useAppSettings } from '../hooks/useAppSettings'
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
  const { settings } = useAppSettings()
  const [editingEventId, setEditingEventId] = useState<string | null>(null)
  const [pendingDeleteEventId, setPendingDeleteEventId] = useState<
    string | null
  >(null)
  const [pendingDeletePhaseId, setPendingDeletePhaseId] = useState<
    string | null
  >(null)
  const [lightboxImage, setLightboxImage] =
    useState<EventImageAttachment | null>(null)
  const [mobileSeatingOpen, setMobileSeatingOpen] = useState(false)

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
    activeSubject,
    pendingPlayer,
    pendingPlayerEffectiveRole,
    pendingAbilityReport,
    claimedAbilityContext,
    chooseConditionEval,
    inPlayRoleIds,
    learnNumberSuffixChips,
    previewText,
    previewIcons,
  } = useRecordComposer({
    match,
    timeline,
    defaultPhaseId: effectiveSelectedPhaseId,
    onRecordEvent,
  })

  const composer = composerState.session
  const activePhase = composer
    ? match.phases.find((p) => p.id === composer.phaseId)
    : undefined

  const isPlayerLockedCustom = Boolean(
    composer?.mode === 'custom' && composer.lockedActorPlayerId,
  )
  const isActorLocked = Boolean(
    composer?.lockedActorGroupId ||
    composer?.lockedActorPlayerId ||
    (composer?.lockedActorPlayerIds &&
      composer.lockedActorPlayerIds.length > 0),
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
      !mobileSeatingOpen &&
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
      if (composer) {
        dispatch({
          type: 'CLOSE_COMPOSER',
          autoCommit: settings.autoCommitRecordOnClose,
        })
        return
      }
      if (mobileSeatingOpen) {
        setMobileSeatingOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [
    composer,
    mobileSeatingOpen,
    pendingDeleteEventId,
    pendingDeletePhaseId,
    lightboxImage,
    dispatch,
    settings.autoCommitRecordOnClose,
  ])

  const pickFieldLabel = !composer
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

  const targetPhaseId =
    effectiveSelectedPhaseId ?? lastPhaseId ?? match.phases[0]?.id
  const selectedPhaseEventCount = effectiveSelectedPhaseId
    ? match.events.filter((e) => e.phaseId === effectiveSelectedPhaseId).length
    : 0
  const alivePlayerCount = useMemo(() => {
    let alive = 0
    for (const p of timeline.latestPlayers) {
      if (!liveStatusSync.byPlayerId.get(p.id)?.dead) alive += 1
    }
    return alive
  }, [timeline.latestPlayers, liveStatusSync])

  return (
    <div className="flex flex-col gap-0 pb-28 lg:grid lg:grid-cols-[minmax(17.5rem,22rem)_minmax(0,1fr)] lg:items-start lg:gap-5 lg:pb-0 xl:grid-cols-[minmax(20.5rem,27.5rem)_minmax(0,1fr)]">
      {/* Desktop persistent left sidebar for 圆桌状态 */}
      <div className="hidden lg:sticky lg:top-14 lg:z-10 lg:block lg:self-start">
        <SeatingStatusPanel
          match={match}
          effectivePlayers={timeline.latestPlayers}
          initialPlayers={timeline.initialPlayers}
          selectedPlayerId={selectedPlayerId || undefined}
          onUpdateStatusOverrides={onUpdateStatusOverrides}
          pickFieldLabel={pickFieldLabel}
          onSelectPlayer={handleSeatClick}
        />
      </div>

      <div className="min-w-0">
        {/* Desktop sticky composer toolbar */}
        <div
          data-testid="log-composer-toolbar"
          className="mb-4 hidden flex-col gap-3 lg:sticky lg:top-14 lg:z-20 lg:flex"
        >
          <div className="grimoire-card flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <label className="flex min-w-0 items-center gap-2 text-xs text-[var(--ink-muted)]">
                <span className="shrink-0">阶段</span>
                <select
                  aria-label="当前录入阶段"
                  value={effectiveSelectedPhaseId ?? ''}
                  onChange={(e) => setSelectedPhaseId(e.target.value)}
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
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  disabled={!targetPhaseId}
                  onClick={() => {
                    if (!targetPhaseId) return
                    dispatch({
                      type: 'OPEN_COMPOSER',
                      phaseId: targetPhaseId,
                      mode,
                    })
                  }}
                  className="btn-secondary min-h-9 px-2.5 py-1 text-xs font-medium"
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                onClick={onAdvancePhase}
                className="btn-primary min-h-9 px-3 py-1 text-xs"
              >
                下一阶段
              </button>
            </div>
          </div>
        </div>

        <PhaseTimeline
          match={match}
          timeline={timeline}
          liveStatusSync={liveStatusSync}
          eventsByPhase={eventsByPhase}
          effectiveSelectedPhaseId={effectiveSelectedPhaseId}
          lastPhaseId={lastPhaseId}
          canDeleteLast={canDeleteLast}
          onReorderEvent={onReorderEvent}
          onEditEvent={setEditingEventId}
          onRequestDeleteEvent={setPendingDeleteEventId}
          onRequestDeletePhase={setPendingDeletePhaseId}
          onSelectPhase={setSelectedPhaseId}
          onOpenLightbox={setLightboxImage}
        />
      </div>

      {/* Mobile expandable floating bottom sheet for 圆桌状态 */}
      {mobileSeatingOpen && (
        <div
          data-testid="mobile-seating-sheet-backdrop"
          className="fixed inset-0 z-[35] flex items-end justify-center lg:hidden"
          style={{ background: 'var(--overlay)' }}
          role="presentation"
          onClick={() => setMobileSeatingOpen(false)}
        >
          <div
            id="mobile-seating-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="圆桌状态抽屉"
            data-testid="mobile-seating-sheet"
            className="flex max-h-[82dvh] w-full flex-col rounded-t-2xl border-t border-[var(--line)] bg-[var(--bg-panel)] px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              aria-hidden="true"
              className="mx-auto mb-2 h-1 w-10 shrink-0 rounded-full bg-[var(--line)]"
            />
            <SeatingStatusPanel
              match={match}
              variant="sheet"
              onCloseSheet={() => setMobileSeatingOpen(false)}
              effectivePlayers={timeline.latestPlayers}
              initialPlayers={timeline.initialPlayers}
              selectedPlayerId={selectedPlayerId || undefined}
              onUpdateStatusOverrides={onUpdateStatusOverrides}
              pickFieldLabel={pickFieldLabel}
              onSelectPlayer={handleSeatClick}
            />
          </div>
        </div>
      )}

      {/* Mobile thumb-zone fixed bottom action dock + floating 圆桌状态 trigger */}
      <div
        data-testid="mobile-log-dock"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--line)] bg-[var(--bg-elevated)]/96 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-6px_22px_rgba(32,24,16,0.09)] backdrop-blur-md lg:hidden"
      >
        <div className="mx-auto flex max-w-2xl flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <select
                aria-label="当前录入阶段"
                value={effectiveSelectedPhaseId ?? ''}
                onChange={(e) => setSelectedPhaseId(e.target.value)}
                className="min-h-9 min-w-0 max-w-[11.5rem] truncate rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-1 text-xs font-medium text-[var(--ink)]"
              >
                {match.phases.map((p) => (
                  <option key={p.id} value={p.id}>
                    {formatPhaseLabel(p.kind, p.index)}
                  </option>
                ))}
              </select>
              <span className="shrink-0 text-[11px] text-[var(--ink-muted)] tabular-nums">
                {selectedPhaseEventCount} 条
              </span>
            </div>

            <button
              type="button"
              data-testid="mobile-seating-toggle"
              aria-expanded={mobileSeatingOpen}
              aria-controls="mobile-seating-drawer"
              onClick={() => setMobileSeatingOpen((open) => !open)}
              className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition touch-manipulation ${
                mobileSeatingOpen
                  ? 'border-[var(--brass)] bg-[var(--brass)]/18 text-[var(--ink)] shadow-xs'
                  : 'border-[var(--brass)]/65 bg-[var(--bg-panel)] text-[var(--ink)] hover:border-[var(--brass)]'
              }`}
            >
              <svg
                aria-hidden="true"
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="none"
                className="shrink-0 text-[var(--accent)]"
              >
                <circle
                  cx="8"
                  cy="8"
                  r="5.5"
                  stroke="currentColor"
                  strokeWidth="1.4"
                />
                <circle cx="8" cy="2.5" r="1.2" fill="currentColor" />
                <circle cx="13.2" cy="6.2" r="1.2" fill="currentColor" />
                <circle cx="11.2" cy="12.5" r="1.2" fill="currentColor" />
                <circle cx="4.8" cy="12.5" r="1.2" fill="currentColor" />
                <circle cx="2.8" cy="6.2" r="1.2" fill="currentColor" />
              </svg>
              <span>{mobileSeatingOpen ? '收起圆桌' : '圆桌状态'}</span>
              <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                {alivePlayerCount}/{timeline.latestPlayers.length}
              </span>
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {(
              [
                ['record', '记录', '记录'],
                ['custom', '自定义', '自定义文本'],
                ['image', '图片', '图片'],
              ] as const
            ).map(([mode, shortLabel, ariaLabel]) => (
              <button
                key={mode}
                type="button"
                aria-label={ariaLabel}
                disabled={!targetPhaseId}
                onClick={() => {
                  if (!targetPhaseId) return
                  setMobileSeatingOpen(false)
                  dispatch({
                    type: 'OPEN_COMPOSER',
                    phaseId: targetPhaseId,
                    mode,
                  })
                }}
                className="btn-secondary min-h-10 px-1.5 py-1.5 text-xs font-medium whitespace-nowrap"
              >
                {shortLabel}
              </button>
            ))}
            <button
              type="button"
              onClick={onAdvancePhase}
              className="btn-primary min-h-10 px-1.5 py-1.5 text-xs font-medium whitespace-nowrap"
            >
              下一阶段
            </button>
          </div>
        </div>
      </div>

      {composer && activePhase && (
        <div
          className="fixed inset-0 z-40 flex items-end justify-center p-3 sm:items-center"
          style={{ background: 'var(--overlay)' }}
          role="presentation"
          onClick={() =>
            dispatch({
              type: 'CLOSE_COMPOSER',
              autoCommit: settings.autoCommitRecordOnClose,
            })
          }
        >
          <PhaseComposer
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
            activeSubject={activeSubject}
            pendingPlayer={pendingPlayer}
            pendingPlayerEffectiveRole={pendingPlayerEffectiveRole}
            pendingAbilityReport={pendingAbilityReport}
            claimedAbilityContext={claimedAbilityContext}
            chooseConditionEval={chooseConditionEval}
            inPlayRoleIds={inPlayRoleIds}
            learnNumberSuffixChips={learnNumberSuffixChips}
            previewText={previewText}
            previewIcons={previewIcons}
            autoCommitOnClose={settings.autoCommitRecordOnClose}
            onSelectDraftImages={(files) => void handleSelectDraftImages(files)}
            onClose={() =>
              dispatch({
                type: 'CLOSE_COMPOSER',
                autoCommit: settings.autoCommitRecordOnClose,
              })
            }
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
              className="heading-card"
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
                className="btn-secondary min-h-10 px-3 py-2 text-sm"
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
                className="btn-danger min-h-10 px-3 py-2 text-sm"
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
              className="heading-card"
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
                className="btn-secondary min-h-10 px-3 py-2 text-sm"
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
                className="btn-danger min-h-10 px-3 py-2 text-sm"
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
