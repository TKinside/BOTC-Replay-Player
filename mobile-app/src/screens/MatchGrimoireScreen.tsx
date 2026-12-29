import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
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
}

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
  const reducedMotion = useReducedMotionPref();
  const [drawerSnap, setDrawerSnap] = useState<DrawerSnap>(initialDrawerSnap);
  const [selectedSeatId, setSelectedSeatId] = useState<string | null>(
    initialSelectedSeatId,
  );
  const [exitingSeatId, setExitingSeatId] = useState<string | null>(null);
  const [isBlind, setIsBlind] = useState<boolean>(false);
  const [activePhaseId, setActivePhaseId] = useState<string>(
    () => match.phases[match.phases.length - 1]?.id ?? 'phase-n2',
  );
  const [toastText, setToastText] = useState<string | null>(null);

  // Interactive sheets & modals
  const [pendingAbility, setPendingAbility] =
    useState<PendingAbilityContext | null>(null);
  const [seatManageTargetId, setSeatManageTargetId] = useState<string | null>(
    null,
  );
  const [storytellerSheetOpen, setStorytellerSheetOpen] =
    useState<boolean>(false);
  const [quickLogOpen, setQuickLogOpen] = useState<boolean>(false);

  // Log item expand / inline edit / 5-second undo delete
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const [editingLogId, setEditingLogId] = useState<string | null>(null);
  const [editingLogDraft, setEditingLogDraft] = useState<string>('');
  const [undoDelete, setUndoDelete] = useState<UndoDeleteSnapshot | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Mechanical damped hand angle for the center horological dial
  const [handAngleAnim] = useState(
    () => new Animated.Value(phaseDialAngleDeg(match.phases, activePhaseId)),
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
    () => phaseDialAngleDeg(match.phases, activePhaseId),
    [match.phases, activePhaseId],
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
  }, [activePhaseId, drawerOffsetY, drawerOpacity, drawerSnap, reducedMotion]);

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
      match.phases.find((p) => p.id === activePhaseId) ??
      match.phases[match.phases.length - 1]!
    );
  }, [match.phases, activePhaseId]);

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
    setExitingSeatId(null);
    setSelectedSeatId(seatId);
  };

  const closeSeatCard = () => {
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
    const nextOverrides = togglePlayerStatusOverride(
      match,
      liveStatusSync,
      selectedPlayer.id,
      statusKey,
    );
    const nextMeta = { ...(match.meta ?? {}) };
    if (Object.keys(nextOverrides).length === 0) {
      delete nextMeta[PLAYER_STATUS_OVERRIDES_META_KEY];
    } else {
      nextMeta[PLAYER_STATUS_OVERRIDES_META_KEY] = nextOverrides;
    }
    onChangeMatch({
      ...match,
      updatedAt: new Date().toISOString(),
      meta: Object.keys(nextMeta).length > 0 ? nextMeta : undefined,
    });
  };

  const handleTriggerQuickAction = (suggestion: AbilitySuggestion) => {
    if (!selectedPlayer || !selectedResolved) return;

    if (isDirectStaticSuggestion(suggestion)) {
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
      onChangeMatch(appendEvent(match, ev));
      closeSeatCard();
      setToastText(`已记入：${suggestion.label}`);
      return;
    }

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

    onChangeMatch(appendEvent(match, ev));
    setPendingAbility(null);
    closeSeatCard();
    setToastText('已写入能力记录');
  };

  const handleCommitStructuredEvent = (
    ev: GameEvent,
    nextMatchOverride?: Match,
  ) => {
    const base = nextMatchOverride ?? match;
    onChangeMatch(appendEvent(base, ev));
    setToastText('已写入本阶段日志');
  };

  const handleAdvancePhase = () => {
    const next = advancePhase(match);
    onChangeMatch(next);
    const latest = next.phases[next.phases.length - 1];
    if (latest) {
      setActivePhaseId(latest.id);
      setToastText(`已进入 ${latest.label}`);
    }
  };

  const handleStartEditLog = (ev: GameEvent) => {
    setEditingLogId(ev.id);
    setEditingLogDraft(ev.text ?? '');
  };

  const handleSaveEditLog = (eventId: string) => {
    const clean = editingLogDraft.trim();
    if (!clean) return;
    onChangeMatch(updateEvent(match, eventId, { text: clean }));
    setEditingLogId(null);
    setEditingLogDraft('');
    setToastText('日志已更新');
  };

  const handleMoveLog = (
    ev: GameEvent,
    currentIndex: number,
    dir: 'up' | 'down',
  ) => {
    if (dir === 'up' && currentIndex <= 0) return;
    if (dir === 'down' && currentIndex >= phaseEvents.length - 1) return;
    const targetIndex = dir === 'up' ? currentIndex - 1 : currentIndex + 2;
    onChangeMatch(reorderEvents(match, ev.id, activePhase.id, targetIndex));
  };

  const handleDeleteLog = (ev: GameEvent, indexInPhase: number) => {
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
    }
    setUndoDelete({
      event: ev,
      phaseId: activePhase.id,
      indexInPhase,
    });
    setExpandedLogId(null);
    setEditingLogId(null);
    onChangeMatch(removeEvent(match, ev.id));

    undoTimerRef.current = setTimeout(() => {
      setUndoDelete(null);
      undoTimerRef.current = null;
    }, 5000);
  };

  const handleUndoDelete = () => {
    if (!undoDelete) return;
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    const appended = appendEvent(match, undoDelete.event);
    const restored = reorderEvents(
      appended,
      undoDelete.event.id,
      undoDelete.phaseId,
      undoDelete.indexInPhase,
    );
    onChangeMatch(restored);
    setUndoDelete(null);
    setToastText('已恢复删除的日志');
  };

  // STRICTLY PRESERVED ZERO-OVERLAP GEOMETRY (half snap guarantees rx=148/ry=148, height=388, cy=182, medallionSize=32)
  const tableConfig = useMemo(() => {
    if (drawerSnap === 'collapsed') {
      return {
        height: showNightStrip ? 492 : 528,
        cx: 195,
        cy: showNightStrip ? 236 : 252,
        rx: 148,
        ry: showNightStrip ? 164 : 176,
        medallionSize: 36,
        crystalSize: 116,
      };
    }
    return {
      height: showNightStrip ? 356 : 388,
      cx: 195,
      cy: showNightStrip ? 174 : 182,
      rx: 148,
      ry: showNightStrip ? 138 : 148,
      medallionSize: 32,
      crystalSize: showNightStrip ? 106 : 112,
    };
  }, [drawerSnap, showNightStrip]);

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

  return (
    <View testID={testID} style={styles.root}>
      {/* Compact Quiet Top Bar */}
      <View style={styles.topBar}>
        <Pressable
          testID="editor-back-btn"
          accessibilityRole="button"
          accessibilityLabel="返回手札"
          onPress={onBack}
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
            <Play size={12} strokeWidth={1.6} color={COLORS.silver} />
            <Text style={styles.topActionText}>回放</Text>
          </Pressable>
          <View style={styles.topActionSep} />
          <Pressable
            testID="editor-export-btn"
            accessibilityRole="button"
            accessibilityLabel="导出"
            onPress={() => {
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
            <Download size={12} strokeWidth={1.6} color={COLORS.silver} />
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
                  onPress={() => openSeatCard(actor.player.id)}
                  style={[
                    styles.nightTrackItem,
                    isSelected ? styles.nightTrackItemSelected : null,
                    live?.dead ? styles.nightChipDead : null,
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
                  onPress={() => openSeatCard(player.id)}
                  style={styles.ribbonSeatItem}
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
      ) : (
        <View
          style={[styles.tableStage, { height: tableConfig.height }]}
          testID="grimoire-round-table"
        >
          {/* Pure Marble Architectural Round-Table Stage: Concentric Rings, 36 Charcoal Compass Ticks, Klein Blue Crosshair & Rim Notch */}
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Svg
              width={390}
              height={tableConfig.height}
              viewBox={`0 0 390 ${tableConfig.height}`}
              fill="none"
            >
              {/* Concentric orbital rings */}
              <Ellipse
                cx={tableConfig.cx}
                cy={tableConfig.cy}
                rx={tableConfig.rx + 15}
                ry={tableConfig.ry + 13}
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
                rx={tableConfig.rx - 44}
                ry={tableConfig.ry - 40}
                stroke={COLORS.hairline}
                strokeWidth={0.8}
              />

              {/* Ultra-fine Klein Blue horizontal calibration datum & meridian crosshair */}
              <Line
                x1={tableConfig.cx - tableConfig.rx - 18}
                y1={tableConfig.cy}
                x2={tableConfig.cx + tableConfig.rx + 18}
                y2={tableConfig.cy}
                stroke={COLORS.klein}
                strokeWidth={0.85}
                strokeOpacity={0.55}
              />
              <Line
                x1={tableConfig.cx}
                y1={tableConfig.cy - tableConfig.ry - 14}
                x2={tableConfig.cx}
                y2={tableConfig.cy + tableConfig.ry + 14}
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
              gap={3}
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
              onPress={() => setIsBlind((prev) => !prev)}
              style={({ pressed }) => [
                styles.perspectiveToggle,
                isBlind ? styles.perspectiveToggleBlind : null,
                pressed ? styles.pressed : null,
              ]}
            >
              {isBlind ? (
                <EyeOff
                  size={10}
                  strokeWidth={1.6}
                  color={COLORS.crimson}
                />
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

          {/* 12 Untinted Circular RoleMedallion Hour Markers */}
          {timeline.latestPlayers.map((player, index) => {
            const total = Math.max(timeline.latestPlayers.length, 1);
            const angle = (index / total) * Math.PI * 2 - Math.PI / 2;
            const seatX = tableConfig.cx + Math.cos(angle) * tableConfig.rx;
            const seatY = tableConfig.cy + Math.sin(angle) * tableConfig.ry;
            const resolved = resolveSeatRoles(
              player,
              match.script.roles,
              'zh-CN',
            );
            const live = liveStatusSync.byPlayerId.get(player.id);
            const isSelected = selectedSeatId === player.id;
            const seatRankInfo = nightPlan.tableRanks.byPlayerId.get(player.id);
            const nightRank =
              !isBlind && nightKind === 'first'
                ? seatRankInfo?.firstNightRank
                : !isBlind && nightKind === 'other'
                  ? seatRankInfo?.otherNightRank
                  : undefined;

            const boxWidth = 64;
            const medallionHalf =
              (tableConfig.medallionSize + (isSelected ? 6 : 4)) / 2;

            return (
              <Pressable
                key={player.id}
                testID={`seat-node-${player.id}`}
                accessibilityRole="button"
                accessibilityLabel={`${player.seatIndex + 1}号 ${player.name}`}
                onPress={() => openSeatCard(player.id)}
                style={[
                  styles.seatNode,
                  {
                    width: boxWidth,
                    left: seatX - boxWidth / 2,
                    top: seatY - medallionHalf,
                  },
                ]}
              >
                <View style={styles.medallionAnchor}>
                  <RoleMedallion
                    size={tableConfig.medallionSize}
                    seatNumber={player.seatIndex + 1}
                    roleName={
                      isBlind ? '？' : (resolved.mainRole?.name ?? '未知')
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
                    nightRank={nightRank}
                    nightKind={nightKind ?? undefined}
                    onDarkDial={false}
                    selected={isSelected}
                    dead={Boolean(live?.dead)}
                  />

                  {!isBlind && live && live.conditions.length > 0 ? (
                    <View
                      pointerEvents="none"
                      style={styles.conditionDotsBadge}
                    >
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
      )}

      {/* Subtle Floating Toast Feedback */}
      {toastText && !undoDelete ? (
        <View style={styles.toastBar}>
          <Text style={styles.toastText} numberOfLines={1}>
            {toastText}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="关闭提示"
            onPress={() => setToastText(null)}
          >
            <X size={12} color={COLORS.silver} />
          </Pressable>
        </View>
      ) : null}

      {/* 5-Second Undo Delete Floating Bar */}
      {undoDelete ? (
        <View testID="undo-delete-toast" style={styles.undoToastBar}>
          <Text style={styles.undoToastText} numberOfLines={1}>
            已删除 1 条日志（5 秒内可恢复）
          </Text>
          <Pressable
            testID="undo-delete-btn"
            accessibilityRole="button"
            onPress={handleUndoDelete}
            style={styles.undoRestoreBtn}
          >
            <RotateCcw size={12} color="#FFFFFF" />
            <Text style={styles.undoRestoreText}>恢复</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Lower Half: 3-Snap Bottom Drawer */}
      <View
        testID="grimoire-bottom-drawer"
        style={[
          styles.drawerShell,
          drawerSnap === 'collapsed' ? styles.drawerCollapsed : styles.drawerFlex,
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
                    onPress={() => setDrawerSnap(snap.id)}
                    style={[
                      styles.snapBtn,
                      active ? styles.snapBtnActive : null,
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
              <ScrollText size={12} strokeWidth={1.6} color={COLORS.silver} />
              <Text style={styles.eventCountText}>共 {match.events.length} 条</Text>
            </View>
          </View>

          {/* Quiet Phase Quick-Switch Strip */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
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
                  onPress={() => setActivePhaseId(phase.id)}
                  style={[
                    styles.phaseChip,
                    active ? styles.phaseChipActive : null,
                  ]}
                >
                  {phase.kind === 'night' ? (
                    <Moon
                      size={11}
                      strokeWidth={1.6}
                      color={active ? COLORS.klein : COLORS.inkSecondary}
                    />
                  ) : phase.kind === 'day' ? (
                    <Sun
                      size={11}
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
              onPress={() => setStorytellerSheetOpen(true)}
              style={({ pressed }) => [
                styles.thumbBtn,
                pressed ? styles.pressed : null,
              ]}
            >
              <BookOpen size={13} strokeWidth={1.6} color={COLORS.silver} />
              <Text style={styles.thumbBtnText}>说书人</Text>
            </Pressable>

            <Pressable
              testID="thumb-add-note-btn"
              accessibilityRole="button"
              onPress={() => setQuickLogOpen(true)}
              style={({ pressed }) => [
                styles.thumbBtn,
                styles.thumbBtnPrimary,
                pressed ? styles.pressed : null,
              ]}
            >
              <Plus size={13} strokeWidth={1.8} color="#FFFFFF" />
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
              <FastForward size={13} strokeWidth={1.6} color={COLORS.silver} />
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
              contentContainerStyle={styles.logScrollContent}
              showsVerticalScrollIndicator={false}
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
                          setExpandedLogId((prev) =>
                            prev === ev.id ? null : ev.id,
                          );
                        }}
                        style={styles.logTouchBox}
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
                              size={11}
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
                                onPress={() => handleSaveEditLog(ev.id)}
                                style={styles.inlineSaveBtn}
                              >
                                <Text style={styles.inlineSaveText}>保存</Text>
                              </Pressable>
                              <Pressable
                                onPress={() => {
                                  setEditingLogId(null);
                                  setEditingLogDraft('');
                                }}
                                style={styles.inlineCancelBtn}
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
                            onPress={() => handleStartEditLog(ev)}
                            style={styles.logActionPill}
                          >
                            <Edit3 size={11} color={COLORS.silver} />
                            <Text style={styles.logActionText}>编辑</Text>
                          </Pressable>

                          <Pressable
                            testID={`log-move-up-${ev.id}`}
                            disabled={idx === 0}
                            onPress={() => handleMoveLog(ev, idx, 'up')}
                            style={[
                              styles.logActionPill,
                              idx === 0 ? styles.logActionDisabled : null,
                            ]}
                          >
                            <ArrowUp size={11} color={COLORS.silver} />
                            <Text style={styles.logActionText}>上移</Text>
                          </Pressable>

                          <Pressable
                            testID={`log-move-down-${ev.id}`}
                            disabled={idx === phaseEvents.length - 1}
                            onPress={() => handleMoveLog(ev, idx, 'down')}
                            style={[
                              styles.logActionPill,
                              idx === phaseEvents.length - 1
                                ? styles.logActionDisabled
                                : null,
                            ]}
                          >
                            <ArrowDown size={11} color={COLORS.silver} />
                            <Text style={styles.logActionText}>下移</Text>
                          </Pressable>

                          <Pressable
                            testID={`log-delete-${ev.id}`}
                            onPress={() => handleDeleteLog(ev, idx)}
                            style={[styles.logActionPill, styles.logDeletePill]}
                          >
                            <Trash2 size={11} color={COLORS.crimson} />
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
                  onPress={() => setSeatManageTargetId(selectedPlayer.id)}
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
                  <X size={17} strokeWidth={1.6} color={COLORS.silver} />
                </Pressable>
              </View>
            </View>

            <ScrollView
              style={styles.tarotCardScroll}
              contentContainerStyle={styles.tarotCardScrollContent}
              showsVerticalScrollIndicator={false}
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

      {/* Seat Manage Sheet (Rename, Role, Cognitive Override, Swap, Awards) */}
      <SeatManageSheet
        visible={Boolean(seatManagePlayer)}
        match={match}
        player={seatManagePlayer}
        allPlayers={timeline.latestPlayers}
        onClose={() => setSeatManageTargetId(null)}
        onChangeMatch={onChangeMatch}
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
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.canvas,
    position: 'relative',
  },
  topBar: {
    height: 48,
    paddingHorizontal: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    gap: SPACING.sm,
  },
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBarCenter: {
    flex: 1,
    alignItems: 'flex-start',
    gap: 1,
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
    gap: 8,
  },
  topActionLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 4,
    height: 30,
  },
  topActionSep: {
    width: 1,
    height: 12,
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
    height: 34,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: SPACING.md,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.ink,
    gap: 8,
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
    backgroundColor: COLORS.ink,
    flexShrink: 0,
  },
  nightOrderScrollView: {
    flex: 1,
    minWidth: 0,
  },
  nightOrderScroll: {
    alignItems: 'center',
    paddingRight: SPACING.md,
    gap: 6,
  },
  nightTrackItem: {
    height: 24,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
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
    width: 14,
    height: 14,
    borderRadius: RADII.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nightRankDotText: {
    fontFamily: FONTS.mono,
    fontSize: 9,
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
    height: 82,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    justifyContent: 'center',
  },
  compactSeatRibbonContent: {
    paddingHorizontal: SPACING.md,
    alignItems: 'center',
    gap: 12,
  },
  ribbonSeatItem: {
    alignItems: 'center',
    width: 48,
    gap: 3,
  },
  ribbonSeatName: {
    fontFamily: FONTS.body,
    fontSize: 10,
    color: COLORS.inkSecondary,
  },

  // Pure Marble White Round Table Canvas
  tableStage: {
    width: 390,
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
    paddingHorizontal: 8,
    gap: 5,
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
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.ink,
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
    left: -3,
    bottom: -2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 3,
    paddingVertical: 2,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.ink,
  },
  conditionDot: {
    width: 5,
    height: 5,
    borderRadius: RADII.xs,
  },
  seatNickname: {
    marginTop: 3,
    fontFamily: FONTS.body,
    fontSize: 10,
    lineHeight: 11,
    fontWeight: '500',
    color: COLORS.ink,
    textAlign: 'center',
  },
  seatRoleName: {
    fontFamily: FONTS.body,
    fontSize: 9,
    lineHeight: 10,
    fontWeight: '500',
    textAlign: 'center',
  },
  seatTextDead: {
    opacity: 0.52,
  },

  // Architectural Floating Toast (sharp 0-2px, zero soft shadow)
  toastBar: {
    position: 'absolute',
    top: 54,
    left: SPACING.lg,
    right: SPACING.lg,
    zIndex: 30,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: 7,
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

  // 5-second Undo Delete Toast (sharp 0-2px, zero soft shadow)
  undoToastBar: {
    position: 'absolute',
    bottom: 14,
    left: SPACING.md,
    right: SPACING.md,
    zIndex: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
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
  },
  undoRestoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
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
    paddingTop: 8,
    paddingBottom: 10,
    gap: 8,
    borderTopLeftRadius: RADII.sm,
    borderTopRightRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  drawerHandleBar: {
    width: 36,
    height: 2.5,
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
    borderColor: COLORS.ink,
    padding: 2,
  },
  snapBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADII.xs,
  },
  snapBtnActive: {
    backgroundColor: COLORS.ink,
  },
  snapBtnText: {
    fontFamily: FONTS.body,
    fontSize: 11,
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
    gap: 5,
  },
  eventCountText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '500',
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  phaseChipsRow: {
    gap: 6,
    paddingVertical: 1,
  },
  phaseChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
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
    gap: 8,
  },
  thumbBtn: {
    flex: 1,
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.ink,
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
    paddingVertical: 11,
    gap: 6,
  },
  logOpenRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  logTouchBox: {
    gap: 3,
  },
  logMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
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
    gap: 6,
    marginTop: 2,
  },
  logActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
  },
  logActionDisabled: {
    opacity: 0.42,
  },
  logActionText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.ink,
  },
  logDeletePill: {
    borderColor: 'rgba(200, 29, 43, 0.42)',
    backgroundColor: COLORS.crimsonTint,
    marginLeft: 'auto',
  },
  logDeleteText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.crimson,
  },
  inlineEditBox: {
    gap: 6,
    marginTop: 2,
  },
  inlineEditInput: {
    minHeight: 54,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.ink,
    color: COLORS.ink,
    fontFamily: FONTS.body,
    fontSize: 12,
    textAlignVertical: 'top',
  },
  inlineEditBtns: {
    flexDirection: 'row',
    gap: 8,
  },
  inlineSaveBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.klein,
  },
  inlineSaveText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  inlineCancelBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
  },
  inlineCancelText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.inkSecondary,
  },

  // Role Action Overlay Sheet (sharp 0-2px architectural marble slab, 1.5px #0B0C10 entablature beam, zero soft shadow)
  tarotOverlaySheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 412,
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
    paddingTop: 14,
    paddingBottom: 12,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  tarotHeadInfo: {
    flex: 1,
    gap: 3,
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
    gap: 5,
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
    gap: 8,
  },
  tarotAdjustTextBtn: {
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  tarotAdjustText: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.klein,
  },
  tarotCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tarotCardScroll: {
    flex: 1,
  },
  tarotCardScrollContent: {
    paddingHorizontal: SPACING.lg,
    paddingTop: 12,
    paddingBottom: SPACING.lg,
    gap: 12,
  },
  truthRailBlock: {
    backgroundColor: COLORS.canvas,
    borderRadius: RADII.xs,
    borderLeftWidth: 2.5,
    borderLeftColor: COLORS.klein,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 3,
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
    gap: 6,
  },
  statusTogglePill: {
    flex: 1,
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
  },
  statusToggleDot: {
    width: 5,
    height: 5,
    borderRadius: RADII.xs,
  },
  statusToggleText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.inkSecondary,
  },
  quickSection: {
    gap: 6,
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
    gap: 10,
    paddingVertical: 10,
    paddingRight: 4,
  },
  quickActionRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  quickActionRowPrimary: {
    backgroundColor: COLORS.kleinTint,
  },
  quickActionRail: {
    width: 2.5,
    height: 22,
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
    opacity: 0.78,
  },
});
