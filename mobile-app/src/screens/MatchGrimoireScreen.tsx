import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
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
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FastForward,
  Moon,
  Play,
  Plus,
  RotateCcw,
  ScrollText,
  Skull,
  Sun,
  Trash2,
  X,
} from 'lucide-react-native';
import {
  advancePhase,
  appendEvent,
  buildNightOrderPlan,
  computeRoleTruthHint,
  deriveLivePlayerStatuses,
  derivePlayerTimeline,
  inferPlayerAbilitySuggestionReport,
  localizeRoleName,
  localizeScriptName,
  parseLogText,
  removeEvent,
  reorderEvents,
  resolveSeatRoles,
  togglePlayerStatusOverride,
  updateEvent,
  type AbilitySuggestion,
  type EffectivePlayer,
  type GameEvent,
  type Match,
  type Phase,
  type RoleDef,
  type StatusPatch,
} from '../core/sharedEngine';
import { LunarPhaseStrip, RoleMedallion } from '../components/TarotPrimitives';
import {
  AbilityActionSheet,
  type AbilityActionCommitMeta,
} from '../components/AbilityActionSheet';
import { SeatManageSheet } from '../components/SeatManageSheet';
import { StorytellerActionSheet } from '../components/StorytellerActionSheet';
import { QuickLogModal } from '../components/QuickLogModal';
import { triggerHaptic } from '../motion/haptics';
import {
  HOROLOGY_DURATION,
  HOROLOGY_EASE_OUT,
  HOROLOGY_SPRINGS,
  HorologySheetMotion,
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
  getFactionLabel,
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

const PLAYER_STATUS_OVERRIDES_META_KEY = 'playerStatusOverrides';
const WORD_JOINER = '\u2060';
const LEADING_GLUE_PUNCT_RE = /^[ \t]*([。，；：！？、））」』,.!?;:]+)/;

const STATUS_TOGGLES: readonly {
  key: 'dead' | 'poisoned' | 'drunk' | 'mad';
  label: string;
  activeColor: string;
  activeBg: string;
  activeBorder: string;
}[] = [
  {
    key: 'dead',
    label: '死亡',
    activeColor: COLORS.crimson,
    activeBg: COLORS.crimsonTint,
    activeBorder: 'rgba(200, 29, 43, 0.42)',
  },
  {
    key: 'poisoned',
    label: '中毒',
    activeColor: COLORS.poisoned,
    activeBg: 'rgba(30, 122, 70, 0.10)',
    activeBorder: 'rgba(30, 122, 70, 0.42)',
  },
  {
    key: 'drunk',
    label: '醉酒',
    activeColor: COLORS.drunk,
    activeBg: 'rgba(138, 99, 29, 0.11)',
    activeBorder: 'rgba(138, 99, 29, 0.42)',
  },
  {
    key: 'mad',
    label: '疯狂',
    activeColor: COLORS.loric,
    activeBg: 'rgba(91, 56, 166, 0.10)',
    activeBorder: 'rgba(91, 56, 166, 0.42)',
  },
];

interface PendingAbilityContext {
  actor: EffectivePlayer | null;
  actorLabel?: string;
  role: RoleDef | null;
  suggestion: AbilitySuggestion;
}

interface UndoDeleteSnapshot {
  event: GameEvent;
  phaseId: string;
  indexInPhase: number;
  deletedAt: number;
}

const MAX_UNDO_STACK = 5;
const UNDO_WINDOW_MS = 6000;
const HIT_SLOP_SM = { top: 4, bottom: 4, left: 4, right: 4 } as const;
const HIT_SLOP_MD = { top: 8, bottom: 8, left: 8, right: 8 } as const;

function shortPhaseChipLabel(phase: Phase): string {
  if (phase.kind === 'setup') return '准备';
  if (phase.kind === 'night') return `第${phase.index}夜`;
  if (phase.kind === 'day') return `第${phase.index}天`;
  return phase.label ?? '终局';
}

function formatEventClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  const h = String(d.getHours()).padStart(2, '0');
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

function isDirectStaticSuggestion(suggestion: AbilitySuggestion): boolean {
  if (suggestion.action.kind === 'instant-snippet') return true;
  if (
    suggestion.action.kind === 'custom-quick-action' &&
    suggestion.action.isStatic
  ) {
    return true;
  }
  return false;
}

function phaseDialAngleDeg(phases: readonly Phase[], activePhaseId: string): number {
  const idx = phases.findIndex((p) => p.id === activePhaseId);
  if (idx <= 0) return 0;
  return (idx * 30) % 360;
}

/**
 * Inline nested <Text> log renderer using `parseLogText` and `\u2060` Word Joiner
 * before trailing CJK punctuation so `。` / `，` / `；` / `：` / `）` never wrap
 * onto an orphan new line.
 */
function FormattedLogText({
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
  const [drawerSnap, setDrawerSnap] = useState<DrawerSnap>(initialDrawerSnap);
  const [selectedSeatId, setSelectedSeatId] = useState<string | null>(
    initialSelectedSeatId,
  );
  const [exitingSeatId, setExitingSeatId] = useState<string | null>(null);
  const [isBlind, setIsBlind] = useState<boolean>(false);
  const [activePhaseId, setActivePhaseId] = useState<string>(
    () => match.phases[match.phases.length - 1]?.id ?? '',
  );
  const [toastText, setToastText] = useState<string | null>(null);

  const resolvedActivePhaseId = useMemo(
    () =>
      match.phases.some((p) => p.id === activePhaseId)
        ? activePhaseId
        : (match.phases[match.phases.length - 1]?.id ?? ''),
    [match.phases, activePhaseId],
  );

  // Interactive sheets & modals
  const [pendingAbility, setPendingAbility] =
    useState<PendingAbilityContext | null>(null);
  const [seatManageTargetId, setSeatManageTargetId] = useState<string | null>(
    null,
  );
  const [storytellerSheetOpen, setStorytellerSheetOpen] =
    useState<boolean>(false);
  const [quickLogOpen, setQuickLogOpen] = useState<boolean>(false);

  // Log item expand / inline edit / 6-second multi-item undo stack (up to 5)
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const [editingLogId, setEditingLogId] = useState<string | null>(null);
  const [editingLogDraft, setEditingLogDraft] = useState<string>('');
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

  // Mechanical damped hand angle for the center horological dial
  const [handAngleAnim] = useState(
    () =>
      new Animated.Value(
        phaseDialAngleDeg(match.phases, resolvedActivePhaseId),
      ),
  );
  const handSpringRef = useRef<Animated.CompositeAnimation | null>(null);

  // Pure-GPU drawer stream reveal on snap / phase switch
  const [drawerOpacity] = useState(() => new Animated.Value(1));
  const [drawerOffsetY] = useState(() => new Animated.Value(0));
  const drawerAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const didMountDrawerRef = useRef(false);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) {
        clearTimeout(undoTimerRef.current);
      }
      handSpringRef.current?.stop();
      drawerAnimRef.current?.stop();
    };
  }, []);

  const targetHandDeg = useMemo(
    () => phaseDialAngleDeg(match.phases, resolvedActivePhaseId),
    [match.phases, resolvedActivePhaseId],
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
  }, [
    resolvedActivePhaseId,
    drawerOffsetY,
    drawerOpacity,
    drawerSnap,
    reducedMotion,
  ]);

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

  const activePhase = useMemo(() => {
    return (
      match.phases.find((p) => p.id === resolvedActivePhaseId) ??
      match.phases[match.phases.length - 1]!
    );
  }, [match.phases, resolvedActivePhaseId]);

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

  const phaseEvents = useMemo(
    () => match.events.filter((ev) => ev.phaseId === activePhase.id),
    [match.events, activePhase.id],
  );

  const nightKind: 'first' | 'other' | null =
    activePhase.kind === 'night'
      ? activePhase.index <= 1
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

  const openSeatCard = (seatId: string) => {
    triggerHaptic('selection');
    setExitingSeatId(null);
    setSelectedSeatId(seatId);
  };

  const closeSeatCard = () => {
    triggerHaptic('selection');
    if (selectedSeatId) {
      setExitingSeatId(selectedSeatId);
    }
    setSelectedSeatId(null);
  };

  const renderedSeatId = selectedSeatId ?? exitingSeatId;

  const selectedPlayer = useMemo(
    () => timeline.latestPlayers.find((p) => p.id === renderedSeatId) ?? null,
    [timeline.latestPlayers, renderedSeatId],
  );

  const seatManagePlayer = useMemo(
    () =>
      timeline.latestPlayers.find((p) => p.id === seatManageTargetId) ?? null,
    [timeline.latestPlayers, seatManageTargetId],
  );

  const selectedResolved = useMemo(() => {
    if (!selectedPlayer) return null;
    return resolveSeatRoles(selectedPlayer, match.script.roles, 'zh-CN');
  }, [selectedPlayer, match.script.roles]);

  const selectedLiveStatus = useMemo(() => {
    if (!selectedPlayer) return undefined;
    return liveStatusSync.byPlayerId.get(selectedPlayer.id);
  }, [selectedPlayer, liveStatusSync]);

  const selectedTruthHint = useMemo(() => {
    if (!selectedPlayer || !selectedResolved) return null;
    const roleForTruth = selectedResolved.mainRole ?? selectedResolved.trueRole;
    if (!roleForTruth) return null;
    return computeRoleTruthHint({
      match,
      phase: activePhase,
      actorPlayer: selectedPlayer,
      actorRole: roleForTruth,
      allPlayers: timeline.latestPlayers,
      liveStatusSync,
      locale: 'zh-CN',
    });
  }, [
    match,
    activePhase,
    selectedPlayer,
    selectedResolved,
    timeline.latestPlayers,
    liveStatusSync,
  ]);

  const selectedSuggestionReport = useMemo(() => {
    if (!selectedPlayer || !selectedResolved) return null;
    const ctx = {
      phaseKind: activePhase.kind,
      phaseIndex: activePhase.index,
      actorDead: selectedLiveStatus?.dead ?? false,
      actorConditions: selectedLiveStatus?.conditions ?? [],
      actorOverrideRoleName: selectedResolved.overrideRole?.name,
      scriptRoles: match.script.roles,
      locale: 'zh-CN' as const,
    };
    const report = inferPlayerAbilitySuggestionReport(
      selectedResolved.trueRole,
      [],
      ctx,
    );
    if (
      report.suggestions.length === 0 &&
      selectedResolved.mainRole &&
      selectedResolved.mainRole.id !== selectedResolved.trueRole?.id
    ) {
      return inferPlayerAbilitySuggestionReport(
        selectedResolved.mainRole,
        [],
        ctx,
      );
    }
    return report;
  }, [
    selectedPlayer,
    selectedResolved,
    activePhase.kind,
    activePhase.index,
    selectedLiveStatus,
    match.script.roles,
  ]);

  const handleToggleStatus = (
    statusKey: 'dead' | 'poisoned' | 'drunk' | 'mad',
  ) => {
    if (!selectedPlayer) return;
    triggerHaptic('light');
    const currentMatch = matchRef.current;
    const currentTimeline = derivePlayerTimeline(currentMatch);
    const currentLiveSync = deriveLivePlayerStatuses(
      currentMatch,
      currentTimeline,
    );
    const nextOverrides = togglePlayerStatusOverride(
      currentMatch,
      currentLiveSync,
      selectedPlayer.id,
      statusKey,
    );
    const nextMeta = { ...(currentMatch.meta ?? {}) };
    if (Object.keys(nextOverrides).length === 0) {
      delete nextMeta[PLAYER_STATUS_OVERRIDES_META_KEY];
    } else {
      nextMeta[PLAYER_STATUS_OVERRIDES_META_KEY] = nextOverrides;
    }
    commitMatch({
      ...currentMatch,
      updatedAt: new Date().toISOString(),
      meta: Object.keys(nextMeta).length > 0 ? nextMeta : undefined,
    });
  };

  const handleTriggerQuickAction = (suggestion: AbilitySuggestion) => {
    if (!selectedPlayer || !selectedResolved) return;

    if (isDirectStaticSuggestion(suggestion)) {
      triggerHaptic('light');
      const actorToken = `@#${selectedPlayer.id}`;
      const snippet =
        suggestion.action.kind === 'instant-snippet'
          ? suggestion.action.buildSnippet(actorToken)
          : suggestion.action.kind === 'custom-quick-action'
            ? suggestion.action.template.replace(/\{actor\}/g, actorToken)
            : `${actorToken} 执行了「${suggestion.label}」`;
      const cleanText = snippet.replace(/[。.]$/, '') + '。';
      const ev: GameEvent = {
        id: `ev-quick-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        typeId: 'custom',
        phaseId: activePhase.id,
        at: new Date().toISOString(),
        actorPlayerIds: [selectedPlayer.id],
        payload: { quickActionId: suggestion.id },
        text: cleanText,
      };
      commitMatch(appendEvent(matchRef.current, ev));
      closeSeatCard();
      setToastText(`已记入：${suggestion.label}`);
      return;
    }

    triggerHaptic('selection');
    setPendingAbility({
      actor: selectedPlayer,
      role: selectedResolved.trueRole ?? selectedResolved.mainRole ?? null,
      suggestion,
    });
  };

  const handleCommitAbilityAction = (
    text: string,
    meta: AbilityActionCommitMeta,
  ) => {
    triggerHaptic('light');
    const eventId = `ev-ab-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const statusApply: StatusPatch[] | undefined =
      meta.statusApply && meta.statusApply.length > 0
        ? meta.statusApply.map((patch) => ({
            ...patch,
            sourceEventId: patch.sourceEventId ?? eventId,
          }))
        : undefined;

    const ev: GameEvent = {
      id: eventId,
      typeId: 'custom',
      phaseId: activePhase.id,
      at: new Date().toISOString(),
      ...(meta.actorPlayerIds ? { actorPlayerIds: meta.actorPlayerIds } : {}),
      ...(meta.targetPlayerIds ? { targetPlayerIds: meta.targetPlayerIds } : {}),
      ...(statusApply ? { statusApply } : {}),
      payload: meta.payload ?? {},
      text,
    };

    commitMatch(appendEvent(matchRef.current, ev));
    setPendingAbility(null);
    closeSeatCard();
    setToastText('已写入能力记录');
  };

  const handleCommitStructuredEvent = (
    ev: GameEvent,
    nextMatchOverride?: Match,
  ) => {
    triggerHaptic('light');
    const base = nextMatchOverride ?? matchRef.current;
    commitMatch(appendEvent(base, ev));
    setToastText('已写入本阶段日志');
  };

  const handleAdvancePhase = () => {
    triggerHaptic('light');
    const next = advancePhase(matchRef.current);
    commitMatch(next);
    const latest = next.phases[next.phases.length - 1];
    if (latest) {
      setActivePhaseId(latest.id);
      setToastText(`已进入 ${latest.label}`);
    }
  };

  const handleStartEditLog = (ev: GameEvent) => {
    triggerHaptic('selection');
    setEditingLogId(ev.id);
    setEditingLogDraft(ev.text ?? '');
  };

  const handleSaveEditLog = (eventId: string) => {
    const clean = editingLogDraft.trim();
    if (!clean) return;
    triggerHaptic('light');
    commitMatch(updateEvent(matchRef.current, eventId, { text: clean }));
    setEditingLogId(null);
    setEditingLogDraft('');
    setToastText('日志已更新');
  };

  const handleMoveLog = (
    ev: GameEvent,
    currentIndex: number,
    dir: 'up' | 'down',
  ) => {
    const currentMatch = matchRef.current;
    const currentPhaseEvents = currentMatch.events.filter(
      (item) => item.phaseId === activePhase.id,
    );
    const latestIndex = currentPhaseEvents.findIndex(
      (item) => item.id === ev.id,
    );
    const resolvedIndex = latestIndex >= 0 ? latestIndex : currentIndex;
    if (dir === 'up' && resolvedIndex <= 0) return;
    if (dir === 'down' && resolvedIndex >= currentPhaseEvents.length - 1) return;
    triggerHaptic('selection');
    const targetIndex = dir === 'up' ? resolvedIndex - 1 : resolvedIndex + 2;
    commitMatch(reorderEvents(currentMatch, ev.id, activePhase.id, targetIndex));
  };

  const scheduleUndoClear = () => {
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
    }
    undoTimerRef.current = setTimeout(() => {
      undoStackRef.current = [];
      setUndoStack([]);
      undoTimerRef.current = null;
    }, UNDO_WINDOW_MS);
  };

  const handleDeleteLog = (ev: GameEvent, indexInPhase: number) => {
    triggerHaptic('warning');
    const now = Date.now();
    const fresh = undoStackRef.current.filter(
      (item) => now - item.deletedAt < UNDO_WINDOW_MS,
    );
    const nextStack = [
      ...fresh,
      {
        event: ev,
        phaseId: activePhase.id,
        indexInPhase,
        deletedAt: now,
      },
    ].slice(-MAX_UNDO_STACK);
    undoStackRef.current = nextStack;
    setUndoStack(nextStack);
    setExpandedLogId(null);
    setEditingLogId(null);
    commitMatch(removeEvent(matchRef.current, ev.id));
    scheduleUndoClear();
  };

  const handleUndoDelete = () => {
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
  };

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
    const height = Math.ceil(cy + ry + staggerRy + medOuter / 2 + labelBlockHeight + 8);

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
    const idx = match.phases.findIndex((p) => p.id === activePhase.id);
    return Math.max(0, idx) % 5;
  }, [match.phases, activePhase.id]);

  const crystalHalf = tableConfig.crystalSize / 2;
  const seatCardVisible = Boolean(
    selectedSeatId && selectedPlayer && selectedResolved,
  );
  const hasInterference = Boolean(
    !isBlind &&
      selectedTruthHint &&
      selectedTruthHint.interferenceWarnings.length > 0,
  );
  const oddStaggerSeam = 2 * Math.max(1, Math.round(playerCount / 8));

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
            x1={Math.max(4, tableConfig.cx - tableConfig.rx - tableConfig.staggerRx - 16)}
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
            y1={Math.max(4, tableConfig.cy - tableConfig.ry - tableConfig.staggerRy - 12)}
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
          Math.cos(angle) * (tableConfig.rx + radialSign * tableConfig.staggerRx);
        const seatY =
          tableConfig.cy +
          Math.sin(angle) * (tableConfig.ry + radialSign * tableConfig.staggerRy);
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
            onPress={() => openSeatCard(player.id)}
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
            {activePhase.label} · 存活 {aliveStats.alive}/{aliveStats.total}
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
                  onPress={() => openSeatCard(actor.player.id)}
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
                  onPress={() => openSeatCard(player.id)}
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

      {/* Lower Half: 3-Snap Bottom Drawer */}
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
              <Text style={styles.eventCountText}>共 {match.events.length} 条</Text>
            </View>
          </View>

          {/* Quiet Phase Quick-Switch Strip */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.phaseChipsRow}
          >
            {match.phases.map((phase) => {
              const active = phase.id === activePhase.id;
              return (
                <Pressable
                  key={phase.id}
                  testID={`phase-chip-${phase.id}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  hitSlop={HIT_SLOP_SM}
                  onPress={() => {
                    triggerHaptic('selection');
                    setActivePhaseId(phase.id);
                  }}
                  style={({ pressed }) => [
                    styles.phaseChip,
                    active ? styles.phaseChipActive : null,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  {phase.kind === 'night' ? (
                    <Moon
                      size={12}
                      strokeWidth={1.6}
                      color={active ? COLORS.klein : COLORS.inkSecondary}
                    />
                  ) : phase.kind === 'day' ? (
                    <Sun
                      size={12}
                      strokeWidth={1.6}
                      color={active ? COLORS.klein : COLORS.inkSecondary}
                    />
                  ) : null}
                  <Text
                    style={[
                      styles.phaseChipText,
                      active ? styles.phaseChipTextActive : null,
                    ]}
                  >
                    {shortPhaseChipLabel(phase)}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* One-Hand Thumb Action Bar */}
          <View style={styles.thumbActionBar}>
            <Pressable
              testID="thumb-storyteller-btn"
              accessibilityRole="button"
              onPress={() => {
                triggerHaptic('light');
                setStorytellerSheetOpen(true);
              }}
              style={({ pressed }) => [
                styles.thumbBtn,
                pressed ? styles.pressed : null,
              ]}
            >
              <BookOpen size={14} strokeWidth={1.6} color={COLORS.silver} />
              <Text style={styles.thumbBtnText}>说书人</Text>
            </Pressable>

            <Pressable
              testID="thumb-add-note-btn"
              accessibilityRole="button"
              onPress={() => {
                triggerHaptic('light');
                setQuickLogOpen(true);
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

        {/* Open 1px Silver Hairline Log Stream (hidden when collapsed) */}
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
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {phaseEvents.length === 0 ? (
                <View style={styles.emptyLogWrap}>
                  <Text style={styles.emptyLogText}>
                    {activePhase.label} 暂无日志记录
                  </Text>
                </View>
              ) : (
                phaseEvents.map((ev, idx) => {
                  const isDeath =
                    ev.statusApply?.some(
                      (s) => s.statusId === 'dead' && s.op === 'add',
                    ) ?? false;
                  const isExpanded = expandedLogId === ev.id;
                  const isEditing = editingLogId === ev.id;
                  const isLast = idx === phaseEvents.length - 1;

                  return (
                    <View
                      key={ev.id}
                      style={[
                        styles.logOpenRow,
                        !isLast ? styles.logOpenRowBorder : null,
                      ]}
                    >
                      <Pressable
                        testID={`log-row-${ev.id}`}
                        onPress={() => {
                          if (isEditing) return;
                          triggerHaptic('selection');
                          setExpandedLogId((prev) =>
                            prev === ev.id ? null : ev.id,
                          );
                        }}
                        style={({ pressed }) => [
                          styles.logTouchBox,
                          pressed && !isEditing ? styles.pressed : null,
                        ]}
                      >
                        <View style={styles.logMetaRow}>
                          <Text style={styles.logSeq}>
                            #{String(idx + 1).padStart(2, '0')}
                          </Text>
                          <Text style={styles.logTime}>
                            {formatEventClock(ev.at)}
                          </Text>
                          {isDeath ? (
                            <Skull
                              size={12}
                              strokeWidth={1.6}
                              color={COLORS.crimson}
                            />
                          ) : null}
                        </View>

                        {isEditing ? (
                          <View style={styles.inlineEditBox}>
                            <TextInput
                              testID={`log-edit-input-${ev.id}`}
                              value={editingLogDraft}
                              onChangeText={setEditingLogDraft}
                              multiline
                              style={styles.inlineEditInput}
                            />
                            <View style={styles.inlineEditBtns}>
                              <Pressable
                                testID={`log-edit-save-${ev.id}`}
                                hitSlop={HIT_SLOP_SM}
                                onPress={() => handleSaveEditLog(ev.id)}
                                style={({ pressed }) => [
                                  styles.inlineSaveBtn,
                                  pressed ? styles.pressed : null,
                                ]}
                              >
                                <Text style={styles.inlineSaveText}>保存</Text>
                              </Pressable>
                              <Pressable
                                hitSlop={HIT_SLOP_SM}
                                onPress={() => {
                                  triggerHaptic('selection');
                                  setEditingLogId(null);
                                  setEditingLogDraft('');
                                }}
                                style={({ pressed }) => [
                                  styles.inlineCancelBtn,
                                  pressed ? styles.pressed : null,
                                ]}
                              >
                                <Text style={styles.inlineCancelText}>取消</Text>
                              </Pressable>
                            </View>
                          </View>
                        ) : (
                          <FormattedLogText
                            text={ev.text ?? ''}
                            players={timeline.latestPlayers}
                            roles={match.script.roles}
                            isBlind={isBlind}
                          />
                        )}
                      </Pressable>

                      {/* Compact Action Row when log item tapped */}
                      {isExpanded && !isEditing ? (
                        <View
                          testID={`log-actions-${ev.id}`}
                          style={styles.logActionRow}
                        >
                          <Pressable
                            testID={`log-edit-${ev.id}`}
                            hitSlop={HIT_SLOP_SM}
                            onPress={() => handleStartEditLog(ev)}
                            style={({ pressed }) => [
                              styles.logActionPill,
                              pressed ? styles.pressed : null,
                            ]}
                          >
                            <Edit3
                              size={12}
                              strokeWidth={1.6}
                              color={COLORS.silver}
                            />
                            <Text style={styles.logActionText}>编辑</Text>
                          </Pressable>

                          <Pressable
                            testID={`log-move-up-${ev.id}`}
                            disabled={idx === 0}
                            hitSlop={HIT_SLOP_SM}
                            onPress={() => handleMoveLog(ev, idx, 'up')}
                            style={({ pressed }) => [
                              styles.logActionPill,
                              idx === 0 ? styles.logActionDisabled : null,
                              pressed && idx !== 0 ? styles.pressed : null,
                            ]}
                          >
                            <ArrowUp
                              size={12}
                              strokeWidth={1.6}
                              color={COLORS.silver}
                            />
                            <Text style={styles.logActionText}>上移</Text>
                          </Pressable>

                          <Pressable
                            testID={`log-move-down-${ev.id}`}
                            disabled={idx === phaseEvents.length - 1}
                            hitSlop={HIT_SLOP_SM}
                            onPress={() => handleMoveLog(ev, idx, 'down')}
                            style={({ pressed }) => [
                              styles.logActionPill,
                              idx === phaseEvents.length - 1
                                ? styles.logActionDisabled
                                : null,
                              pressed && idx !== phaseEvents.length - 1
                                ? styles.pressed
                                : null,
                            ]}
                          >
                            <ArrowDown
                              size={12}
                              strokeWidth={1.6}
                              color={COLORS.silver}
                            />
                            <Text style={styles.logActionText}>下移</Text>
                          </Pressable>

                          <Pressable
                            testID={`log-delete-${ev.id}`}
                            hitSlop={HIT_SLOP_SM}
                            onPress={() => handleDeleteLog(ev, idx)}
                            style={({ pressed }) => [
                              styles.logActionPill,
                              styles.logDeletePill,
                              pressed ? styles.pressed : null,
                            ]}
                          >
                            <Trash2
                              size={12}
                              strokeWidth={1.6}
                              color={COLORS.crimson}
                            />
                            <Text style={styles.logDeleteText}>删除</Text>
                          </Pressable>
                        </View>
                      ) : null}
                    </View>
                  );
                })
              )}
            </ScrollView>
          </Animated.View>
        ) : null}
      </View>

      {/* Role Action Sheet Overlay (HorologySheetMotion pure GPU) */}
      <HorologySheetMotion
        visible={seatCardVisible}
        onExited={() => setExitingSeatId(null)}
        style={styles.tarotOverlaySheet}
      >
        {selectedPlayer && selectedResolved ? (
          <View testID="tarot-action-card" style={styles.tarotCardInner}>
            {/* Clean Card Header */}
            <View style={styles.tarotCardHead}>
              <RoleMedallion
                size={52}
                seatNumber={selectedPlayer.seatIndex + 1}
                roleName={
                  isBlind ? '？' : (selectedResolved.mainRole?.name ?? '未知')
                }
                faction={
                  isBlind ? undefined : selectedResolved.mainRole?.faction
                }
                imageUrl={
                  isBlind ? undefined : selectedResolved.mainRole?.imageUrl
                }
                overrideRoleName={
                  isBlind ? undefined : selectedResolved.overrideRole?.name
                }
                overrideImageUrl={
                  isBlind ? undefined : selectedResolved.overrideRole?.imageUrl
                }
                overrideFaction={
                  isBlind ? undefined : selectedResolved.overrideRole?.faction
                }
                onDarkDial={false}
                selected
                dead={Boolean(selectedLiveStatus?.dead)}
              />

              <View style={styles.tarotHeadInfo}>
                <Text style={styles.tarotSeatTitle} numberOfLines={1}>
                  {selectedPlayer.seatIndex + 1}号 · {selectedPlayer.name}
                </Text>
                <View style={styles.tarotRoleLine}>
                  <Text
                    style={[
                      styles.tarotRoleText,
                      {
                        color: isBlind
                          ? COLORS.inkSecondary
                          : getFactionColor(selectedResolved.mainRole?.faction),
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {isBlind ? '盲视隐藏' : selectedResolved.seatRoleLabel}
                  </Text>
                  {!isBlind && selectedResolved.trueRole ? (
                    <Text style={styles.tarotFactionMeta}>
                      · {getFactionLabel(selectedResolved.trueRole.faction)}
                    </Text>
                  ) : null}
                </View>
              </View>

              <View style={styles.tarotHeadBtns}>
                <Pressable
                  testID="tarot-seat-manage-btn"
                  accessibilityRole="button"
                  accessibilityLabel="调整座位与角色"
                  onPress={() => {
                    triggerHaptic('selection');
                    setSeatManageTargetId(selectedPlayer.id);
                  }}
                  style={({ pressed }) => [
                    styles.tarotAdjustTextBtn,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <Text style={styles.tarotAdjustText}>调整</Text>
                </Pressable>

                <Pressable
                  testID="tarot-card-close"
                  accessibilityRole="button"
                  accessibilityLabel="关闭角色行动卡"
                  onPress={closeSeatCard}
                  style={({ pressed }) => [
                    styles.tarotCloseBtn,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <X size={18} strokeWidth={1.6} color={COLORS.silver} />
                </Pressable>
              </View>
            </View>

            <ScrollView
              style={styles.tarotCardScroll}
              contentContainerStyle={[
                styles.tarotCardScrollContent,
                { paddingBottom: bottomSafePad + SPACING.md },
              ]}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {/* Quiet Left-Hairline Grimoire Truth & Interference Block */}
              <View
                testID="tarot-truth-hint"
                style={[
                  styles.truthRailBlock,
                  hasInterference ? styles.truthRailBlockWarn : null,
                ]}
              >
                <Text style={styles.truthRailLabel}>魔典真值</Text>
                <Text style={styles.truthSummary}>
                  {isBlind
                    ? '盲视模式下已隐去真值提示'
                    : (selectedTruthHint?.summary ??
                      `${selectedResolved.seatRoleLabel}当前无自动真值结论，可直接记入行动。`)}
                </Text>

                {!isBlind && selectedTruthHint?.detail ? (
                  <Text style={styles.truthDetail}>
                    {selectedTruthHint.detail}
                  </Text>
                ) : null}

                {hasInterference && selectedTruthHint ? (
                  <Text style={styles.truthWarning}>
                    干扰提醒：{selectedTruthHint.interferenceWarnings[0]}
                  </Text>
                ) : null}
              </View>

              {/* Compact Border-Light Status Toggles */}
              <View style={styles.statusToggleRow}>
                {STATUS_TOGGLES.map((item) => {
                  const isActive =
                    item.key === 'dead'
                      ? Boolean(selectedLiveStatus?.dead)
                      : Boolean(
                          selectedLiveStatus?.conditions.includes(item.key),
                        );
                  return (
                    <Pressable
                      key={item.key}
                      testID={`status-toggle-${item.key}`}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isActive }}
                      onPress={() => handleToggleStatus(item.key)}
                      style={({ pressed }) => [
                        styles.statusTogglePill,
                        isActive
                          ? {
                              backgroundColor: item.activeBg,
                              borderColor: item.activeBorder,
                            }
                          : null,
                        pressed ? styles.pressed : null,
                      ]}
                    >
                      <View
                        style={[
                          styles.statusToggleDot,
                          {
                            backgroundColor: isActive
                              ? item.activeColor
                              : COLORS.silverMuted,
                          },
                        ]}
                      />
                      <Text
                        style={[
                          styles.statusToggleText,
                          isActive ? { color: item.activeColor } : null,
                        ]}
                      >
                        {item.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Active Reminder Tokens Strip (when attached) */}
              {!isBlind &&
              selectedLiveStatus &&
              selectedLiveStatus.customStatuses.length > 0 ? (
                <View style={styles.reminderStripRow}>
                  {selectedLiveStatus.customStatuses.map((label) => (
                    <Pressable
                      key={label}
                      onPress={() => {
                        triggerHaptic('selection');
                        setSeatManageTargetId(selectedPlayer.id);
                      }}
                      style={({ pressed }) => [
                        styles.reminderBadgeChip,
                        pressed ? styles.pressed : null,
                      ]}
                    >
                      <Text style={styles.reminderBadgeText}>{label}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}

              {/* Open 1px Silver Hairline Quick Ability Actions */}
              <View style={styles.quickSection}>
                <View style={styles.quickSectionHead}>
                  <Text style={TYPOGRAPHY.overline}>快捷能力</Text>
                  <Text style={styles.quickSectionCount}>
                    {selectedSuggestionReport?.suggestions.length ?? 0}
                  </Text>
                </View>

                {selectedSuggestionReport &&
                selectedSuggestionReport.suggestions.length > 0 ? (
                  <View style={styles.quickOpenList}>
                    {selectedSuggestionReport.suggestions.map(
                      (suggestion, index, arr) => {
                        const isPrimary = index === 0;
                        const isLast = index === arr.length - 1;
                        return (
                          <Pressable
                            key={suggestion.id}
                            testID={`quick-action-btn-${index}`}
                            accessibilityRole="button"
                            accessibilityLabel={suggestion.label}
                            onPress={() => handleTriggerQuickAction(suggestion)}
                            style={({ pressed }) => [
                              styles.quickActionRow,
                              !isLast ? styles.quickActionRowBorder : null,
                              isPrimary ? styles.quickActionRowPrimary : null,
                              pressed ? styles.pressed : null,
                            ]}
                          >
                            <View
                              style={[
                                styles.quickActionRail,
                                isPrimary ? styles.quickActionRailPrimary : null,
                              ]}
                            />
                            <View style={styles.quickActionTexts}>
                              <Text
                                style={[
                                  styles.quickActionLabel,
                                  isPrimary
                                    ? styles.quickActionLabelPrimary
                                    : null,
                                ]}
                                numberOfLines={1}
                              >
                                {suggestion.label}
                              </Text>
                              {suggestion.hint ? (
                                <Text
                                  style={styles.quickActionHint}
                                  numberOfLines={1}
                                >
                                  {suggestion.hint}
                                </Text>
                              ) : null}
                            </View>
                            <ChevronRight
                              size={15}
                              strokeWidth={1.6}
                              color={
                                isPrimary ? COLORS.klein : COLORS.silverMuted
                              }
                            />
                          </Pressable>
                        );
                      },
                    )}
                  </View>
                ) : (
                  <View style={styles.quickOpenList}>
                    <Pressable
                      testID="quick-action-btn-0"
                      accessibilityRole="button"
                      onPress={() =>
                        handleTriggerQuickAction({
                          id: 'generic-seat-note',
                          label: `记入 ${selectedPlayer.name} 行动`,
                          hint: `${activePhase.label}快速记录`,
                          icon: 'custom',
                          action: {
                            kind: 'instant-snippet',
                            buildSnippet: (actorToken) =>
                              `${actorToken} 在 ${activePhase.label} 完成行动确认`,
                          },
                        })
                      }
                      style={[styles.quickActionRow, styles.quickActionRowPrimary]}
                    >
                      <View
                        style={[
                          styles.quickActionRail,
                          styles.quickActionRailPrimary,
                        ]}
                      />
                      <Text
                        style={[
                          styles.quickActionLabel,
                          styles.quickActionLabelPrimary,
                        ]}
                      >
                        记入 {selectedPlayer.name} 本阶段行动
                      </Text>
                      <ChevronRight
                        size={15}
                        strokeWidth={1.6}
                        color={COLORS.klein}
                      />
                    </Pressable>
                  </View>
                )}
              </View>
            </ScrollView>
          </View>
        ) : null}
      </HorologySheetMotion>

      {/* Multi-Step Ability Action Sheet */}
      <AbilityActionSheet
        visible={Boolean(pendingAbility)}
        match={match}
        phase={activePhase}
        actor={pendingAbility?.actor ?? null}
        actorLabel={pendingAbility?.actorLabel}
        role={pendingAbility?.role ?? null}
        suggestion={pendingAbility?.suggestion ?? null}
        allPlayers={timeline.latestPlayers}
        liveStatusSync={liveStatusSync}
        truthHint={
          pendingAbility?.actor?.id === selectedPlayer?.id
            ? selectedTruthHint
            : null
        }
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
        onSelectSeat={(pid) => openSeatCard(pid)}
      />

      {/* Storyteller Action Menu */}
      <StorytellerActionSheet
        visible={storytellerSheetOpen}
        match={match}
        phase={activePhase}
        allPlayers={timeline.latestPlayers}
        liveStatusSync={liveStatusSync}
        onClose={() => setStorytellerSheetOpen(false)}
        onCommitEvent={handleCommitStructuredEvent}
        onLaunchAbilityAction={({ role, suggestion }) =>
          setPendingAbility({
            actor: null,
            actorLabel: '说书人',
            role,
            suggestion,
          })
        }
        onOpenSeatManage={(pid) => setSeatManageTargetId(pid)}
      />

      {/* Quick Log 5-Tab Modal */}
      <QuickLogModal
        visible={quickLogOpen}
        match={match}
        phase={activePhase}
        allPlayers={timeline.latestPlayers}
        liveStatusSync={liveStatusSync}
        onClose={() => setQuickLogOpen(false)}
        onCommitEvent={handleCommitStructuredEvent}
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
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm,
    minHeight: 44,
    minWidth: 44,
    borderRadius: RADII.sm,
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
    paddingBottom: SPACING.md,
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
    minHeight: 36,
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
  phaseChipsRow: {
    gap: SPACING.sm,
    paddingVertical: 2,
  },
  phaseChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    minHeight: 40,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  phaseChipActive: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.klein,
  },
  phaseChipText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.inkSecondary,
  },
  phaseChipTextActive: {
    color: COLORS.klein,
    fontWeight: '600',
  },
  thumbActionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  thumbBtn: {
    flex: 1,
    minHeight: 44,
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

  // Open 1px Hairline Log Stream
  logStreamWrap: {
    flex: 1,
    backgroundColor: COLORS.surface,
  },
  logScroll: {
    flex: 1,
  },
  logScrollContent: {
    paddingHorizontal: SPACING.md,
    paddingBottom: SPACING.xxl,
  },
  emptyLogWrap: {
    paddingVertical: SPACING.xl,
    alignItems: 'center',
  },
  emptyLogText: {
    fontFamily: FONTS.body,
    fontSize: 13,
    color: COLORS.inkSecondary,
  },
  logOpenRow: {
    paddingVertical: SPACING.md,
    gap: SPACING.sm,
  },
  logOpenRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  logTouchBox: {
    gap: SPACING.xs,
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
  logActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  logActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    minHeight: 40,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  logActionDisabled: {
    opacity: 0.42,
  },
  logActionText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.ink,
  },
  logDeletePill: {
    borderColor: 'rgba(200, 29, 43, 0.36)',
    backgroundColor: COLORS.crimsonTint,
    marginLeft: 'auto',
  },
  logDeleteText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.crimson,
  },
  inlineEditBox: {
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  inlineEditInput: {
    minHeight: 60,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.ink,
    color: COLORS.ink,
    fontFamily: FONTS.body,
    fontSize: 13,
    textAlignVertical: 'top',
  },
  inlineEditBtns: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  inlineSaveBtn: {
    paddingHorizontal: SPACING.lg,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
    backgroundColor: COLORS.klein,
  },
  inlineSaveText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  inlineCancelBtn: {
    paddingHorizontal: SPACING.lg,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  inlineCancelText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.inkSecondary,
  },

  // Role Action Overlay Sheet (sharp 0-2px architectural marble slab, 1.5px #0B0C10 entablature beam, zero soft shadow)
  tarotOverlaySheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 420,
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: RADII.sm,
    borderTopRightRadius: RADII.sm,
    borderTopWidth: 1.5,
    borderColor: COLORS.ink,
    overflow: 'hidden',
    zIndex: 25,
  },
  tarotCardInner: {
    flex: 1,
    backgroundColor: COLORS.surface,
  },
  tarotCardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  tarotHeadInfo: {
    flex: 1,
    gap: SPACING.xs,
  },
  tarotSeatTitle: {
    fontFamily: FONTS.display,
    fontSize: 17,
    fontWeight: '600',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  tarotRoleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  tarotRoleText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
  },
  tarotFactionMeta: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.inkSecondary,
  },
  tarotHeadBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  tarotAdjustTextBtn: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: SPACING.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
  },
  tarotAdjustText: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.klein,
  },
  tarotCloseBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tarotCardScroll: {
    flex: 1,
  },
  tarotCardScrollContent: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.lg,
    gap: SPACING.md,
  },
  truthRailBlock: {
    backgroundColor: COLORS.canvas,
    borderRadius: RADII.xs,
    borderLeftWidth: 2,
    borderLeftColor: COLORS.klein,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    gap: SPACING.xs,
  },
  truthRailBlockWarn: {
    borderLeftColor: COLORS.drunk,
  },
  truthRailLabel: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.klein,
  },
  truthSummary: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '500',
    color: COLORS.ink,
  },
  truthDetail: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.inkSecondary,
  },
  truthWarning: {
    fontFamily: FONTS.body,
    fontSize: 11,
    lineHeight: 17,
    fontWeight: '500',
    color: COLORS.drunk,
  },
  statusToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  statusTogglePill: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  statusToggleDot: {
    width: 6,
    height: 6,
    borderRadius: RADII.xs,
  },
  statusToggleText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.inkSecondary,
  },
  reminderStripRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  reminderBadgeChip: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.kleinTint,
    borderWidth: 1,
    borderColor: COLORS.kleinHairline,
  },
  reminderBadgeText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '500',
    color: COLORS.klein,
  },
  quickSection: {
    gap: SPACING.sm,
  },
  quickSectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  quickSectionCount: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  quickOpenList: {
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  quickActionRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingVertical: SPACING.md,
    paddingRight: SPACING.xs,
  },
  quickActionRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  quickActionRowPrimary: {
    backgroundColor: COLORS.kleinTint,
  },
  quickActionRail: {
    width: 2,
    height: 20,
    borderRadius: RADII.xs,
    backgroundColor: 'transparent',
  },
  quickActionRailPrimary: {
    backgroundColor: COLORS.klein,
  },
  quickActionTexts: {
    flex: 1,
    gap: 2,
  },
  quickActionLabel: {
    fontFamily: FONTS.body,
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.ink,
  },
  quickActionLabelPrimary: {
    color: COLORS.klein,
    fontWeight: '600',
  },
  quickActionHint: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.inkSecondary,
  },
  pressed: {
    opacity: 0.72,
  },
});
