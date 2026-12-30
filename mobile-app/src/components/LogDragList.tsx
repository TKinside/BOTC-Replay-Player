import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type ViewStyle,
} from 'react-native';
import {
  Compass,
  GripVertical,
  Moon,
  Plus,
  Skull,
  Sun,
} from 'lucide-react-native';
import {
  localizeRoleName,
  parseLogText,
  type EffectivePlayer,
  type GameEvent,
  type Phase,
  type RoleDef,
} from '../core/sharedEngine';
import { triggerHaptic } from '../motion/haptics';
import {
  COLORS,
  FONTS,
  RADII,
  SPACING,
  getFactionColor,
} from '../theme/gothicTarot';

export interface LinearRowLayout {
  y: number;
  height: number;
}

export interface LinearDropLayouts {
  phaseHeaders: Readonly<Record<string, LinearRowLayout>>;
  events: Readonly<Record<string, LinearRowLayout>>;
  phaseEmptyRows?: Readonly<Record<string, LinearRowLayout>>;
}

export interface LinearDropTarget {
  targetPhaseId: string;
  targetIndex: number;
  indicatorY: number;
}

interface MeasuredEventEntry {
  ev: GameEvent;
  index: number;
  layout: LinearRowLayout;
}

interface MeasuredPhaseBand {
  phase: Phase;
  events: readonly GameEvent[];
  header?: LinearRowLayout;
  emptyRow?: LinearRowLayout;
  measuredEvents: MeasuredEventEntry[];
  topY: number;
}

/**
 * Pure vertical drop-target resolver for the linear multi-phase timeline.
 *
 * Returns a pre-removal slot index (`0 .. phaseEvents.length`) matching
 * `reorderEvent(match, eventId, targetPhaseId, targetIndex)` semantics for both
 * intra-phase and cross-phase drops (including dropping into empty phases).
 */
// oxlint-disable-next-line react/only-export-components
export function resolveLinearDropTarget(
  layouts: LinearDropLayouts,
  dragY: number,
  draggedEventId: string,
  phases: readonly Phase[],
  eventsByPhase: Readonly<Record<string, readonly GameEvent[]>>,
): LinearDropTarget | null {
  if (phases.length === 0 || !Number.isFinite(dragY)) return null;

  const bands: MeasuredPhaseBand[] = [];
  for (const phase of phases) {
    const events = eventsByPhase[phase.id] ?? [];
    const header = layouts.phaseHeaders[phase.id];
    const emptyRow = layouts.phaseEmptyRows?.[phase.id];
    const measuredEvents: MeasuredEventEntry[] = [];
    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i]!;
      const layout = layouts.events[ev.id];
      if (layout) {
        measuredEvents.push({ ev, index: i, layout });
      }
    }

    const topY =
      header?.y ??
      measuredEvents[0]?.layout.y ??
      emptyRow?.y;
    if (topY === undefined) continue;

    bands.push({
      phase,
      events,
      header,
      emptyRow,
      measuredEvents,
      topY,
    });
  }

  if (bands.length === 0) return null;

  // Select the phase band owning dragY: each band starts at its phase header topY.
  let chosen = bands[0]!;
  for (let i = 1; i < bands.length; i += 1) {
    if (dragY >= bands[i]!.topY) {
      chosen = bands[i]!;
    } else {
      break;
    }
  }

  // Empty phase (or phase with no measured events yet): insert at slot 0.
  if (chosen.events.length === 0 || chosen.measuredEvents.length === 0) {
    const indicatorY =
      chosen.emptyRow?.y ??
      (chosen.header
        ? chosen.header.y + chosen.header.height
        : chosen.topY);
    return {
      targetPhaseId: chosen.phase.id,
      targetIndex: 0,
      indicatorY,
    };
  }

  // Non-empty phase: compare dragY against each measured row's vertical midpoint.
  let targetIndex = chosen.events.length;
  let indicatorY =
    chosen.measuredEvents[chosen.measuredEvents.length - 1]!.layout.y +
    chosen.measuredEvents[chosen.measuredEvents.length - 1]!.layout.height;

  for (const entry of chosen.measuredEvents) {
    const midY = entry.layout.y + entry.layout.height / 2;
    if (dragY < midY) {
      targetIndex = entry.index;
      indicatorY = entry.layout.y;
      break;
    }
  }

  // Keep the drop indicator stable on the dragged row's own border when hovering over itself.
  const draggedIdx = chosen.events.findIndex((e) => e.id === draggedEventId);
  if (draggedIdx >= 0 && (targetIndex === draggedIdx || targetIndex === draggedIdx + 1)) {
    const ownLayout = layouts.events[draggedEventId];
    if (ownLayout) {
      indicatorY =
        targetIndex === draggedIdx
          ? ownLayout.y
          : ownLayout.y + ownLayout.height;
    }
  }

  return {
    targetPhaseId: chosen.phase.id,
    targetIndex,
    indicatorY,
  };
}

export interface LogDragListProps {
  phases: readonly Phase[];
  eventsByPhase: Readonly<Record<string, readonly GameEvent[]>>;
  players: readonly EffectivePlayer[];
  roles: readonly RoleDef[];
  isBlind: boolean;
  latestPhaseId?: string;
  onPressEvent: (event: GameEvent) => void;
  onBackfillPhase: (phaseId: string) => void;
  onReorderEvent: (
    eventId: string,
    targetPhaseId: string,
    targetIndex: number,
  ) => void;
  onDragStateChange?: (dragging: boolean) => void;
}

interface ActiveDragState {
  eventId: string;
  sourcePhaseId: string;
  sourceIndex: number;
  startCenterY: number;
  dy: number;
  snapshotLayouts: LinearDropLayouts;
  dropTarget: LinearDropTarget | null;
}

const DEFAULT_PHASE_HEADER_HEIGHT = 34;
const DEFAULT_EMPTY_ROW_HEIGHT = 32;
const DEFAULT_EVENT_ROW_HEIGHT = 58;

function buildSnapshotLayouts(
  phases: readonly Phase[],
  eventsByPhase: Readonly<Record<string, readonly GameEvent[]>>,
  measuredHeaders: Readonly<Record<string, LinearRowLayout>>,
  measuredEmptyRows: Readonly<Record<string, LinearRowLayout>>,
  measuredEvents: Readonly<Record<string, LinearRowLayout>>,
): LinearDropLayouts {
  const phaseHeaders: Record<string, LinearRowLayout> = {};
  const phaseEmptyRows: Record<string, LinearRowLayout> = {};
  const events: Record<string, LinearRowLayout> = {};
  let cursorY = 0;

  for (const phase of phases) {
    const headerHeight =
      measuredHeaders[phase.id]?.height ?? DEFAULT_PHASE_HEADER_HEIGHT;
    phaseHeaders[phase.id] = { y: cursorY, height: headerHeight };
    cursorY += headerHeight;

    const list = eventsByPhase[phase.id] ?? [];
    if (list.length === 0) {
      const emptyHeight =
        measuredEmptyRows[phase.id]?.height ?? DEFAULT_EMPTY_ROW_HEIGHT;
      phaseEmptyRows[phase.id] = { y: cursorY, height: emptyHeight };
      cursorY += emptyHeight;
    } else {
      for (const ev of list) {
        const rowHeight =
          measuredEvents[ev.id]?.height ?? DEFAULT_EVENT_ROW_HEIGHT;
        events[ev.id] = { y: cursorY, height: rowHeight };
        cursorY += rowHeight;
      }
    }
  }

  return { phaseHeaders, phaseEmptyRows, events };
}

const WORD_JOINER = '\u2060';
const LEADING_GLUE_PUNCT_RE = /^[ \t]*([。，；：！？、））」』,.!?;:]+)/;
const HIT_SLOP_SM = { top: 6, bottom: 6, left: 6, right: 6 } as const;

function formatEventClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  const h = String(d.getHours()).padStart(2, '0');
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

function FormattedLinearLogText({
  text,
  players,
  roles,
  isBlind,
}: {
  text?: string;
  players: readonly EffectivePlayer[];
  roles: readonly RoleDef[];
  isBlind: boolean;
}) {
  const safeText = text ?? '';

  const runs = useMemo(() => {
    const segments = parseLogText(safeText, { players, roles });
    const out: { key: string; text: string; color?: string; bold?: boolean }[] =
      [];

    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i]!;
      if (seg.kind === 'text') {
        let value = seg.value;
        const prev = out[out.length - 1];
        if (prev && prev.bold && value.length > 0) {
          const m = LEADING_GLUE_PUNCT_RE.exec(value);
          if (m && m[1]) {
            out.push({
              key: `punct-${i}`,
              text: `${WORD_JOINER}${m[1]}`,
              color: seg.color,
            });
            value = value.slice(m[0].length);
          }
        }
        if (value.length > 0) {
          out.push({
            key: `txt-${i}`,
            text: value,
            color: seg.color,
          });
        }
        continue;
      }

      if (seg.kind === 'role') {
        out.push({
          key: `role-${i}-${seg.role.id}`,
          text: isBlind ? '某角色' : localizeRoleName(seg.role, 'zh-CN'),
          color: isBlind
            ? COLORS.inkSecondary
            : getFactionColor(seg.role.faction),
          bold: true,
        });
        continue;
      }

      const trueRole = seg.overrideRole ?? seg.role;
      out.push({
        key: `player-${i}-${seg.player.id}`,
        text: `${seg.player.seatIndex + 1}号·${seg.player.name}`,
        color: isBlind
          ? COLORS.silverBright
          : trueRole
            ? getFactionColor(trueRole.faction)
            : COLORS.silverBright,
        bold: true,
      });
    }
    return out;
  }, [safeText, players, roles, isBlind]);

  return (
    <Text style={styles.logBodyText}>
      {runs.map((run) => (
        <Text
          key={run.key}
          style={[
            run.color ? { color: run.color } : null,
            run.bold ? styles.logTokenBold : null,
          ]}
        >
          {run.text}
        </Text>
      ))}
    </Text>
  );
}

interface LogDragRowProps {
  event: GameEvent;
  phaseId: string;
  indexInPhase: number;
  isDraggingThis: boolean;
  isAnyDragging: boolean;
  dragDy: number;
  players: readonly EffectivePlayer[];
  roles: readonly RoleDef[];
  isBlind: boolean;
  onDragStart: (
    eventId: string,
    sourcePhaseId: string,
    sourceIndex: number,
  ) => void;
  onDragMove: (eventId: string, dy: number) => void;
  onDragEnd: (eventId: string, commit: boolean) => void;
  onMeasure: (eventId: string, layout: LinearRowLayout) => void;
  onPressEvent: (event: GameEvent) => void;
}

function LogDragRow({
  event,
  phaseId,
  indexInPhase,
  isDraggingThis,
  isAnyDragging,
  dragDy,
  players,
  roles,
  isBlind,
  onDragStart,
  onDragMove,
  onDragEnd,
  onMeasure,
  onPressEvent,
}: LogDragRowProps) {
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponderCapture: () => true,
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: () => {
          onDragStart(event.id, phaseId, indexInPhase);
        },
        onPanResponderMove: (_evt, gestureState) => {
          onDragMove(event.id, gestureState.dy);
        },
        onPanResponderRelease: () => {
          onDragEnd(event.id, true);
        },
        onPanResponderTerminate: () => {
          onDragEnd(event.id, false);
        },
      }),
    [event.id, indexInPhase, onDragEnd, onDragMove, onDragStart, phaseId],
  );

  const handleLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const { y, height } = e.nativeEvent.layout;
      onMeasure(event.id, { y, height });
    },
    [event.id, onMeasure],
  );

  const isDeath =
    event.statusApply?.some(
      (s) => s.statusId === 'dead' && s.op === 'add',
    ) ?? false;

  const webHandleStyle: ViewStyle | null =
    Platform.OS === 'web'
      ? ({
          cursor: isDraggingThis ? 'grabbing' : 'grab',
          touchAction: 'none',
          userSelect: 'none',
        } as unknown as ViewStyle)
      : null;

  return (
    <View
      testID={`log-item-${event.id}`}
      onLayout={handleLayout}
      style={[
        styles.logRow,
        isDraggingThis ? styles.logRowDragging : null,
        isDraggingThis ? { transform: [{ translateY: dragDy }] } : null,
      ]}
    >
      <View
        testID={`log-drag-handle-${event.id}`}
        accessibilityRole="adjustable"
        accessibilityLabel="拖拽调整日志顺序"
        style={[
          styles.dragHandle,
          isDraggingThis ? styles.dragHandleActive : null,
          webHandleStyle,
        ]}
        {...panResponder.panHandlers}
      >
        <GripVertical
          size={15}
          strokeWidth={1.7}
          color={isDraggingThis ? COLORS.klein : COLORS.inkMuted}
        />
      </View>

      <Pressable
        testID={`log-row-${event.id}`}
        accessibilityRole="button"
        accessibilityLabel="编辑或删除此日志"
        disabled={isAnyDragging}
        onPress={() => {
          if (isAnyDragging) return;
          triggerHaptic('selection');
          onPressEvent(event);
        }}
        style={({ pressed }) => [
          styles.logBodyPressable,
          pressed && !isAnyDragging ? styles.pressed : null,
        ]}
      >
        <View style={styles.logMetaRow}>
          <Text style={styles.logSeq}>
            #{String(indexInPhase + 1).padStart(2, '0')}
          </Text>
          <Text style={styles.logTime}>{formatEventClock(event.at)}</Text>
          {isDeath ? (
            <Skull size={12} strokeWidth={1.6} color={COLORS.crimson} />
          ) : null}
        </View>

        <FormattedLinearLogText
          text={event.text ?? ''}
          players={players}
          roles={roles}
          isBlind={isBlind}
        />
      </Pressable>
    </View>
  );
}

export function LogDragList({
  phases,
  eventsByPhase,
  players,
  roles,
  isBlind,
  latestPhaseId,
  onPressEvent,
  onBackfillPhase,
  onReorderEvent,
  onDragStateChange,
}: LogDragListProps) {
  const [activeDrag, setActiveDrag] = useState<ActiveDragState | null>(null);
  const activeDragRef = useRef<ActiveDragState | null>(null);

  const phaseHeadersRef = useRef<Record<string, LinearRowLayout>>({});
  const phaseEmptyRowsRef = useRef<Record<string, LinearRowLayout>>({});
  const eventsLayoutRef = useRef<Record<string, LinearRowLayout>>({});

  const latestPropsRef = useRef({
    phases,
    eventsByPhase,
    onReorderEvent,
    onDragStateChange,
  });

  useEffect(() => {
    latestPropsRef.current = {
      phases,
      eventsByPhase,
      onReorderEvent,
      onDragStateChange,
    };
  }, [phases, eventsByPhase, onReorderEvent, onDragStateChange]);

  // Ensure parent ScrollView is never left locked if unmounted mid-drag.
  useEffect(() => {
    return () => {
      if (activeDragRef.current) {
        activeDragRef.current = null;
        latestPropsRef.current.onDragStateChange?.(false);
      }
    };
  }, []);

  const handleMeasureEvent = useCallback(
    (eventId: string, layout: LinearRowLayout) => {
      eventsLayoutRef.current[eventId] = layout;
    },
    [],
  );

  const handleDragStart = useCallback(
    (eventId: string, sourcePhaseId: string, sourceIndex: number) => {
      const { phases: curPhases, eventsByPhase: curByPhase } =
        latestPropsRef.current;
      const snapshotLayouts = buildSnapshotLayouts(
        curPhases,
        curByPhase,
        phaseHeadersRef.current,
        phaseEmptyRowsRef.current,
        eventsLayoutRef.current,
      );
      const ownLayout = snapshotLayouts.events[eventId];
      const startCenterY = ownLayout
        ? ownLayout.y + ownLayout.height / 2
        : 0;
      const initialDrop = resolveLinearDropTarget(
        snapshotLayouts,
        startCenterY,
        eventId,
        curPhases,
        curByPhase,
      );
      const next: ActiveDragState = {
        eventId,
        sourcePhaseId,
        sourceIndex,
        startCenterY,
        dy: 0,
        snapshotLayouts,
        dropTarget: initialDrop,
      };
      activeDragRef.current = next;
      setActiveDrag(next);
      triggerHaptic('light');
      latestPropsRef.current.onDragStateChange?.(true);
    },
    [],
  );

  const handleDragMove = useCallback((eventId: string, dy: number) => {
    const current = activeDragRef.current;
    if (!current || current.eventId !== eventId) return;
    const dragY = current.startCenterY + dy;
    const { phases: curPhases, eventsByPhase: curByPhase } =
      latestPropsRef.current;
    const nextDrop = resolveLinearDropTarget(
      current.snapshotLayouts,
      dragY,
      eventId,
      curPhases,
      curByPhase,
    );
    const next: ActiveDragState = {
      ...current,
      dy,
      dropTarget: nextDrop,
    };
    activeDragRef.current = next;
    setActiveDrag(next);
  }, []);

  const handleDragEnd = useCallback((eventId: string, commit: boolean) => {
    const current = activeDragRef.current;
    if (!current || current.eventId !== eventId) return;
    activeDragRef.current = null;
    setActiveDrag(null);
    latestPropsRef.current.onDragStateChange?.(false);

    if (!commit || !current.dropTarget) return;
    const { targetPhaseId, targetIndex } = current.dropTarget;
    const isSamePosition =
      targetPhaseId === current.sourcePhaseId &&
      (targetIndex === current.sourceIndex ||
        targetIndex === current.sourceIndex + 1);
    if (isSamePosition) return;

    triggerHaptic('selection');
    latestPropsRef.current.onReorderEvent(
      eventId,
      targetPhaseId,
      targetIndex,
    );
  }, []);

  const isAnyDragging = activeDrag !== null;
  const highlightedTargetPhaseId = activeDrag?.dropTarget?.targetPhaseId ?? null;

  return (
    <View testID="linear-log-drag-list" style={styles.container}>
      {phases.map((phase) => {
        const phaseEvents = eventsByPhase[phase.id] ?? [];
        const isLatest = phase.id === latestPhaseId;
        const isDropTargetPhase =
          isAnyDragging && highlightedTargetPhaseId === phase.id;

        return (
          <React.Fragment key={phase.id}>
            <View
              testID={`linear-phase-header-${phase.id}`}
              onLayout={(e) => {
                const { y, height } = e.nativeEvent.layout;
                phaseHeadersRef.current[phase.id] = { y, height };
              }}
              style={[
                styles.phaseHeader,
                isDropTargetPhase ? styles.phaseHeaderDropActive : null,
              ]}
            >
              <View style={styles.phaseHeaderLeft}>
                <View
                  style={[
                    styles.phaseAccentBar,
                    isLatest || isDropTargetPhase
                      ? styles.phaseAccentBarActive
                      : null,
                  ]}
                />
                {phase.kind === 'night' ? (
                  <Moon
                    size={12}
                    strokeWidth={1.7}
                    color={isLatest ? COLORS.klein : COLORS.ink}
                  />
                ) : phase.kind === 'day' ? (
                  <Sun
                    size={12}
                    strokeWidth={1.7}
                    color={isLatest ? COLORS.klein : COLORS.ink}
                  />
                ) : (
                  <Compass
                    size={12}
                    strokeWidth={1.7}
                    color={isLatest ? COLORS.klein : COLORS.inkSecondary}
                  />
                )}
                <Text
                  style={[
                    styles.phaseHeaderLabel,
                    isLatest ? styles.phaseHeaderLabelLatest : null,
                  ]}
                  numberOfLines={1}
                >
                  {phase.label}
                </Text>
                <Text style={styles.phaseHeaderCount}>
                  {phaseEvents.length} 条
                </Text>
              </View>

              <Pressable
                testID={`phase-backfill-btn-${phase.id}`}
                accessibilityRole="button"
                accessibilityLabel={`在${phase.label}补录日志`}
                hitSlop={HIT_SLOP_SM}
                disabled={isAnyDragging}
                onPress={() => {
                  if (isAnyDragging) return;
                  triggerHaptic('selection');
                  onBackfillPhase(phase.id);
                }}
                style={({ pressed }) => [
                  styles.backfillBtn,
                  pressed ? styles.pressed : null,
                ]}
              >
                <Plus size={11} strokeWidth={2} color={COLORS.klein} />
                <Text style={styles.backfillBtnText}>补录</Text>
              </Pressable>
            </View>

            {phaseEvents.length === 0 ? (
              <View
                testID={`linear-phase-empty-${phase.id}`}
                onLayout={(e) => {
                  const { y, height } = e.nativeEvent.layout;
                  phaseEmptyRowsRef.current[phase.id] = { y, height };
                }}
                style={styles.emptyPhaseRow}
              >
                <Text style={styles.emptyPhaseText}>暂无记录</Text>
              </View>
            ) : (
              phaseEvents.map((ev, idx) => {
                const isDraggingThis = activeDrag?.eventId === ev.id;
                return (
                  <LogDragRow
                    key={ev.id}
                    event={ev}
                    phaseId={phase.id}
                    indexInPhase={idx}
                    isDraggingThis={isDraggingThis}
                    isAnyDragging={isAnyDragging}
                    dragDy={isDraggingThis ? activeDrag.dy : 0}
                    players={players}
                    roles={roles}
                    isBlind={isBlind}
                    onDragStart={handleDragStart}
                    onDragMove={handleDragMove}
                    onDragEnd={handleDragEnd}
                    onMeasure={handleMeasureEvent}
                    onPressEvent={onPressEvent}
                  />
                );
              })
            )}
          </React.Fragment>
        );
      })}

      {/* Klein-blue active drop target indicator line */}
      {activeDrag?.dropTarget ? (
        <View
          testID="log-drag-drop-indicator"
          pointerEvents="none"
          style={[
            styles.dropIndicator,
            { top: Math.max(0, activeDrag.dropTarget.indicatorY - 1) },
          ]}
        >
          <View style={styles.dropIndicatorCap} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    backgroundColor: COLORS.surface,
  },
  phaseHeader: {
    minHeight: 34,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    backgroundColor: COLORS.canvas,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.hairline,
  },
  phaseHeaderDropActive: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.kleinHairline,
  },
  phaseHeaderLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  phaseAccentBar: {
    width: 2,
    height: 12,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.ink,
  },
  phaseAccentBarActive: {
    backgroundColor: COLORS.klein,
  },
  phaseHeaderLabel: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
  },
  phaseHeaderLabelLatest: {
    color: COLORS.klein,
  },
  phaseHeaderCount: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
    marginLeft: 2,
  },
  backfillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    minHeight: 26,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.kleinHairline,
  },
  backfillBtnText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.klein,
  },
  emptyPhaseRow: {
    minHeight: 32,
    paddingHorizontal: SPACING.md,
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  emptyPhaseText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  logRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    zIndex: 1,
  },
  logRowDragging: {
    zIndex: 25,
    backgroundColor: COLORS.surface,
    borderTopWidth: 1.5,
    borderBottomWidth: 1.5,
    borderLeftWidth: 1.5,
    borderRightWidth: 1.5,
    borderColor: COLORS.klein,
    opacity: 0.96,
  },
  dragHandle: {
    width: 34,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRightWidth: 1,
    borderRightColor: COLORS.hairline,
    backgroundColor: 'transparent',
  },
  dragHandleActive: {
    backgroundColor: COLORS.kleinTint,
    borderRightColor: COLORS.kleinHairline,
  },
  logBodyPressable: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    gap: 4,
    justifyContent: 'center',
  },
  logMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  logSeq: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '600',
    color: COLORS.klein,
    fontVariant: ['tabular-nums'],
  },
  logTime: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  logBodyText: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 20,
    color: COLORS.ink,
  },
  logTokenBold: {
    fontWeight: '600',
  },
  dropIndicator: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 2,
    backgroundColor: COLORS.klein,
    zIndex: 30,
  },
  dropIndicatorCap: {
    position: 'absolute',
    left: 0,
    top: -2,
    width: 6,
    height: 6,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.klein,
  },
  pressed: {
    opacity: 0.72,
  },
});
