import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  EventImageAttachment,
  ManualPlayerStatusOverrides,
  Match,
  Phase,
  StatusPatch,
  UpdateEventPatch,
} from '@/domain'
import { formatPhaseEnLabel, formatPhaseLabel } from '@/domain'
import { EventTypeRegistry } from '@/registries'
import { readEventImages } from '@/lib/imageAttachments'
import { derivePlayerTimeline } from '@/lib/playerTimeline'
import { deriveLivePlayerStatuses } from '@/lib/playerStatusSync'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { useRecordComposer } from '../hooks/useRecordComposer'
import { isPlayerActorOrTargetId } from '../lib/groupRecordActions'
import { PlayerActionIcon } from '../lib/playerRecordActions'
import { readLogIcons } from '../lib/recordComposerMachine'
import {
  resolveSelectedPhaseId,
  syncSelectedPhaseAfterListChange,
} from '../lib/recordFlowHistory'
import { EditEventModal } from './EditEventModal'
import { EventLogText } from './EventLogText'
import { TarotCornerBrackets } from './GrimoireOrnaments'
import { PhaseComposer } from './PhaseComposer'
import { SeatingStatusPanel } from './SeatingStatusPanel'

type DragDropTarget = {
  phaseId: string
  index: number
}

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

function PhaseIcon({ kind }: { kind: Phase['kind'] }) {
  if (kind === 'night') {
    return (
      <span aria-hidden className="text-lg leading-none text-[var(--ink-muted)]">
        ◐
      </span>
    )
  }
  if (kind === 'day') {
    return (
      <span aria-hidden className="text-lg leading-none text-[var(--ink-muted)]">
        ☀
      </span>
    )
  }
  return (
    <span aria-hidden className="text-lg leading-none text-[var(--ink-muted)]">
      ⇪
    </span>
  )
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
  const [draggingEventId, setDraggingEventId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<DragDropTarget | null>(null)
  const [pendingDeleteEventId, setPendingDeleteEventId] = useState<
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

  const editingEvent = editingEventId
    ? match.events.find((e) => e.id === editingEventId)
    : undefined

  useEffect(() => {
    if (!composer && !pendingDeleteEventId && !lightboxImage) return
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
      dispatch({ type: 'CLOSE_COMPOSER' })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [composer, pendingDeleteEventId, lightboxImage, dispatch])

  function handleCommitDrop(targetPhaseId: string, targetIndex: number) {
    const draggedId = draggingEventId
    setDraggingEventId(null)
    setDropTarget(null)
    if (!draggedId) return
    onReorderEvent(draggedId, targetPhaseId, targetIndex)
  }

  function openComposer(phaseId: string, mode: 'record' | 'custom' | 'image') {
    setSelectedPhaseId(phaseId)
    dispatch({ type: 'OPEN_COMPOSER', phaseId, mode })
  }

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

        <div className="grimoire-card relative overflow-hidden">
          <TarotCornerBrackets className="z-10" />
          {eventsByPhase.map(({ phase, events }, index) => {
            const isLast = phase.id === lastPhaseId
            const isSelected = phase.id === effectiveSelectedPhaseId
            const zh = formatPhaseLabel(phase.kind, phase.index)
            const en = formatPhaseEnLabel(phase.kind, phase.index)
            const striped = index % 2 === 1

            const isPhaseDropEnd =
              draggingEventId !== null &&
              dropTarget?.phaseId === phase.id &&
              dropTarget.index === events.length

            return (
              <section
                key={phase.id}
                aria-label={zh}
                data-selected={isSelected ? 'true' : 'false'}
                onDragOver={(e) => {
                  if (!draggingEventId) return
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  if (events.length === 0) {
                    setDropTarget((cur) =>
                      cur?.phaseId === phase.id && cur.index === 0
                        ? cur
                        : { phaseId: phase.id, index: 0 },
                    )
                  }
                }}
                onDrop={(e) => {
                  const id =
                    draggingEventId || e.dataTransfer.getData('text/plain')
                  if (!id) return
                  e.preventDefault()
                  const targetIdx =
                    dropTarget && dropTarget.phaseId === phase.id
                      ? dropTarget.index
                      : events.length
                  setDraggingEventId(null)
                  setDropTarget(null)
                  onReorderEvent(id, phase.id, targetIdx)
                }}
                className={`border-b border-l-[3px] border-b-[var(--line)] px-4 py-4 transition-colors last:border-b-0 ${
                  isSelected
                    ? 'border-l-[var(--accent)] bg-[var(--accent)]/[0.06]'
                    : `border-l-transparent ${
                        striped
                          ? 'bg-[var(--bg-elevated)]'
                          : 'bg-[var(--bg-panel)]'
                      }`
                } ${
                  isPhaseDropEnd && events.length === 0
                    ? 'ring-2 ring-inset ring-[var(--accent)]/60'
                    : ''
                }`}
              >
                <div className="mb-3">
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedPhaseId(phase.id)}
                    className="group flex min-h-10 w-full items-center justify-between gap-2 rounded-md px-1 py-1 text-left touch-manipulation focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-soft)]"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <PhaseIcon kind={phase.kind} />
                      <span className="font-manuscript text-lg font-semibold leading-tight text-[var(--ink)]">
                        {zh}{' '}
                        <span className="font-sans text-sm font-normal text-[var(--ink-muted)]">
                          {en}
                        </span>
                      </span>
                    </span>
                    <span
                      className={`shrink-0 rounded border px-2 py-0.5 text-xs transition ${
                        isSelected
                          ? 'border-[var(--brass)]/75 bg-[var(--brass)]/12 font-medium text-[var(--accent-soft)]'
                          : 'border-[var(--line)] text-[var(--ink-muted)] group-hover:border-[var(--brass)]/50 group-hover:text-[var(--ink)]'
                      }`}
                    >
                      {isSelected ? '当前选中' : '选中此阶段'}
                    </span>
                  </button>
                </div>

                {events.length > 0 && (
                  <ul className="mb-3 flex flex-col gap-1.5">
                    {events.map((event, eventIdx) => {
                      const icons = readLogIcons(event.payload)
                      const eventImages = readEventImages(event)
                      const isDragging = draggingEventId === event.id
                      const showDropBefore =
                        draggingEventId !== null &&
                        draggingEventId !== event.id &&
                        dropTarget?.phaseId === phase.id &&
                        dropTarget.index === eventIdx
                      const showDropAfter =
                        draggingEventId !== null &&
                        draggingEventId !== event.id &&
                        eventIdx === events.length - 1 &&
                        dropTarget?.phaseId === phase.id &&
                        dropTarget.index === events.length
                      const badgeLabel =
                        !event.text && eventImages.length > 0
                          ? '图片'
                          : (EventTypeRegistry.get(event.typeId)?.label ??
                            event.typeId)
                      return (
                        <li
                          key={event.id}
                          data-testid="event-log-item"
                          data-event-id={event.id}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = 'move'
                            e.dataTransfer.setData('text/plain', event.id)
                            setDraggingEventId(event.id)
                          }}
                          onDragEnd={() => {
                            setDraggingEventId(null)
                            setDropTarget(null)
                          }}
                          onDragOver={(e) => {
                            if (
                              !draggingEventId ||
                              draggingEventId === event.id
                            ) {
                              return
                            }
                            e.preventDefault()
                            e.stopPropagation()
                            e.dataTransfer.dropEffect = 'move'
                            const rect =
                              e.currentTarget.getBoundingClientRect()
                            const insertAfter =
                              e.clientY >= rect.top + rect.height / 2
                            const nextIdx = insertAfter
                              ? eventIdx + 1
                              : eventIdx
                            setDropTarget((cur) =>
                              cur?.phaseId === phase.id && cur.index === nextIdx
                                ? cur
                                : { phaseId: phase.id, index: nextIdx },
                            )
                          }}
                          onDrop={(e) => {
                            e.preventDefault()
                            e.stopPropagation()
                            const id =
                              draggingEventId ||
                              e.dataTransfer.getData('text/plain')
                            if (!id) return
                            const rect =
                              e.currentTarget.getBoundingClientRect()
                            const insertAfter =
                              e.clientY >= rect.top + rect.height / 2
                            const nextIdx = insertAfter
                              ? eventIdx + 1
                              : eventIdx
                            if (draggingEventId) {
                              handleCommitDrop(phase.id, nextIdx)
                            } else {
                              setDraggingEventId(null)
                              setDropTarget(null)
                              onReorderEvent(id, phase.id, nextIdx)
                            }
                          }}
                          className={`relative flex cursor-grab items-start gap-2 rounded-md bg-[var(--bg-deep)]/60 px-2.5 py-2.5 text-sm leading-snug transition active:cursor-grabbing ${
                            isDragging
                              ? 'opacity-45 ring-1 ring-dashed ring-[var(--accent)]'
                              : ''
                          }`}
                        >
                          {showDropBefore && (
                            <span
                              aria-hidden
                              className="pointer-events-none absolute -top-1 left-1 right-1 h-0.5 rounded-full bg-[var(--accent)]"
                            />
                          )}
                          {showDropAfter && (
                            <span
                              aria-hidden
                              className="pointer-events-none absolute -bottom-1 left-1 right-1 h-0.5 rounded-full bg-[var(--accent)]"
                            />
                          )}
                          <span
                            aria-hidden
                            title="按住拖动调整顺序"
                            className="mt-0.5 shrink-0 select-none text-xs leading-none tracking-tighter text-[var(--ink-muted)]/60"
                          >
                            ⋮⋮
                          </span>
                          <div className="min-w-0 flex-1">
                            <div>
                              <span className="mr-2 inline-flex items-center gap-1 align-middle text-xs text-[var(--accent-soft)]">
                                {icons.map((iconId) => (
                                  <PlayerActionIcon
                                    key={`${event.id}-${iconId}`}
                                    id={iconId}
                                    className="size-3.5 text-[var(--accent-soft)]"
                                  />
                                ))}
                                {badgeLabel}
                              </span>
                              {event.text ? (
                                <EventLogText
                                  text={event.text}
                                  roles={match.script.roles}
                                  players={
                                    timeline.playersBeforeEvent.get(event.id) ??
                                    timeline.initialPlayers
                                  }
                                />
                              ) : null}
                            </div>
                            {eventImages.length > 0 && (
                              <div
                                className={`mt-2 grid gap-2 ${
                                  eventImages.length === 1
                                    ? 'max-w-xs grid-cols-1'
                                    : 'max-w-md grid-cols-2'
                                }`}
                              >
                                {eventImages.map((img, imgIdx) => (
                                  <button
                                    key={img.id}
                                    type="button"
                                    onClick={() => setLightboxImage(img)}
                                    className="group relative overflow-hidden rounded-md border border-[var(--line)] bg-black/5 text-left transition-opacity hover:opacity-95 touch-manipulation"
                                    aria-label={`查看大图 ${imgIdx + 1}`}
                                  >
                                    <img
                                      src={img.dataUrl}
                                      alt={img.caption ?? `日志附图 ${imgIdx + 1}`}
                                      className="max-h-44 w-full object-contain"
                                    />
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => setEditingEventId(event.id)}
                              className="min-h-9 shrink-0 rounded-md px-2 text-xs text-[var(--accent-soft)] touch-manipulation hover:bg-[var(--bg-elevated)]"
                              aria-label="编辑这条记录"
                            >
                              编辑
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingDeleteEventId(event.id)}
                              className="min-h-9 shrink-0 rounded-md px-2 text-xs text-[var(--danger)] touch-manipulation hover:bg-[var(--bg-elevated)]"
                              aria-label="删除这条记录"
                            >
                              删除
                            </button>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                )}
                {draggingEventId && events.length === 0 && (
                  <p className="mb-3 rounded-md border border-dashed border-[var(--accent)]/50 bg-[var(--accent)]/5 px-3 py-2 text-center text-xs text-[var(--accent-soft)]">
                    松手可将记录移至「{zh}」
                  </p>
                )}

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => openComposer(phase.id, 'record')}
                    className="min-h-10 rounded-md border border-[var(--line)] bg-transparent px-3 py-2 text-sm text-[var(--ink)] touch-manipulation"
                  >
                    添加记录
                  </button>
                  <button
                    type="button"
                    onClick={() => openComposer(phase.id, 'custom')}
                    className="min-h-10 rounded-md border border-[var(--line)] bg-transparent px-3 py-2 text-sm text-[var(--ink)] touch-manipulation"
                  >
                    添加自定义文本
                  </button>
                  <button
                    type="button"
                    onClick={() => openComposer(phase.id, 'image')}
                    className="min-h-10 rounded-md border border-[var(--line)] bg-transparent px-3 py-2 text-sm text-[var(--ink)] touch-manipulation"
                  >
                    添加图片
                  </button>
                  {isLast && canDeleteLast && (
                    <button
                      type="button"
                      onClick={() => onRemovePhase(phase.id)}
                      className="min-h-10 rounded-md border border-[var(--line)] bg-transparent px-3 py-2 text-sm text-[var(--danger)] transition hover:border-[var(--danger)]/60 touch-manipulation"
                    >
                      删除本阶段
                    </button>
                  )}
                </div>
              </section>
            )
          })}
        </div>

        <button
          type="button"
          onClick={onAdvancePhase}
          className="mt-4 min-h-12 w-full rounded-xl bg-[var(--bg-elevated)] px-4 py-3 text-base font-medium text-[var(--ink)] ring-1 ring-[var(--line)] touch-manipulation lg:w-auto lg:min-w-[14rem]"
        >
          + 添加游戏阶段
        </button>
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
