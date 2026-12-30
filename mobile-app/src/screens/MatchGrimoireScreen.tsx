import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Ellipse, Line, Polygon } from 'react-native-svg';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  Download,
  Eye,
  EyeOff,
  FastForward,
  ImagePlus,
  Play,
  Plus,
  RotateCcw,
  ScrollText,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react-native';
import type { EventImageAttachment } from '@/domain';
import {
  advancePhase,
  appendEvent,
  buildNightOrderPlan,
  canMoveEvent,
  deriveLivePlayerStatuses,
  derivePlayerTimeline,
  localizeRoleName,
  localizeScriptName,
  moveEvent,
  removeEvent,
  reorderEvents,
  resolveSeatRoles,
  setMatchOutcome,
  updateEvent,
  type AbilitySuggestion,
  type EffectivePlayer,
  type GameEvent,
  type Match,
  type Phase,
  type RoleDef,
  type StatusPatch,
} from '../core/sharedEngine';
import { LogDragList } from '../components/LogDragList';
import { LunarPhaseStrip, RoleMedallion } from '../components/TarotPrimitives';
import {
  AbilityActionSheet,
  type AbilityActionCommitMeta,
} from '../components/AbilityActionSheet';
import { SeatManageSheet } from '../components/SeatManageSheet';
import {
  QuickLogModal,
  type QuickLogInitialSection,
} from '../components/QuickLogModal';
import { PlayerRecordModal } from '../components/PlayerRecordModal';
import { ImageInsertModal } from '../components/ImageInsertModal';
import { ImageLightboxModal } from '../components/ImageLightboxModal';
import { MatchInfoShareModal } from '../components/MatchInfoShareModal';
import {
  pickMultipleImages,
  resolveImageUri,
  uploadOrInlineEventImage,
} from '../core/mobileImagePicker';
import { authSyncStore, useAuthSync } from '../storage/authSyncStore';
import { triggerHaptic } from '../motion/haptics';
import {
  HOROLOGY_DURATION,
  HOROLOGY_EASE_OUT,
  HOROLOGY_SPRINGS,
  USE_NATIVE_DRIVER,
  useReducedMotionPref,
} from '../motion/horologyMotion';
import {
  COLORS,
  FONTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
  getFactionColor,
} from '../theme/gothicTarot';

export type DrawerSnap = 'collapsed' | 'half' | 'expanded';

export interface MatchGrimoireScreenProps {
  match: Match;
  onChangeMatch: (next: Match) => void;
  onBack: () => void;
  onOpenReplay?: () => void;
  onOpenExport?: () => void;
  initialDrawerSnap?: DrawerSnap;
  initialSelectedSeatId?: string | null;
  testID?: string;
}

interface PendingAbilityContext {
  actor: EffectivePlayer | null;
  actorLabel?: string;
  role: RoleDef | null;
  suggestion: AbilitySuggestion;
  phaseId: string;
}

interface QuickLogSheetState {
  open: boolean;
  initialSection: QuickLogInitialSection;
  initialPhaseId?: string;
}

interface UndoDeleteSnapshot {
  event: GameEvent;
  phaseId: string;
  indexInPhase: number;
  deletedAt: number;
}

const MAX_UNDO_STACK = 5;
const UNDO_WINDOW_MS = 6000;
const MAX_EDIT_IMAGES = 3;
const HIT_SLOP_SM = { top: 4, bottom: 4, left: 4, right: 4 } as const;
const HIT_SLOP_MD = { top: 8, bottom: 8, left: 8, right: 8 } as const;

function phaseDialAngleDeg(
  phases: readonly Phase[],
  latestPhaseId: string,
): number {
  const idx = phases.findIndex((p) => p.id === latestPhaseId);
  if (idx <= 0) return 0;
  return (idx * 30) % 360;
}

export function MatchGrimoireScreen({
  match,
  onChangeMatch,
  onBack,
  onOpenReplay,
  onOpenExport,
  initialDrawerSnap = 'half',
  initialSelectedSeatId = null,
  testID = 'match-grimoire-screen',
}: MatchGrimoireScreenProps) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotionPref();
  const authSync = useAuthSync(authSyncStore);
  const [drawerSnap, setDrawerSnap] = useState<DrawerSnap>(initialDrawerSnap);
  const [selectedSeatId, setSelectedSeatId] = useState<string | null>(
    initialSelectedSeatId,
  );
  const [playerRecordPhaseId, setPlayerRecordPhaseId] = useState<
    string | undefined
  >(undefined);
  const [isBlind, setIsBlind] = useState<boolean>(false);
  const [toastText, setToastText] = useState<string | null>(null);
  const [isDraggingLog, setIsDraggingLog] = useState<boolean>(false);

  // Interactive sheets & modals
  const [pendingAbility, setPendingAbility] =
    useState<PendingAbilityContext | null>(null);
  const [seatManageTargetId, setSeatManageTargetId] = useState<string | null>(
    null,
  );
  const [quickLogState, setQuickLogState] = useState<QuickLogSheetState>({
    open: false,
    initialSection: 'main',
  });
  const [imageInsertOpen, setImageInsertOpen] = useState<boolean>(false);
  const [matchInfoModalOpen, setMatchInfoModalOpen] = useState<boolean>(false);
  const [lightboxState, setLightboxState] = useState<{
    images: readonly EventImageAttachment[];
    index: number;
  } | null>(null);

  // Log edit / delete modal & 6-second multi-item undo stack (up to 5)
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [editingDraftText, setEditingDraftText] = useState<string>('');
  const [editingPhaseId, setEditingPhaseId] = useState<string>('');
  const [editingImages, setEditingImages] = useState<EventImageAttachment[]>([]);
  const [editingUploadingImage, setEditingUploadingImage] =
    useState<boolean>(false);
  const editingUploadAbortRef = useRef<AbortController | null>(null);
  const editingOpTokenRef = useRef<number>(0);
  const [undoStack, setUndoStack] = useState<UndoDeleteSnapshot[]>([]);
  const undoStackRef = useRef<UndoDeleteSnapshot[]>([]);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Synchronous latest-match ref so rapid taps/actions/multi-undo never overwrite from stale prop closures
  const matchRef = useRef<Match>(match);
  const supersededMatchesRef = useRef<WeakSet<Match>>(new WeakSet());

  useEffect(() => {
    if (
      match !== matchRef.current &&
      !supersededMatchesRef.current.has(match)
    ) {
      matchRef.current = match;
    }
  }, [match]);

  const commitMatch = useCallback(
    (next: Match) => {
      if (matchRef.current !== next) {
        supersededMatchesRef.current.add(matchRef.current);
      }
      matchRef.current = next;
      onChangeMatch(next);
    },
    [onChangeMatch],
  );

  const handleUpdateMatch = useCallback(
    (updater: (m: Match) => Match) => {
      const current = matchRef.current;
      const next = updater(current);
      if (next !== current) {
        commitMatch(next);
      }
    },
    [commitMatch],
  );

  const latestPhase = useMemo(
    () => match.phases[match.phases.length - 1]!,
    [match.phases],
  );

  // Mechanical damped hand angle for the center horological dial
  const [handAngleAnim] = useState(
    () => new Animated.Value(phaseDialAngleDeg(match.phases, latestPhase.id)),
  );
  const handSpringRef = useRef<Animated.CompositeAnimation | null>(null);

  // Pure-GPU drawer stream reveal on snap switch
  const [drawerOpacity] = useState(() => new Animated.Value(1));
  const [drawerOffsetY] = useState(() => new Animated.Value(0));
  const drawerAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const didMountDrawerRef = useRef(false);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) {
        clearTimeout(undoTimerRef.current);
      }
      editingUploadAbortRef.current?.abort();
      editingUploadAbortRef.current = null;
      handSpringRef.current?.stop();
      drawerAnimRef.current?.stop();
    };
  }, []);

  const targetHandDeg = useMemo(
    () => phaseDialAngleDeg(match.phases, latestPhase.id),
    [match.phases, latestPhase.id],
  );

  useEffect(() => {
    handSpringRef.current?.stop();
    if (reducedMotion) {
      handAngleAnim.setValue(targetHandDeg);
      return undefined;
    }
    const spring = Animated.spring(handAngleAnim, {
      toValue: targetHandDeg,
      ...HOROLOGY_SPRINGS.mechanical,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    handSpringRef.current = spring;
    spring.start();
    return () => {
      spring.stop();
    };
  }, [handAngleAnim, reducedMotion, targetHandDeg]);

  useEffect(() => {
    if (!didMountDrawerRef.current) {
      didMountDrawerRef.current = true;
      return undefined;
    }
    drawerAnimRef.current?.stop();
    if (reducedMotion) {
      drawerOpacity.setValue(1);
      drawerOffsetY.setValue(0);
      return undefined;
    }
    drawerOpacity.setValue(0.72);
    drawerOffsetY.setValue(8);
    const anim = Animated.parallel([
      Animated.timing(drawerOpacity, {
        toValue: 1,
        duration: HOROLOGY_DURATION.page,
        easing: HOROLOGY_EASE_OUT,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(drawerOffsetY, {
        toValue: 0,
        duration: HOROLOGY_DURATION.page,
        easing: HOROLOGY_EASE_OUT,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]);
    drawerAnimRef.current = anim;
    anim.start();
    return () => {
      anim.stop();
    };
  }, [drawerOffsetY, drawerOpacity, drawerSnap, reducedMotion]);

  const handRotate = handAngleAnim.interpolate({
    inputRange: [0, 360],
    outputRange: ['0deg', '360deg'],
  });

  const timeline = useMemo(() => derivePlayerTimeline(match), [match]);
  const liveStatusSync = useMemo(
    () => deriveLivePlayerStatuses(match, timeline),
    [match, timeline],
  );
  const nightPlan = useMemo(
    () => buildNightOrderPlan(match, timeline.latestPlayers),
    [match, timeline.latestPlayers],
  );

  const aliveStats = useMemo(() => {
    let alive = 0;
    for (const p of timeline.latestPlayers) {
      if (!liveStatusSync.byPlayerId.get(p.id)?.dead) alive += 1;
    }
    return { alive, total: timeline.latestPlayers.length };
  }, [timeline.latestPlayers, liveStatusSync]);

  const scriptName = useMemo(
    () => localizeScriptName(match.script, 'zh-CN'),
    [match.script],
  );

  const eventsByPhase = useMemo(() => {
    const grouped: Record<string, GameEvent[]> = {};
    for (const phase of match.phases) {
      grouped[phase.id] = [];
    }
    for (const ev of match.events) {
      const list = grouped[ev.phaseId];
      if (list) {
        list.push(ev);
      }
    }
    return grouped;
  }, [match.phases, match.events]);

  const nightKind: 'first' | 'other' | null =
    latestPhase.kind === 'night'
      ? latestPhase.index <= 1
        ? 'first'
        : 'other'
      : null;

  const nightOrderActors = useMemo(() => {
    if (nightKind === 'first') return nightPlan.firstNight;
    if (nightKind === 'other') return nightPlan.otherNight;
    return [];
  }, [nightKind, nightPlan]);

  const showNightStrip =
    drawerSnap !== 'expanded' &&
    nightKind !== null &&
    nightOrderActors.length > 0;

  const openSeatModal = useCallback((seatId: string, phaseId?: string) => {
    triggerHaptic('selection');
    setPlayerRecordPhaseId(phaseId);
    setSelectedSeatId(seatId);
  }, []);

  const closeSeatModal = useCallback(() => {
    setSelectedSeatId(null);
    setPlayerRecordPhaseId(undefined);
  }, []);

  const openQuickLog = useCallback(
    (initialSection: QuickLogInitialSection, phaseId?: string) => {
      setQuickLogState({
        open: true,
        initialSection,
        initialPhaseId: phaseId ?? latestPhase.id,
      });
    },
    [latestPhase.id],
  );

  const selectedPlayer = useMemo(
    () => timeline.latestPlayers.find((p) => p.id === selectedSeatId) ?? null,
    [timeline.latestPlayers, selectedSeatId],
  );

  const seatManagePlayer = useMemo(
    () =>
      timeline.latestPlayers.find((p) => p.id === seatManageTargetId) ?? null,
    [timeline.latestPlayers, seatManageTargetId],
  );

  const editingEvent = useMemo(
    () =>
      editingEventId
        ? (match.events.find((e) => e.id === editingEventId) ?? null)
        : null,
    [editingEventId, match.events],
  );

  const quickLogTargetPhase = useMemo(() => {
    const requested = quickLogState.initialPhaseId;
    if (requested) {
      const found = match.phases.find((p) => p.id === requested);
      if (found) return found;
    }
    return latestPhase;
  }, [quickLogState.initialPhaseId, match.phases, latestPhase]);

  const pendingAbilityPhaseId = pendingAbility?.phaseId;
  const pendingAbilityPhase = useMemo(() => {
    if (pendingAbilityPhaseId) {
      const found = match.phases.find((p) => p.id === pendingAbilityPhaseId);
      if (found) return found;
    }
    return latestPhase;
  }, [pendingAbilityPhaseId, match.phases, latestPhase]);

  const handleCommitAbilityAction = useCallback(
    (text: string, meta: AbilityActionCommitMeta) => {
      triggerHaptic('light');
      const eventId = `ev-ab-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const statusApply: StatusPatch[] | undefined =
        meta.statusApply && meta.statusApply.length > 0
          ? meta.statusApply.map((patch) => ({
              ...patch,
              sourceEventId: patch.sourceEventId ?? eventId,
            }))
          : undefined;

      const targetPhaseId = pendingAbility?.phaseId ?? latestPhase.id;
      const ev: GameEvent = {
        id: eventId,
        typeId: 'custom',
        phaseId: targetPhaseId,
        at: new Date().toISOString(),
        ...(meta.actorPlayerIds ? { actorPlayerIds: meta.actorPlayerIds } : {}),
        ...(meta.targetPlayerIds
          ? { targetPlayerIds: meta.targetPlayerIds }
          : {}),
        ...(statusApply ? { statusApply } : {}),
        payload: meta.payload ?? {},
        text,
      };

      commitMatch(appendEvent(matchRef.current, ev));
      setPendingAbility(null);
      setToastText('已写入能力记录');
    },
    [commitMatch, latestPhase.id, pendingAbility?.phaseId],
  );

  const handleCommitStructuredEvent = useCallback(
    (ev: GameEvent, nextMatchOverride?: Match) => {
      triggerHaptic('light');
      const base = nextMatchOverride ?? matchRef.current;
      commitMatch(appendEvent(base, ev));
      const phaseObj = base.phases.find((p) => p.id === ev.phaseId);
      setToastText(phaseObj ? `已写入 ${phaseObj.label}` : '已写入日志');
    },
    [commitMatch],
  );

  const handleSetOutcome = useCallback(
    (
      winner: 'good' | 'evil' | 'draw' | 'custom',
      note: string,
      customLabel?: string,
    ) => {
      const current = matchRef.current;
      const outcomeWinner: NonNullable<Match['outcome']>['winner'] =
        winner === 'good' || winner === 'evil' ? winner : 'other';
      const cleanNote = note.trim();
      const cleanCustom = customLabel?.trim();
      const resolvedNote =
        cleanNote || cleanCustom || (winner === 'draw' ? '平局' : undefined);
      const next = setMatchOutcome(
        current,
        {
          winner: outcomeWinner,
          ...(resolvedNote ? { note: resolvedNote } : {}),
        },
        'manual',
      );
      commitMatch(next);
    },
    [commitMatch],
  );

  const handleAdvancePhase = useCallback(() => {
    triggerHaptic('light');
    const next = advancePhase(matchRef.current);
    commitMatch(next);
    const latest = next.phases[next.phases.length - 1];
    if (latest) {
      setToastText(`已进入 ${latest.label}`);
    }
  }, [commitMatch]);

  const handleBackfillPhase = useCallback(
    (phaseId: string) => {
      openQuickLog('main', phaseId);
    },
    [openQuickLog],
  );

  const handleReorderEvent = useCallback(
    (eventId: string, targetPhaseId: string, targetIndex: number) => {
      const current = matchRef.current;
      const next = reorderEvents(current, eventId, targetPhaseId, targetIndex);
      if (next !== current) {
        commitMatch(next);
      }
    },
    [commitMatch],
  );

  const handleOpenLogEditModal = useCallback((ev: GameEvent) => {
    editingOpTokenRef.current += 1;
    editingUploadAbortRef.current?.abort();
    editingUploadAbortRef.current = null;
    setEditingUploadingImage(false);
    setEditingEventId(ev.id);
    setEditingDraftText(ev.text ?? '');
    setEditingPhaseId(ev.phaseId);
    setEditingImages(ev.images ? [...ev.images] : []);
  }, []);

  const handleCloseLogEditModal = useCallback(() => {
    triggerHaptic('selection');
    editingOpTokenRef.current += 1;
    editingUploadAbortRef.current?.abort();
    editingUploadAbortRef.current = null;
    setEditingUploadingImage(false);
    setEditingEventId(null);
    setEditingDraftText('');
    setEditingPhaseId('');
    setEditingImages([]);
  }, []);

  const handleRemoveEditingImage = useCallback((index: number) => {
    triggerHaptic('selection');
    setEditingImages((prev) => prev.filter((_, idx) => idx !== index));
  }, []);

  const handleAddEditingImages = useCallback(async () => {
    if (editingUploadingImage) return;
    const remaining = Math.max(0, MAX_EDIT_IMAGES - editingImages.length);
    if (remaining <= 0) return;

    const token = ++editingOpTokenRef.current;
    editingUploadAbortRef.current?.abort();
    const controller = new AbortController();
    editingUploadAbortRef.current = controller;
    setEditingUploadingImage(true);
    try {
      const picked = await pickMultipleImages(remaining);
      if (editingOpTokenRef.current !== token || controller.signal.aborted) {
        return;
      }
      if (picked.length === 0) return;

      const authSnap = authSyncStore.getSnapshot();
      const uploaded: EventImageAttachment[] = [];
      for (const item of picked) {
        const attachment = await uploadOrInlineEventImage(item, {
          authenticated: authSnap.authenticated,
          sessionToken: authSnap.sessionToken,
          serverBaseUrl: authSnap.serverBaseUrl,
          cosMediaConfigured: authSnap.capabilities?.cosMediaConfigured,
          signal: controller.signal,
        });
        if (editingOpTokenRef.current !== token || controller.signal.aborted) {
          return;
        }
        uploaded.push(attachment);
      }

      if (editingOpTokenRef.current !== token || controller.signal.aborted) {
        return;
      }
      triggerHaptic('light');
      setEditingImages((prev) =>
        [...prev, ...uploaded].slice(0, MAX_EDIT_IMAGES),
      );
    } catch {
      // Errors or aborts keep existing draft intact
    } finally {
      if (editingUploadAbortRef.current === controller) {
        editingUploadAbortRef.current = null;
      }
      if (editingOpTokenRef.current === token) {
        setEditingUploadingImage(false);
      }
    }
  }, [editingImages.length, editingUploadingImage]);

  const handleSaveEditModal = useCallback(() => {
    if (!editingEvent || editingUploadingImage) return;
    const clean = editingDraftText.trim();
    if (!clean && editingImages.length === 0) return;
    triggerHaptic('light');
    const targetPhaseId = editingPhaseId || editingEvent.phaseId;
    const finalText = clean || `插入了 ${editingImages.length} 张图片`;
    commitMatch(
      updateEvent(matchRef.current, editingEvent.id, {
        text: finalText,
        phaseId: targetPhaseId,
        images: editingImages,
      }),
    );
    setEditingEventId(null);
    setEditingDraftText('');
    setEditingPhaseId('');
    setEditingImages([]);
    setToastText('日志已更新');
  }, [
    commitMatch,
    editingDraftText,
    editingEvent,
    editingImages,
    editingPhaseId,
    editingUploadingImage,
  ]);

  const handleMoveEditingEvent = useCallback(
    (dir: 'up' | 'down') => {
      if (!editingEvent) return;
      const current = matchRef.current;
      if (!canMoveEvent(current, editingEvent.id, dir)) return;
      triggerHaptic('selection');
      const next = moveEvent(current, editingEvent.id, dir);
      commitMatch(next);
      const updated = next.events.find((e) => e.id === editingEvent.id);
      if (updated) {
        setEditingPhaseId(updated.phaseId);
      }
    },
    [commitMatch, editingEvent],
  );

  const scheduleUndoClear = useCallback(() => {
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
    }
    undoTimerRef.current = setTimeout(() => {
      undoStackRef.current = [];
      setUndoStack([]);
      undoTimerRef.current = null;
    }, UNDO_WINDOW_MS);
  }, []);

  const handleDeleteEditingEvent = useCallback(() => {
    if (!editingEvent) return;
    triggerHaptic('warning');
    const currentMatch = matchRef.current;
    const phaseEvents = currentMatch.events.filter(
      (item) => item.phaseId === editingEvent.phaseId,
    );
    const indexInPhase = Math.max(
      0,
      phaseEvents.findIndex((item) => item.id === editingEvent.id),
    );
    const now = Date.now();
    const fresh = undoStackRef.current.filter(
      (item) => now - item.deletedAt < UNDO_WINDOW_MS,
    );
    const nextStack = [
      ...fresh,
      {
        event: editingEvent,
        phaseId: editingEvent.phaseId,
        indexInPhase,
        deletedAt: now,
      },
    ].slice(-MAX_UNDO_STACK);
    undoStackRef.current = nextStack;
    setUndoStack(nextStack);
    setEditingEventId(null);
    setEditingDraftText('');
    setEditingPhaseId('');
    commitMatch(removeEvent(currentMatch, editingEvent.id));
    scheduleUndoClear();
  }, [commitMatch, editingEvent, scheduleUndoClear]);

  const handleUndoDelete = useCallback(() => {
    const currentStack = undoStackRef.current;
    if (currentStack.length === 0) return;
    triggerHaptic('light');
    const latest = currentStack[currentStack.length - 1]!;
    const remaining = currentStack.slice(0, -1);
    undoStackRef.current = remaining;
    if (remaining.length === 0) {
      if (undoTimerRef.current) {
        clearTimeout(undoTimerRef.current);
        undoTimerRef.current = null;
      }
    } else {
      scheduleUndoClear();
    }
    const appended = appendEvent(matchRef.current, latest.event);
    const restored = reorderEvents(
      appended,
      latest.event.id,
      latest.phaseId,
      latest.indexInPhase,
    );
    commitMatch(restored);
    setUndoStack(remaining);
    setToastText(
      remaining.length > 0
        ? `已恢复 1 条日志（剩余 ${remaining.length} 条可恢复）`
        : '已恢复删除的日志',
    );
  }, [commitMatch, scheduleUndoClear]);

  // Dynamic viewport-width round table + 13-20 player adaptive non-overlapping layout
  const stageWidth = Math.min(Math.max(windowWidth, 340), 460);
  const playerCount = timeline.latestPlayers.length;
  const bottomSafePad = Math.max(insets.bottom, SPACING.md);

  const tableConfig = useMemo(() => {
    const medallionSize =
      playerCount <= 10
        ? 50
        : playerCount <= 12
          ? 46
          : playerCount <= 15
            ? 40
            : 34;
    const seatBoxWidth = playerCount >= 15 ? 54 : 64;
    const medOuter = medallionSize + 4;
    const labelBlockHeight = 24;
    const cx = stageWidth / 2;
    const maxRxOuter = Math.floor(stageWidth / 2 - seatBoxWidth / 2 - 4);
    const crystalSize =
      playerCount >= 16
        ? 86
        : playerCount >= 13
          ? 94
          : drawerSnap === 'collapsed'
            ? 112
            : showNightStrip
              ? 104
              : 110;

    let staggerRx = 0;
    let staggerRy = 0;
    let rx = Math.min(maxRxOuter, Math.round(stageWidth * 0.39));
    let ry =
      drawerSnap === 'collapsed'
        ? showNightStrip
          ? 168
          : 180
        : showNightStrip
          ? 144
          : 156;

    if (playerCount >= 16) {
      staggerRx = Math.min(
        27,
        Math.max(
          16,
          Math.floor((maxRxOuter - crystalSize / 2 - seatBoxWidth / 2 - 2) / 2),
        ),
      );
      staggerRy = playerCount >= 19 ? 32 : 30;
      rx = maxRxOuter - staggerRx;
      ry =
        drawerSnap === 'collapsed'
          ? playerCount >= 19
            ? 204
            : 188
          : playerCount >= 19
            ? 184
            : 176;
    } else if (playerCount >= 13) {
      staggerRx = Math.min(
        26,
        Math.max(
          14,
          Math.floor((maxRxOuter - crystalSize / 2 - seatBoxWidth / 2 - 2) / 2),
        ),
      );
      staggerRy = 30;
      rx = maxRxOuter - staggerRx;
      ry = drawerSnap === 'collapsed' ? 192 : 176;
    }

    const cy = ry + staggerRy + medOuter / 2 + 8;
    const height = Math.ceil(
      cy + ry + staggerRy + medOuter / 2 + labelBlockHeight + 8,
    );

    return {
      width: stageWidth,
      height,
      cx,
      cy,
      rx,
      ry,
      staggerRx,
      staggerRy,
      medallionSize,
      seatBoxWidth,
      crystalSize,
    };
  }, [drawerSnap, playerCount, showNightStrip, stageWidth]);

  const maxHalfStageHeight = Math.min(
    Math.max(Math.round(windowHeight * 0.52), 360),
    460,
  );
  const stageNeedsScroll =
    drawerSnap === 'half' && tableConfig.height > maxHalfStageHeight;

  // 36 crisp charcoal radial compass graduations along the orbital ellipse
  const dialGraduations = useMemo(() => {
    return Array.from({ length: 36 }, (_, idx) => {
      const rad = ((idx * 10 - 90) * Math.PI) / 180;
      const isMajor = idx % 3 === 0;
      const isCardinal = idx % 9 === 0;
      const inOffset = isCardinal ? 9 : isMajor ? 6 : 3;
      const outOffset = isCardinal ? 6 : isMajor ? 4 : 2;
      return {
        idx,
        isMajor,
        isCardinal,
        x1: tableConfig.cx + Math.cos(rad) * (tableConfig.rx - inOffset),
        y1: tableConfig.cy + Math.sin(rad) * (tableConfig.ry - inOffset),
        x2: tableConfig.cx + Math.cos(rad) * (tableConfig.rx + outOffset),
        y2: tableConfig.cy + Math.sin(rad) * (tableConfig.ry + outOffset),
      };
    });
  }, [tableConfig.cx, tableConfig.cy, tableConfig.rx, tableConfig.ry]);

  const activeLunarIndex = useMemo(() => {
    const idx = match.phases.findIndex((p) => p.id === latestPhase.id);
    return Math.max(0, idx) % 5;
  }, [match.phases, latestPhase.id]);

  const crystalHalf = tableConfig.crystalSize / 2;
  const oddStaggerSeam = 2 * Math.max(1, Math.round(playerCount / 8));
  const editModalMaxWidth = Math.min(windowWidth - SPACING.lg * 2, 440);
  const canEditMoveUp = editingEvent
    ? canMoveEvent(match, editingEvent.id, 'up')
    : false;
  const canEditMoveDown = editingEvent
    ? canMoveEvent(match, editingEvent.id, 'down')
    : false;

  const renderRoundTableCanvas = () => (
    <View
      style={[
        styles.tableStage,
        { width: tableConfig.width, height: tableConfig.height },
      ]}
      testID="grimoire-round-table"
    >
      {/* Pure Marble Architectural Round-Table Stage: Concentric Rings, 36 Charcoal Compass Ticks, Klein Blue Crosshair & Rim Notch */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg
          width={tableConfig.width}
          height={tableConfig.height}
          viewBox={`0 0 ${tableConfig.width} ${tableConfig.height}`}
          fill="none"
        >
          {/* Concentric orbital rings */}
          <Ellipse
            cx={tableConfig.cx}
            cy={tableConfig.cy}
            rx={tableConfig.rx + tableConfig.staggerRx + 14}
            ry={tableConfig.ry + tableConfig.staggerRy + 12}
            stroke={COLORS.hairline}
            strokeWidth={0.8}
          />
          <Ellipse
            cx={tableConfig.cx}
            cy={tableConfig.cy}
            rx={tableConfig.rx}
            ry={tableConfig.ry}
            stroke={COLORS.ink}
            strokeWidth={1.05}
          />
          <Ellipse
            cx={tableConfig.cx}
            cy={tableConfig.cy}
            rx={Math.max(40, tableConfig.rx - 44)}
            ry={Math.max(40, tableConfig.ry - 40)}
            stroke={COLORS.hairline}
            strokeWidth={0.8}
          />

          {/* Ultra-fine Klein Blue horizontal calibration datum & meridian crosshair */}
          <Line
            x1={Math.max(
              4,
              tableConfig.cx - tableConfig.rx - tableConfig.staggerRx - 16,
            )}
            y1={tableConfig.cy}
            x2={Math.min(
              tableConfig.width - 4,
              tableConfig.cx + tableConfig.rx + tableConfig.staggerRx + 16,
            )}
            y2={tableConfig.cy}
            stroke={COLORS.klein}
            strokeWidth={0.85}
            strokeOpacity={0.55}
          />
          <Line
            x1={tableConfig.cx}
            y1={Math.max(
              4,
              tableConfig.cy - tableConfig.ry - tableConfig.staggerRy - 12,
            )}
            x2={tableConfig.cx}
            y2={Math.min(
              tableConfig.height - 4,
              tableConfig.cy + tableConfig.ry + tableConfig.staggerRy + 12,
            )}
            stroke={COLORS.klein}
            strokeWidth={0.65}
            strokeOpacity={0.32}
          />

          {/* 36 crisp charcoal radial compass graduations */}
          {dialGraduations.map((tick) => (
            <Line
              key={tick.idx}
              x1={tick.x1}
              y1={tick.y1}
              x2={tick.x2}
              y2={tick.y2}
              stroke={COLORS.ink}
              strokeWidth={
                tick.isCardinal ? 1.35 : tick.isMajor ? 1.0 : 0.65
              }
              strokeOpacity={
                tick.isCardinal ? 0.95 : tick.isMajor ? 0.72 : 0.36
              }
            />
          ))}

          {/* 12 o'clock Klein Blue outer rim pointer notch */}
          <Polygon
            points={`${tableConfig.cx},${tableConfig.cy - tableConfig.ry - 11.5} ${tableConfig.cx + 4},${tableConfig.cy - tableConfig.ry - 18.5} ${tableConfig.cx - 4},${tableConfig.cy - tableConfig.ry - 18.5}`}
            fill={COLORS.klein}
          />
        </Svg>
      </View>

      {/* Center Architectural White-Marble Disc (Script Name + Compact LunarPhaseStrip + Damped Mechanical Pointer) */}
      <View
        style={[
          styles.centerDial,
          {
            width: tableConfig.crystalSize,
            height: tableConfig.crystalSize,
            borderRadius: crystalHalf,
            left: tableConfig.cx - crystalHalf,
            top: tableConfig.cy - crystalHalf,
          },
        ]}
      >
        {/* Mechanical damped peripheral bezel pointer strictly centered at (crystalHalf, crystalHalf) */}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.centerDialHandLayer,
            {
              width: tableConfig.crystalSize,
              height: tableConfig.crystalSize,
              transform: [{ rotate: handRotate }],
            },
          ]}
        >
          <Svg
            width={tableConfig.crystalSize}
            height={tableConfig.crystalSize}
            viewBox={`0 0 ${tableConfig.crystalSize} ${tableConfig.crystalSize}`}
            fill="none"
          >
            <Circle
              cx={crystalHalf}
              cy={crystalHalf}
              r={crystalHalf - 5.5}
              stroke={COLORS.hairline}
              strokeWidth={0.75}
            />
            <Polygon
              points={`${crystalHalf},2.6 ${crystalHalf + 3.2},9.4 ${crystalHalf - 3.2},9.4`}
              fill={COLORS.klein}
            />
            <Line
              x1={crystalHalf}
              y1={9.4}
              x2={crystalHalf}
              y2={13.2}
              stroke={COLORS.ink}
              strokeWidth={1.1}
            />
            <Circle
              cx={crystalHalf}
              cy={tableConfig.crystalSize - 5.5}
              r={1.4}
              fill={COLORS.ink}
              fillOpacity={0.55}
            />
          </Svg>
        </Animated.View>

        <Text style={styles.crystalScript} numberOfLines={1}>
          {scriptName}
        </Text>

        <LunarPhaseStrip
          size={7}
          gap={4}
          activeIndex={activeLunarIndex}
          color={COLORS.ink}
          activeColor={COLORS.klein}
        />

        <Pressable
          testID="perspective-toggle"
          accessibilityRole="button"
          accessibilityLabel={
            isBlind ? '切换为上帝视角' : '切换为盲视模式'
          }
          hitSlop={HIT_SLOP_MD}
          onPress={() => {
            triggerHaptic('selection');
            setIsBlind((prev) => !prev);
          }}
          style={({ pressed }) => [
            styles.perspectiveToggle,
            isBlind ? styles.perspectiveToggleBlind : null,
            pressed ? styles.pressed : null,
          ]}
        >
          {isBlind ? (
            <EyeOff size={10} strokeWidth={1.6} color={COLORS.crimson} />
          ) : (
            <Eye size={10} strokeWidth={1.6} color={COLORS.klein} />
          )}
          <Text
            style={[
              styles.perspectiveText,
              isBlind ? styles.perspectiveTextBlind : null,
            ]}
          >
            {isBlind ? '盲视' : '上帝视角'}
          </Text>
        </Pressable>
      </View>

      {/* Adaptive Untinted Circular RoleMedallion Hour Markers (5-20 seats zero-overlap) */}
      {timeline.latestPlayers.map((player, index) => {
        const total = Math.max(timeline.latestPlayers.length, 1);
        const angle = (index / total) * Math.PI * 2 - Math.PI / 2;
        let radialSign = 0;
        if (total >= 13) {
          if (total % 2 === 1) {
            radialSign =
              index <= oddStaggerSeam
                ? index % 2 === 0
                  ? 1
                  : -1
                : (index + 1) % 2 === 0
                  ? 1
                  : -1;
          } else {
            radialSign = index % 2 === 0 ? 1 : -1;
          }
        }
        const seatX =
          tableConfig.cx +
          Math.cos(angle) *
            (tableConfig.rx + radialSign * tableConfig.staggerRx);
        const seatY =
          tableConfig.cy +
          Math.sin(angle) *
            (tableConfig.ry + radialSign * tableConfig.staggerRy);
        const resolved = resolveSeatRoles(player, match.script.roles, 'zh-CN');
        const live = liveStatusSync.byPlayerId.get(player.id);
        const isSelected = selectedSeatId === player.id;
        const seatRankInfo = nightPlan.tableRanks.byPlayerId.get(player.id);
        const nightRank =
          !isBlind && nightKind === 'first'
            ? seatRankInfo?.firstNightRank
            : !isBlind && nightKind === 'other'
              ? seatRankInfo?.otherNightRank
              : undefined;

        const boxWidth = tableConfig.seatBoxWidth;
        const medallionHalf =
          (tableConfig.medallionSize + (isSelected ? 6 : 4)) / 2;

        return (
          <Pressable
            key={player.id}
            testID={`seat-node-${player.id}`}
            accessibilityRole="button"
            accessibilityLabel={`${player.seatIndex + 1}号 ${player.name}`}
            hitSlop={HIT_SLOP_SM}
            onPress={() => openSeatModal(player.id)}
            style={({ pressed }) => [
              styles.seatNode,
              {
                width: boxWidth,
                left: seatX - boxWidth / 2,
                top: seatY - medallionHalf,
              },
              pressed ? styles.pressed : null,
            ]}
          >
            <View style={styles.medallionAnchor}>
              <RoleMedallion
                size={tableConfig.medallionSize}
                seatNumber={player.seatIndex + 1}
                roleName={isBlind ? '？' : (resolved.mainRole?.name ?? '未知')}
                faction={isBlind ? undefined : resolved.mainRole?.faction}
                imageUrl={isBlind ? undefined : resolved.mainRole?.imageUrl}
                overrideRoleName={
                  isBlind ? undefined : resolved.overrideRole?.name
                }
                overrideImageUrl={
                  isBlind ? undefined : resolved.overrideRole?.imageUrl
                }
                overrideFaction={
                  isBlind ? undefined : resolved.overrideRole?.faction
                }
                nightRank={nightRank}
                nightKind={nightKind ?? undefined}
                onDarkDial={false}
                selected={isSelected}
                dead={Boolean(live?.dead)}
              />

              {!isBlind &&
              live &&
              (live.conditions.length > 0 || live.customStatuses.length > 0) ? (
                <View pointerEvents="none" style={styles.conditionDotsBadge}>
                  {live.conditions.map((cond) => (
                    <View
                      key={cond}
                      style={[
                        styles.conditionDot,
                        {
                          backgroundColor:
                            cond === 'poisoned'
                              ? COLORS.poisoned
                              : cond === 'drunk'
                                ? COLORS.drunk
                                : COLORS.loric,
                        },
                      ]}
                    />
                  ))}
                  {live.customStatuses.length > 0 ? (
                    <View
                      style={[
                        styles.conditionDot,
                        { backgroundColor: COLORS.klein },
                      ]}
                    />
                  ) : null}
                </View>
              ) : null}
            </View>

            <Text
              numberOfLines={1}
              style={[
                styles.seatNickname,
                live?.dead ? styles.seatTextDead : null,
              ]}
            >
              {player.name}
            </Text>
            <Text
              numberOfLines={1}
              style={[
                styles.seatRoleName,
                {
                  color: isBlind
                    ? COLORS.inkMuted
                    : getFactionColor(resolved.trueRole?.faction),
                },
                live?.dead ? styles.seatTextDead : null,
              ]}
            >
              {isBlind
                ? '身份隐藏'
                : resolved.overrideRole
                  ? `${resolved.mainRole?.name ?? ''}·${resolved.overrideRole.name}`
                  : (resolved.mainRole?.name ?? '未指派')}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );

  return (
    <KeyboardAvoidingView
      testID={testID}
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={
        Platform.OS === 'android' ? Math.max(insets.top, 24) : 0
      }
    >
      {/* Compact Quiet Top Bar */}
      <View style={styles.topBar}>
        <Pressable
          testID="editor-back-btn"
          accessibilityRole="button"
          accessibilityLabel="返回手札"
          onPress={() => {
            triggerHaptic('selection');
            onBack();
          }}
          style={({ pressed }) => [
            styles.backBtn,
            pressed ? styles.pressed : null,
          ]}
        >
          <ChevronLeft size={20} strokeWidth={1.6} color={COLORS.ink} />
        </Pressable>

        <View style={styles.topBarCenter}>
          <Text style={styles.topBarScript} numberOfLines={1}>
            {scriptName}
          </Text>
          <Text style={styles.topBarMeta} numberOfLines={1}>
            {latestPhase.label} · 存活 {aliveStats.alive}/{aliveStats.total}
          </Text>
        </View>

        <View style={styles.topBarActions}>
          <Pressable
            testID="editor-replay-btn"
            accessibilityRole="button"
            accessibilityLabel="回放"
            onPress={() => {
              triggerHaptic('selection');
              if (onOpenReplay) {
                onOpenReplay();
              } else {
                setToastText('时间轴回放模式就绪');
              }
            }}
            style={({ pressed }) => [
              styles.topActionLink,
              pressed ? styles.pressed : null,
            ]}
          >
            <Play size={14} strokeWidth={1.6} color={COLORS.silver} />
            <Text style={styles.topActionText}>回放</Text>
          </Pressable>
          <View style={styles.topActionSep} />
          <Pressable
            testID="editor-export-btn"
            accessibilityRole="button"
            accessibilityLabel="导出"
            onPress={() => {
              triggerHaptic('selection');
              if (onOpenExport) {
                onOpenExport();
              } else {
                setToastText('长图与手札导出已就绪');
              }
            }}
            style={({ pressed }) => [
              styles.topActionLink,
              pressed ? styles.pressed : null,
            ]}
          >
            <Download size={14} strokeWidth={1.6} color={COLORS.silver} />
            <Text style={styles.topActionText}>导出</Text>
          </Pressable>
          <View style={styles.topActionSep} />
          <Pressable
            testID="editor-match-info-btn"
            accessibilityRole="button"
            accessibilityLabel="对局设置与分享"
            hitSlop={HIT_SLOP_SM}
            onPress={() => {
              triggerHaptic('selection');
              setMatchInfoModalOpen(true);
            }}
            style={({ pressed }) => [
              styles.topActionIconBtn,
              pressed ? styles.pressed : null,
            ]}
          >
            <SlidersHorizontal
              size={15}
              strokeWidth={1.7}
              color={COLORS.ink}
            />
          </Pressable>
        </View>
      </View>

      {/* Quiet Single-Line Hairline Night-Order Track */}
      {showNightStrip ? (
        <View testID="night-order-strip" style={styles.nightOrderStrip}>
          <View style={styles.nightOrderTagWrap}>
            <Text numberOfLines={1} style={styles.nightOrderTagText}>
              {nightKind === 'first' ? '首夜序' : '今夜序'}
            </Text>
          </View>
          <View style={styles.nightOrderDivider} />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={styles.nightOrderScrollView}
            contentContainerStyle={styles.nightOrderScroll}
          >
            {nightOrderActors.map((actor) => {
              const live = liveStatusSync.byPlayerId.get(actor.player.id);
              const isSelected = selectedSeatId === actor.player.id;
              const roleLabel = isBlind
                ? '待唤醒'
                : localizeRoleName(actor.role, 'zh-CN');
              return (
                <Pressable
                  key={actor.slotKey}
                  testID={`night-order-chip-${actor.player.id}`}
                  accessibilityRole="button"
                  hitSlop={HIT_SLOP_SM}
                  onPress={() => openSeatModal(actor.player.id)}
                  style={({ pressed }) => [
                    styles.nightTrackItem,
                    isSelected ? styles.nightTrackItemSelected : null,
                    live?.dead ? styles.nightChipDead : null,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <View
                    style={[
                      styles.nightRankDot,
                      {
                        backgroundColor: isSelected
                          ? COLORS.klein
                          : nightKind === 'first'
                            ? COLORS.ink
                            : COLORS.klein,
                      },
                    ]}
                  >
                    <Text style={styles.nightRankDotText}>{actor.rank}</Text>
                  </View>
                  <Text style={styles.nightChipSeat}>
                    {actor.player.seatIndex + 1}号
                  </Text>
                  <Text
                    style={[
                      styles.nightChipRole,
                      {
                        color: isBlind
                          ? COLORS.inkSecondary
                          : getFactionColor(actor.role.faction),
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {roleLabel}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      {/* Upper Canvas: Silver-Frost White Round Table or Compact Ribbon */}
      {drawerSnap === 'expanded' ? (
        <View style={styles.compactSeatRibbon}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.compactSeatRibbonContent}
          >
            {timeline.latestPlayers.map((player) => {
              const resolved = resolveSeatRoles(
                player,
                match.script.roles,
                'zh-CN',
              );
              const live = liveStatusSync.byPlayerId.get(player.id);
              const isSelected = selectedSeatId === player.id;
              return (
                <Pressable
                  key={player.id}
                  testID={`seat-node-${player.id}`}
                  hitSlop={HIT_SLOP_SM}
                  onPress={() => openSeatModal(player.id)}
                  style={({ pressed }) => [
                    styles.ribbonSeatItem,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <RoleMedallion
                    size={36}
                    seatNumber={player.seatIndex + 1}
                    roleName={
                      isBlind ? '?' : (resolved.mainRole?.name ?? '未知')
                    }
                    faction={isBlind ? undefined : resolved.mainRole?.faction}
                    imageUrl={isBlind ? undefined : resolved.mainRole?.imageUrl}
                    overrideRoleName={
                      isBlind ? undefined : resolved.overrideRole?.name
                    }
                    overrideImageUrl={
                      isBlind ? undefined : resolved.overrideRole?.imageUrl
                    }
                    overrideFaction={
                      isBlind ? undefined : resolved.overrideRole?.faction
                    }
                    onDarkDial={false}
                    selected={isSelected}
                    dead={Boolean(live?.dead)}
                  />
                  <Text style={styles.ribbonSeatName} numberOfLines={1}>
                    {player.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : stageNeedsScroll ? (
        <ScrollView
          style={{ maxHeight: maxHalfStageHeight }}
          contentContainerStyle={styles.tableScrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {renderRoundTableCanvas()}
        </ScrollView>
      ) : (
        renderRoundTableCanvas()
      )}

      {/* Subtle Floating Toast Feedback */}
      {toastText && undoStack.length === 0 ? (
        <View style={styles.toastBar}>
          <Text style={styles.toastText} numberOfLines={1}>
            {toastText}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="关闭提示"
            hitSlop={HIT_SLOP_MD}
            onPress={() => {
              triggerHaptic('selection');
              setToastText(null);
            }}
            style={({ pressed }) => [
              styles.toastCloseBtn,
              pressed ? styles.pressed : null,
            ]}
          >
            <X size={14} strokeWidth={1.6} color={COLORS.silver} />
          </Pressable>
        </View>
      ) : null}

      {/* 6-Second Multi-Item Undo Delete Floating Bar */}
      {undoStack.length > 0 ? (
        <View
          testID="undo-delete-toast"
          style={[styles.undoToastBar, { bottom: bottomSafePad + SPACING.xs }]}
        >
          <Text style={styles.undoToastText} numberOfLines={1}>
            {undoStack.length > 1
              ? `已删除 ${undoStack.length} 条日志（6 秒内可逐条恢复）`
              : '已删除 1 条日志（6 秒内可恢复）'}
          </Text>
          <Pressable
            testID="undo-delete-btn"
            accessibilityRole="button"
            hitSlop={HIT_SLOP_SM}
            onPress={handleUndoDelete}
            style={({ pressed }) => [
              styles.undoRestoreBtn,
              pressed ? styles.pressed : null,
            ]}
          >
            <RotateCcw size={14} strokeWidth={1.6} color="#FFFFFF" />
            <Text style={styles.undoRestoreText}>恢复</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Lower Half: 3-Snap Bottom Drawer with Linear Multi-Phase Timeline */}
      <View
        testID="grimoire-bottom-drawer"
        style={[
          styles.drawerShell,
          drawerSnap === 'collapsed'
            ? [styles.drawerCollapsed, { paddingBottom: bottomSafePad }]
            : styles.drawerFlex,
        ]}
      >
        <View style={styles.drawerHeader}>
          <View style={styles.drawerHandleBar} />

          <View style={styles.drawerControlsRow}>
            <View style={styles.snapSegment}>
              {(
                [
                  { id: 'collapsed', label: '收起' },
                  { id: 'half', label: '半屏' },
                  { id: 'expanded', label: '展开' },
                ] as const
              ).map((snap) => {
                const active = drawerSnap === snap.id;
                return (
                  <Pressable
                    key={snap.id}
                    testID={`drawer-snap-${snap.id}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    hitSlop={HIT_SLOP_SM}
                    onPress={() => {
                      triggerHaptic('selection');
                      setDrawerSnap(snap.id);
                    }}
                    style={({ pressed }) => [
                      styles.snapBtn,
                      active ? styles.snapBtnActive : null,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <Text
                      style={[
                        styles.snapBtnText,
                        active ? styles.snapBtnTextActive : null,
                      ]}
                    >
                      {snap.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.eventCountWrap} testID="event-count-badge">
              <ScrollText size={14} strokeWidth={1.6} color={COLORS.silver} />
              <Text style={styles.eventCountText}>
                共 {match.events.length} 条
              </Text>
            </View>
          </View>

          {/* One-Hand Thumb Action Bar */}
          <View style={styles.thumbActionBar}>
            <Pressable
              testID="editor-insert-image-btn"
              accessibilityRole="button"
              accessibilityLabel="插入图片"
              onPress={() => {
                triggerHaptic('light');
                setImageInsertOpen(true);
              }}
              style={({ pressed }) => [
                styles.thumbBtn,
                pressed ? styles.pressed : null,
              ]}
            >
              <ImagePlus size={14} strokeWidth={1.7} color={COLORS.klein} />
              <Text style={styles.thumbBtnText}>插入图片</Text>
            </Pressable>

            <Pressable
              testID="thumb-add-note-btn"
              accessibilityRole="button"
              onPress={() => {
                triggerHaptic('light');
                openQuickLog('main', latestPhase.id);
              }}
              style={({ pressed }) => [
                styles.thumbBtn,
                styles.thumbBtnPrimary,
                pressed ? styles.pressed : null,
              ]}
            >
              <Plus size={14} strokeWidth={1.6} color="#FFFFFF" />
              <Text style={styles.thumbBtnTextPrimary}>记一笔</Text>
            </Pressable>

            <Pressable
              testID="thumb-next-phase-btn"
              accessibilityRole="button"
              onPress={handleAdvancePhase}
              style={({ pressed }) => [
                styles.thumbBtn,
                pressed ? styles.pressed : null,
              ]}
            >
              <FastForward size={14} strokeWidth={1.6} color={COLORS.silver} />
              <Text style={styles.thumbBtnText}>下一阶段</Text>
            </Pressable>
          </View>
        </View>

        {/* Linear Chronological Multi-Phase Log Stream (hidden when collapsed) */}
        {drawerSnap !== 'collapsed' ? (
          <Animated.View
            style={[
              styles.logStreamWrap,
              {
                opacity: drawerOpacity,
                transform: [{ translateY: drawerOffsetY }],
              },
            ]}
          >
            <ScrollView
              style={styles.logScroll}
              contentContainerStyle={[
                styles.logScrollContent,
                { paddingBottom: bottomSafePad + SPACING.xl },
              ]}
              scrollEnabled={!isDraggingLog}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              <LogDragList
                phases={match.phases}
                eventsByPhase={eventsByPhase}
                players={timeline.latestPlayers}
                roles={match.script.roles}
                isBlind={isBlind}
                latestPhaseId={latestPhase.id}
                serverBaseUrl={authSync.serverBaseUrl}
                onPressEvent={handleOpenLogEditModal}
                onPressImage={(images, index) =>
                  setLightboxState({ images, index })
                }
                onBackfillPhase={handleBackfillPhase}
                onReorderEvent={handleReorderEvent}
                onDragStateChange={setIsDraggingLog}
              />
            </ScrollView>
          </Animated.View>
        ) : null}
      </View>

      {/* Log Edit / Delete Modal */}
      {editingEvent ? (
        <Modal
          visible
          transparent
          statusBarTranslucent
          animationType="fade"
          onRequestClose={handleCloseLogEditModal}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            keyboardVerticalOffset={
              Platform.OS === 'android' ? Math.max(insets.top, 24) : 0
            }
            style={styles.editModalKeyboardWrap}
          >
            <View style={styles.editModalBackdrop}>
              <Pressable
                style={StyleSheet.absoluteFill}
                onPress={handleCloseLogEditModal}
              />
              <View
                testID="log-edit-modal"
                style={[
                  styles.editModalCard,
                  {
                    width: editModalMaxWidth,
                    paddingBottom: Math.max(insets.bottom, SPACING.md),
                  },
                ]}
              >
                <View style={styles.editModalHeader}>
                  <Text style={styles.editModalTitle}>编辑 / 删除日志</Text>
                  <Pressable
                    testID="log-edit-close"
                    accessibilityRole="button"
                    accessibilityLabel="关闭编辑弹窗"
                    hitSlop={HIT_SLOP_SM}
                    onPress={handleCloseLogEditModal}
                    style={({ pressed }) => [
                      styles.editModalCloseBtn,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <X size={18} strokeWidth={1.6} color={COLORS.ink} />
                  </Pressable>
                </View>

                <View style={styles.editModalBody}>
                  <Text style={TYPOGRAPHY.overline}>日志内容</Text>
                  <TextInput
                    testID="log-edit-input"
                    value={editingDraftText}
                    onChangeText={setEditingDraftText}
                    multiline
                    placeholder="输入日志内容..."
                    placeholderTextColor={COLORS.inkMuted}
                    style={styles.editModalInput}
                  />

                  <Text style={TYPOGRAPHY.overline}>所属阶段</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={styles.editPhaseChipRow}
                  >
                    {match.phases.map((phase) => {
                      const active = editingPhaseId === phase.id;
                      return (
                        <Pressable
                          key={phase.id}
                          testID={`log-edit-phase-${phase.id}`}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          hitSlop={HIT_SLOP_SM}
                          onPress={() => {
                            triggerHaptic('selection');
                            setEditingPhaseId(phase.id);
                          }}
                          style={({ pressed }) => [
                            styles.editPhaseChip,
                            active ? styles.editPhaseChipActive : null,
                            pressed ? styles.pressed : null,
                          ]}
                        >
                          <Text
                            style={[
                              styles.editPhaseChipText,
                              active ? styles.editPhaseChipTextActive : null,
                            ]}
                          >
                            {phase.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>

                  <View style={styles.editImagesHeaderRow}>
                    <Text style={TYPOGRAPHY.overline}>
                      附图（{editingImages.length}/{MAX_EDIT_IMAGES}）
                    </Text>
                    <Pressable
                      testID="log-edit-add-image-btn"
                      accessibilityRole="button"
                      accessibilityLabel="添加图片"
                      disabled={
                        editingUploadingImage ||
                        editingImages.length >= MAX_EDIT_IMAGES
                      }
                      hitSlop={HIT_SLOP_SM}
                      onPress={() => {
                        void handleAddEditingImages();
                      }}
                      style={({ pressed }) => [
                        styles.editAddImageBtn,
                        editingUploadingImage ||
                        editingImages.length >= MAX_EDIT_IMAGES
                          ? styles.editBtnDisabled
                          : null,
                        pressed ? styles.pressed : null,
                      ]}
                    >
                      {editingUploadingImage ? (
                        <ActivityIndicator size="small" color={COLORS.klein} />
                      ) : (
                        <ImagePlus
                          size={13}
                          strokeWidth={1.7}
                          color={COLORS.klein}
                        />
                      )}
                      <Text style={styles.editAddImageBtnText}>
                        {editingUploadingImage ? '处理中…' : '+ 添加图片'}
                      </Text>
                    </Pressable>
                  </View>

                  {editingImages.length > 0 ? (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      keyboardShouldPersistTaps="handled"
                      contentContainerStyle={styles.editImageStrip}
                    >
                      {editingImages.map((img, idx) => {
                        const uri = resolveImageUri(
                          img.dataUrl,
                          authSync.serverBaseUrl,
                        );
                        return (
                          <View
                            key={`${img.id}-${idx}`}
                            testID={`log-edit-image-thumb-${idx}`}
                            style={styles.editImageThumbCard}
                          >
                            {uri ? (
                              <Image
                                source={{ uri }}
                                resizeMode="cover"
                                style={styles.editImageThumbImg}
                              />
                            ) : null}
                            <Pressable
                              testID={`log-edit-image-remove-${idx}`}
                              accessibilityRole="button"
                              accessibilityLabel={`删除第 ${idx + 1} 张附图`}
                              hitSlop={HIT_SLOP_SM}
                              onPress={() => handleRemoveEditingImage(idx)}
                              style={({ pressed }) => [
                                styles.editImageRemoveBtn,
                                pressed ? styles.pressed : null,
                              ]}
                            >
                              <X size={12} strokeWidth={1.8} color="#FFFFFF" />
                            </Pressable>
                          </View>
                        );
                      })}
                    </ScrollView>
                  ) : null}

                  <View style={styles.editOrderRow}>
                    <Text style={TYPOGRAPHY.overline}>快捷调序</Text>
                    <View style={styles.editOrderBtns}>
                      <Pressable
                        testID="log-edit-move-up"
                        accessibilityRole="button"
                        disabled={!canEditMoveUp}
                        hitSlop={HIT_SLOP_SM}
                        onPress={() => handleMoveEditingEvent('up')}
                        style={({ pressed }) => [
                          styles.editOrderBtn,
                          !canEditMoveUp ? styles.editBtnDisabled : null,
                          pressed && canEditMoveUp ? styles.pressed : null,
                        ]}
                      >
                        <ArrowUp
                          size={13}
                          strokeWidth={1.7}
                          color={COLORS.ink}
                        />
                        <Text style={styles.editOrderBtnText}>上移</Text>
                      </Pressable>

                      <Pressable
                        testID="log-edit-move-down"
                        accessibilityRole="button"
                        disabled={!canEditMoveDown}
                        hitSlop={HIT_SLOP_SM}
                        onPress={() => handleMoveEditingEvent('down')}
                        style={({ pressed }) => [
                          styles.editOrderBtn,
                          !canEditMoveDown ? styles.editBtnDisabled : null,
                          pressed && canEditMoveDown ? styles.pressed : null,
                        ]}
                      >
                        <ArrowDown
                          size={13}
                          strokeWidth={1.7}
                          color={COLORS.ink}
                        />
                        <Text style={styles.editOrderBtnText}>下移</Text>
                      </Pressable>
                    </View>
                  </View>
                </View>

                <View style={styles.editModalFooter}>
                  <Pressable
                    testID="log-edit-delete-btn"
                    accessibilityRole="button"
                    hitSlop={HIT_SLOP_SM}
                    onPress={handleDeleteEditingEvent}
                    style={({ pressed }) => [
                      styles.editDeleteBtn,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <Trash2
                      size={14}
                      strokeWidth={1.6}
                      color={COLORS.crimson}
                    />
                    <Text style={styles.editDeleteBtnText}>删除</Text>
                  </Pressable>

                  <View style={styles.editModalFooterRight}>
                    <Pressable
                      testID="log-edit-cancel-btn"
                      accessibilityRole="button"
                      hitSlop={HIT_SLOP_SM}
                      onPress={handleCloseLogEditModal}
                      style={({ pressed }) => [
                        styles.editCancelBtn,
                        pressed ? styles.pressed : null,
                      ]}
                    >
                      <Text style={styles.editCancelBtnText}>取消</Text>
                    </Pressable>

                    <Pressable
                      testID="log-edit-save-btn"
                      accessibilityRole="button"
                      disabled={
                        editingUploadingImage ||
                        (editingDraftText.trim().length === 0 &&
                          editingImages.length === 0)
                      }
                      hitSlop={HIT_SLOP_SM}
                      onPress={handleSaveEditModal}
                      style={({ pressed }) => [
                        styles.editSaveBtn,
                        editingUploadingImage ||
                        (editingDraftText.trim().length === 0 &&
                          editingImages.length === 0)
                          ? styles.editBtnDisabled
                          : null,
                        pressed &&
                        !editingUploadingImage &&
                        (editingDraftText.trim().length > 0 ||
                          editingImages.length > 0)
                          ? styles.pressed
                          : null,
                      ]}
                    >
                      <Text style={styles.editSaveBtnText}>保存</Text>
                    </Pressable>
                  </View>
                </View>
              </View>
            </View>
          </KeyboardAvoidingView>
        </Modal>
      ) : null}

      {/* Unified Player Record Modal (Quick Abilities + Free Record + Seat Manage + Global Switch) */}
      <PlayerRecordModal
        visible={Boolean(selectedPlayer)}
        match={match}
        phase={latestPhase}
        player={selectedPlayer}
        allPlayers={timeline.latestPlayers}
        liveStatusSync={liveStatusSync}
        initialPhaseId={playerRecordPhaseId ?? latestPhase.id}
        isBlind={isBlind}
        onClose={closeSeatModal}
        onCommitEvent={handleCommitStructuredEvent}
        onUpdateMatch={handleUpdateMatch}
        onOpenSeatManage={(seatId) => {
          closeSeatModal();
          setSeatManageTargetId(seatId);
        }}
        onSwitchToGlobal={(phaseId) => {
          closeSeatModal();
          openQuickLog('main', phaseId);
        }}
      />

      {/* Multi-Step Ability Action Sheet (invoked from Storyteller / QuickLog) */}
      <AbilityActionSheet
        visible={Boolean(pendingAbility)}
        match={match}
        phase={pendingAbilityPhase}
        actor={pendingAbility?.actor ?? null}
        actorLabel={pendingAbility?.actorLabel}
        role={pendingAbility?.role ?? null}
        suggestion={pendingAbility?.suggestion ?? null}
        allPlayers={timeline.latestPlayers}
        liveStatusSync={liveStatusSync}
        onClose={() => setPendingAbility(null)}
        onCommit={handleCommitAbilityAction}
      />

      {/* Seat Manage Sheet (Rename, Role, Cognitive Override, Reminders, Swap, Awards) */}
      <SeatManageSheet
        visible={Boolean(seatManagePlayer)}
        match={match}
        player={seatManagePlayer}
        allPlayers={timeline.latestPlayers}
        liveStatusSync={liveStatusSync}
        onClose={() => setSeatManageTargetId(null)}
        onChangeMatch={commitMatch}
        onSelectSeat={(pid) => {
          setSeatManageTargetId(null);
          openSeatModal(pid);
        }}
      />

      {/* Global / Storyteller / Backfill Quick Log Modal */}
      <QuickLogModal
        visible={quickLogState.open}
        match={match}
        phase={quickLogTargetPhase}
        allPlayers={timeline.latestPlayers}
        liveStatusSync={liveStatusSync}
        initialSection={quickLogState.initialSection}
        initialPhaseId={quickLogState.initialPhaseId ?? latestPhase.id}
        onClose={() =>
          setQuickLogState((prev) => ({ ...prev, open: false }))
        }
        onCommitEvent={handleCommitStructuredEvent}
        onUpdateMatch={handleUpdateMatch}
        onSetOutcome={handleSetOutcome}
        onOpenRoleAbility={(seatId, phaseId) => {
          setQuickLogState((prev) => ({ ...prev, open: false }));
          openSeatModal(seatId, phaseId);
        }}
        onLaunchAbilityAction={({ role, suggestion, phaseId }) => {
          setQuickLogState((prev) => ({ ...prev, open: false }));
          setPendingAbility({
            actor: null,
            actorLabel: '说书人',
            role,
            suggestion,
            phaseId,
          });
        }}
        onOpenSeatManage={(playerId) => {
          setQuickLogState((prev) => ({ ...prev, open: false }));
          setSeatManageTargetId(playerId);
        }}
      />
      {/* Image Insert Modal */}
      <ImageInsertModal
        visible={imageInsertOpen}
        phases={match.phases}
        initialPhaseId={latestPhase.id}
        onClose={() => setImageInsertOpen(false)}
        onCommitEvent={(ev) => {
          handleCommitStructuredEvent(ev);
          setImageInsertOpen(false);
        }}
      />

      {/* Full-Screen Image Lightbox */}
      <ImageLightboxModal
        visible={lightboxState !== null}
        images={lightboxState?.images ?? []}
        initialIndex={lightboxState?.index ?? 0}
        serverBaseUrl={authSync.serverBaseUrl}
        onClose={() => setLightboxState(null)}
      />

      {/* Match Title, Visibility & Share Link Modal */}
      <MatchInfoShareModal
        visible={matchInfoModalOpen}
        match={match}
        onClose={() => setMatchInfoModalOpen(false)}
        onSaveTitle={(_nextTitle, updatedMatch) => {
          commitMatch(updatedMatch);
          setToastText('对局标题已更新');
        }}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.canvas,
    position: 'relative',
  },
  topBar: {
    minHeight: 48,
    paddingHorizontal: SPACING.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    gap: SPACING.xs,
  },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBarCenter: {
    flex: 1,
    alignItems: 'flex-start',
    gap: 2,
  },
  topBarScript: {
    fontFamily: FONTS.display,
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.ink,
    letterSpacing: 0.3,
  },
  topBarMeta: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  topBarActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  topActionLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 6,
    minHeight: 40,
    minWidth: 40,
    borderRadius: RADII.sm,
  },
  topActionIconBtn: {
    width: 36,
    height: 36,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topActionSep: {
    width: 1,
    height: 16,
    backgroundColor: COLORS.hairline,
  },
  topActionText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.silver,
  },

  // Architectural Single-Line Night-Order Track (sharp 0-2px chips + Klein Blue indicator)
  nightOrderStrip: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: SPACING.md,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    gap: SPACING.sm,
    overflow: 'hidden',
  },
  nightOrderTagWrap: {
    flexShrink: 0,
    justifyContent: 'center',
  },
  nightOrderTagText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    lineHeight: 16,
    fontWeight: '600',
    color: COLORS.ink,
    flexShrink: 0,
  },
  nightOrderDivider: {
    width: 1,
    height: 12,
    backgroundColor: COLORS.hairline,
    flexShrink: 0,
  },
  nightOrderScrollView: {
    flex: 1,
    minWidth: 0,
  },
  nightOrderScroll: {
    alignItems: 'center',
    paddingRight: SPACING.md,
    paddingVertical: SPACING.xs,
    gap: SPACING.sm,
  },
  nightTrackItem: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  nightTrackItemSelected: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.klein,
  },
  nightChipDead: {
    opacity: 0.45,
  },
  nightRankDot: {
    width: 16,
    height: 16,
    borderRadius: RADII.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nightRankDotText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '600',
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  nightChipSeat: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '500',
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  nightChipRole: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '500',
    maxWidth: 68,
  },

  // Compact Ribbon when drawer expanded
  compactSeatRibbon: {
    height: 84,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    justifyContent: 'center',
  },
  compactSeatRibbonContent: {
    paddingHorizontal: SPACING.md,
    alignItems: 'center',
    gap: SPACING.md,
  },
  ribbonSeatItem: {
    alignItems: 'center',
    width: 52,
    gap: SPACING.xs,
  },
  ribbonSeatName: {
    fontFamily: FONTS.body,
    fontSize: 10,
    color: COLORS.inkSecondary,
  },

  // Pure Marble White Round Table Canvas
  tableScrollContent: {
    alignItems: 'center',
  },
  tableStage: {
    alignSelf: 'center',
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: COLORS.canvas,
  },
  centerDial: {
    position: 'absolute',
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.sm,
    gap: SPACING.xs,
    overflow: 'hidden',
  },
  centerDialHandLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  crystalScript: {
    fontFamily: FONTS.display,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
    letterSpacing: 0.3,
  },
  perspectiveToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm,
    minHeight: 24,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  perspectiveToggleBlind: {
    backgroundColor: COLORS.crimsonTint,
    borderColor: COLORS.crimson,
  },
  perspectiveText: {
    fontFamily: FONTS.body,
    fontSize: 10,
    fontWeight: '500',
    color: COLORS.ink,
  },
  perspectiveTextBlind: {
    color: COLORS.crimson,
    fontWeight: '600',
  },

  // Seat Node
  seatNode: {
    position: 'absolute',
    alignItems: 'center',
  },
  medallionAnchor: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  conditionDotsBadge: {
    position: 'absolute',
    left: -4,
    bottom: -2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.ink,
  },
  conditionDot: {
    width: 4,
    height: 4,
    borderRadius: RADII.xs,
  },
  seatNickname: {
    marginTop: 2,
    fontFamily: FONTS.body,
    fontSize: 10,
    lineHeight: 11,
    fontWeight: '500',
    color: COLORS.ink,
    textAlign: 'center',
  },
  seatRoleName: {
    fontFamily: FONTS.body,
    fontSize: 10,
    lineHeight: 11,
    fontWeight: '500',
    textAlign: 'center',
  },
  seatTextDead: {
    opacity: 0.52,
  },

  // Architectural Floating Toast (sharp 0-2px, zero soft shadow)
  toastBar: {
    position: 'absolute',
    top: 56,
    left: SPACING.lg,
    right: SPACING.lg,
    zIndex: 30,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingLeft: SPACING.md,
    paddingRight: SPACING.xs,
    minHeight: 40,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
  },
  toastText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.ink,
  },
  toastCloseBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
  },

  // 6-second Multi-Item Undo Delete Toast (sharp 0-2px, zero soft shadow)
  undoToastBar: {
    position: 'absolute',
    bottom: SPACING.lg,
    left: SPACING.md,
    right: SPACING.md,
    zIndex: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
  },
  undoToastText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  undoRestoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    minHeight: 40,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.klein,
  },
  undoRestoreText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
  },

  // 3-Snap Bottom Drawer (sharp 0-2px, 1.5px #0B0C10 entablature beam, zero soft shadow)
  drawerShell: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: RADII.sm,
    borderTopRightRadius: RADII.sm,
    borderTopWidth: 1.5,
    borderColor: COLORS.ink,
  },
  drawerFlex: {
    flex: 1,
  },
  drawerCollapsed: {
    paddingBottom: SPACING.md,
  },
  drawerHeader: {
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.sm,
    gap: SPACING.sm,
    borderTopLeftRadius: RADII.sm,
    borderTopRightRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  drawerHandleBar: {
    width: 36,
    height: 2,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.ink,
    alignSelf: 'center',
  },
  drawerControlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  snapSegment: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.elevated,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    padding: 2,
    gap: 2,
  },
  snapBtn: {
    paddingHorizontal: SPACING.md,
    minHeight: 34,
    minWidth: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.xs,
  },
  snapBtnActive: {
    backgroundColor: COLORS.ink,
  },
  snapBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.inkSecondary,
  },
  snapBtnTextActive: {
    color: '#FFFFFF',
    fontWeight: '600',
  },
  eventCountWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  eventCountText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '500',
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  thumbActionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  thumbBtn: {
    flex: 1,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  thumbBtnPrimary: {
    backgroundColor: COLORS.klein,
    borderColor: COLORS.klein,
  },
  thumbBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.ink,
  },
  thumbBtnTextPrimary: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
  },

  // Linear Log Stream
  logStreamWrap: {
    flex: 1,
    backgroundColor: COLORS.surface,
  },
  logScroll: {
    flex: 1,
  },
  logScrollContent: {
    paddingBottom: SPACING.xxl,
  },

  // Log Edit / Delete Modal (Constructivist Geometry)
  editModalKeyboardWrap: {
    flex: 1,
  },
  editModalBackdrop: {
    flex: 1,
    backgroundColor: COLORS.scrim,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
  },
  editModalCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.sm,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    overflow: 'hidden',
  },
  editModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    backgroundColor: COLORS.canvas,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  editModalTitle: {
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.ink,
  },
  editModalCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editModalBody: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.md,
    gap: SPACING.sm,
  },
  editModalInput: {
    minHeight: 84,
    maxHeight: 160,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.ink,
    color: COLORS.ink,
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 20,
    textAlignVertical: 'top',
  },
  editPhaseChipRow: {
    gap: SPACING.sm,
    paddingVertical: 2,
  },
  editPhaseChip: {
    minHeight: 34,
    paddingHorizontal: SPACING.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  editPhaseChipActive: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.klein,
  },
  editPhaseChipText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.inkSecondary,
  },
  editPhaseChipTextActive: {
    color: COLORS.klein,
    fontWeight: '600',
  },
  editImagesHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: SPACING.xs,
  },
  editAddImageBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 30,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.kleinTint,
    borderWidth: 1,
    borderColor: COLORS.kleinHairline,
  },
  editAddImageBtnText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.klein,
  },
  editImageStrip: {
    gap: SPACING.sm,
    paddingVertical: 2,
  },
  editImageThumbCard: {
    width: 68,
    height: 68,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.ink,
    backgroundColor: COLORS.canvas,
    overflow: 'hidden',
    position: 'relative',
  },
  editImageThumbImg: {
    width: '100%',
    height: '100%',
  },
  editImageRemoveBtn: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 20,
    height: 20,
    borderRadius: RADII.xs,
    backgroundColor: 'rgba(11, 12, 16, 0.86)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  editOrderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: SPACING.xs,
  },
  editOrderBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  editOrderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 34,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  editOrderBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.ink,
  },
  editModalFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
    gap: SPACING.sm,
  },
  editModalFooterRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  editDeleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    minHeight: 40,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.crimsonTint,
    borderWidth: 1,
    borderColor: 'rgba(200, 29, 43, 0.42)',
  },
  editDeleteBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.crimson,
  },
  editCancelBtn: {
    minHeight: 40,
    paddingHorizontal: SPACING.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  editCancelBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.inkSecondary,
  },
  editSaveBtn: {
    minHeight: 40,
    paddingHorizontal: SPACING.lg,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
    backgroundColor: COLORS.klein,
  },
  editSaveBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  editBtnDisabled: {
    opacity: 0.4,
  },
  pressed: {
    opacity: 0.72,
  },
});
