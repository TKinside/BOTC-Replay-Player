import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from 'react-native';
import Svg, { Circle, Line, Path, Polygon } from 'react-native-svg';
import {
  ChevronLeft,
  Download,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Skull,
  Sun,
} from 'lucide-react-native';
import type { DerivedMatchOutcome, Match, Phase } from '@/domain';
import { resolveSeatRoles } from '@/lib/cognitiveOverride';
import { computeTableNightOrderRanks } from '@/lib/nightOrder';
import {
  buildReplayTimeline,
  computeReplayStepDurationMs,
  jumpToPhaseStep,
  maskPlayersForBlindReplay,
  stepReplayIndex,
  type ReplayFrame,
  type ReplayPerspective,
  type ReplayVideoSegment,
} from '@/lib/replayPlayback';
import {
  localizeScriptLogoUrl,
  localizeScriptName,
} from '@/lib/roleLocalization';
import {
  buildAstrolabeArcGeometries,
  buildSeatingNarrativeArcs,
  type AstrolabeArcTone,
} from '@/ui/lib/astrolabeArcs';
import {
  CelestialBackdrop,
  GothicBadge,
  LunarPhaseStrip,
  RoleMedallion,
} from '../components/TarotPrimitives';
import {
  ReplayRichLogText,
  ReplayTableBubble,
} from '../components/ReplayTableBubble';
import {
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
  getFactionColor,
} from '../theme/gothicTarot';

const SPEED_OPTIONS = [0.75, 1, 1.5, 2] as const;
type MobileReplaySpeed = (typeof SPEED_OPTIONS)[number];

const ARC_SVG_RADIUS_PCT = 42;
const ARC_SVG_RADIUS_PX = ARC_SVG_RADIUS_PCT * 8; // 336 in 800x800 viewBox
const DIAL_TICK_INDICES = Array.from({ length: 36 }, (_, idx) => idx);
const PROTECT_ARC_TEXT_RE = /保护|守护|复活|安全|protect|reviv|safe/i;

function resolveArchitecturalArcStroke(
  tone: AstrolabeArcTone,
  event: ReplayFrame['event'],
): string {
  if (tone === 'carmine') return COLORS.crimson; // #C81D2B kill/carmine
  if (tone === 'crystal') {
    if (
      event &&
      (event.typeId === 'protect' ||
        event.typeId === 'revive' ||
        PROTECT_ARC_TEXT_RE.test(event.text ?? ''))
    ) {
      return COLORS.outsider; // #0F6A6E protect
    }
    return COLORS.klein; // #1434EA inspect/crystal
  }
  return COLORS.ink; // #0B0C10 brass/default
}

function shortPhaseLabel(phase: Phase | null, fallbackCode: string): string {
  if (!phase) return fallbackCode;
  if (phase.kind === 'setup') return '准备';
  if (phase.kind === 'night') return `第${phase.index}夜`;
  if (phase.kind === 'day') return `第${phase.index}天`;
  return phase.label ?? fallbackCode;
}

function resolveSegmentDurationMs(
  frame: ReplayFrame,
  segmentKind: ReplayVideoSegment['kind'],
  speed: MobileReplaySpeed,
): number {
  const safeSpeed = speed > 0 ? speed : 1;
  if (segmentKind === 'opening') {
    const baseOpening = computeReplayStepDurationMs(
      { ...frame, event: null },
      1,
    );
    return Math.max(420, Math.round(baseOpening / safeSpeed));
  }
  if (segmentKind === 'ending') {
    return Math.max(660, Math.round(2600 / safeSpeed));
  }
  const baseStepMs = computeReplayStepDurationMs(frame, 1);
  return Math.max(360, Math.round(baseStepMs / safeSpeed));
}

function getOutcomeSealDisplay(outcome: DerivedMatchOutcome | null): {
  label: string;
  tone: 'good' | 'evil' | 'gold';
} | null {
  if (!outcome) return null;
  if (outcome.kind === 'good') return { label: '善良胜', tone: 'good' };
  if (outcome.kind === 'evil') return { label: '邪恶胜', tone: 'evil' };
  if (outcome.kind === 'draw') return { label: '平局', tone: 'gold' };
  if (outcome.kind === 'custom' && outcome.customLabel) {
    return { label: `${outcome.customLabel}胜`, tone: 'gold' };
  }
  return null;
}

export interface ReplayGrimoireScreenProps {
  match: Match;
  onBack: () => void;
  onOpenExport?: () => void;
  testID?: string;
}

/**
 * 60fps Swiss haute-horlogerie silver-frost astronomical dial replay theater with
 * 60 precision ticks, spring-driven center dial hand, in-table pointer bubbles,
 * Bezier narrative arcs, press-to-hold pause, and pure-table focus mode.
 */
export function ReplayGrimoireScreen({
  match,
  onBack,
  onOpenExport,
  testID = 'replay-grimoire-screen',
}: ReplayGrimoireScreenProps) {
  const { width: windowWidth } = useWindowDimensions();
  const reducedMotion = useReducedMotionPref();

  const [trackedMatchId, setTrackedMatchId] = useState(match.id);
  const [stepIndex, setStepIndex] = useState(0);
  const [segmentKind, setSegmentKind] =
    useState<ReplayVideoSegment['kind']>('opening');
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<MobileReplaySpeed>(1);
  const [perspective, setPerspective] =
    useState<ReplayPerspective>('omniscient');
  const [tableFocusMode, setTableFocusMode] = useState(false);
  const [failedLogoUrl, setFailedLogoUrl] = useState<string | null>(null);
  const [progressBarWidth, setProgressBarWidth] = useState(0);

  if (trackedMatchId !== match.id) {
    setTrackedMatchId(match.id);
    setStepIndex(0);
    setSegmentKind('opening');
    setPlaying(false);
  }

  const holdPausedRef = useRef(false);
  const stepElapsedRef = useRef(0);
  const logScrollRef = useRef<ScrollView | null>(null);
  const handSpringRef = useRef<Animated.CompositeAnimation | null>(null);
  const crystalFadeRef = useRef<Animated.CompositeAnimation | null>(null);

  const [progressAnim] = useState(() => new Animated.Value(0));
  const [crystalOpacityAnim] = useState(() => new Animated.Value(1));
  const [handAngleAnim] = useState(() => new Animated.Value(0));

  const timeline = useMemo(
    () => buildReplayTimeline(match, { locale: 'zh-CN', showPhaseWeb: false }),
    [match],
  );

  // Reset non-state imperative progress trackers when switching matches
  useEffect(() => {
    stepElapsedRef.current = 0;
    progressAnim.setValue(0);
    handAngleAnim.setValue(0);
  }, [handAngleAnim, match.id, progressAnim]);

  const totalSteps = timeline.totalSteps;
  const clampedStepIndex = Math.max(0, Math.min(totalSteps, stepIndex));
  const currentFrame = timeline.frames[clampedStepIndex] ?? timeline.frames[0]!;

  const scriptName = useMemo(
    () => localizeScriptName(match.script, 'zh-CN'),
    [match.script],
  );
  const scriptLogoUrl = useMemo(
    () => localizeScriptLogoUrl(match.script, 'zh-CN'),
    [match.script],
  );

  const displayPlayers = useMemo(
    () =>
      perspective === 'blind'
        ? maskPlayersForBlindReplay(currentFrame.playersAfter)
        : currentFrame.playersAfter,
    [currentFrame.playersAfter, perspective],
  );

  const nightRanks = useMemo(
    () =>
      computeTableNightOrderRanks(
        currentFrame.playersAfter,
        match.script.roles,
        match.script.meta,
      ),
    [currentFrame.playersAfter, match.script.roles, match.script.meta],
  );

  const nightKind: 'first' | 'other' | null =
    currentFrame.phase?.kind === 'night'
      ? currentFrame.phase.index <= 1
        ? 'first'
        : 'other'
      : null;

  const narrativeArcs = useMemo(() => {
    if (segmentKind === 'opening' || segmentKind === 'phase-cut') {
      return null;
    }
    if (currentFrame.narrativeArcs) {
      return currentFrame.narrativeArcs;
    }
    if (!currentFrame.event) return null;
    return buildSeatingNarrativeArcs({
      phaseEvents: [currentFrame.event],
      allEvents: [currentFrame.event],
      activeEventId: currentFrame.event.id,
      showPhaseWeb: false,
      players: currentFrame.playersAfter,
      roles: match.script.roles,
    });
  }, [
    currentFrame.event,
    currentFrame.narrativeArcs,
    currentFrame.playersAfter,
    match.script.roles,
    segmentKind,
  ]);

  const arcGeometries = useMemo(() => {
    if (!narrativeArcs || narrativeArcs.arcs.length === 0) return [];
    return buildAstrolabeArcGeometries(
      narrativeArcs.arcs,
      displayPlayers,
      ARC_SVG_RADIUS_PCT,
      narrativeArcs.activeEventId,
    );
  }, [narrativeArcs, displayPlayers]);

  const bubbleActive =
    segmentKind === 'ending' ||
    (segmentKind === 'step' && Boolean(currentFrame.event));

  // Smoothly dim center astronomical dial to 0.16 whenever the in-table bubble is visible
  useEffect(() => {
    crystalFadeRef.current?.stop();
    if (reducedMotion) {
      crystalOpacityAnim.setValue(bubbleActive ? 0.16 : 1);
      return undefined;
    }
    const anim = Animated.timing(crystalOpacityAnim, {
      toValue: bubbleActive ? 0.16 : 1,
      duration: 190,
      easing: HOROLOGY_EASE_OUT,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    crystalFadeRef.current = anim;
    anim.start();
    return () => {
      anim.stop();
    };
  }, [bubbleActive, crystalOpacityAnim, reducedMotion]);

  // Smoothly sweep center steel-blue dial hand around 0..360deg with mechanical spring
  const targetHandDeg = useMemo(() => {
    if (totalSteps <= 0) return 0;
    if (segmentKind === 'ending') return 360;
    return (clampedStepIndex / totalSteps) * 360;
  }, [clampedStepIndex, segmentKind, totalSteps]);

  useEffect(() => {
    handSpringRef.current?.stop();
    if (reducedMotion) {
      handAngleAnim.setValue(targetHandDeg);
      return undefined;
    }
    const anim = Animated.spring(handAngleAnim, {
      toValue: targetHandDeg,
      ...HOROLOGY_SPRINGS.mechanical,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    handSpringRef.current = anim;
    anim.start();
    return () => {
      anim.stop();
    };
  }, [handAngleAnim, reducedMotion, targetHandDeg]);

  // Compute progress fraction for paused/discrete jumps
  const baseProgressRatio = useMemo(() => {
    if (totalSteps === 0) return 0;
    if (segmentKind === 'ending') return 1;
    return clampedStepIndex / totalSteps;
  }, [clampedStepIndex, segmentKind, totalSteps]);

  useEffect(() => {
    if (!playing) {
      progressAnim.setValue(baseProgressRatio);
    }
  }, [baseProgressRatio, playing, progressAnim]);

  // 60fps requestAnimationFrame playback driver honoring computeReplayStepDurationMs & hold-pause
  useEffect(() => {
    if (!playing || totalSteps === 0) return;

    const segDurationMs = resolveSegmentDurationMs(
      currentFrame,
      segmentKind,
      speed,
    );
    let rafId = 0;
    let lastTs = Date.now();

    const tick = () => {
      const now = Date.now();
      const dt = Math.min(200, Math.max(0, now - lastTs));
      lastTs = now;

      if (!holdPausedRef.current) {
        stepElapsedRef.current += dt;
        const localProgress = Math.min(1, stepElapsedRef.current / segDurationMs);

        if (segmentKind === 'opening') {
          progressAnim.setValue((localProgress * 0.5) / Math.max(1, totalSteps));
        } else if (segmentKind === 'step') {
          const base = Math.max(0, clampedStepIndex - 1) / totalSteps;
          const span = 1 / totalSteps;
          progressAnim.setValue(Math.min(1, base + span * localProgress));
        } else {
          progressAnim.setValue(1);
        }

        if (stepElapsedRef.current >= segDurationMs) {
          stepElapsedRef.current = 0;
          if (segmentKind === 'opening') {
            setStepIndex(1);
            setSegmentKind('step');
            return;
          }
          if (segmentKind === 'step') {
            if (clampedStepIndex < totalSteps) {
              setStepIndex(clampedStepIndex + 1);
              setSegmentKind('step');
              return;
            }
            setSegmentKind('ending');
            return;
          }
          setPlaying(false);
          return;
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    clampedStepIndex,
    currentFrame,
    playing,
    progressAnim,
    segmentKind,
    speed,
    totalSteps,
  ]);

  const handleHoldChange = useCallback((held: boolean) => {
    holdPausedRef.current = held;
  }, []);

  const handleTogglePlay = useCallback(() => {
    if (totalSteps === 0) return;
    setPlaying((prev) => {
      if (!prev) {
        if (segmentKind === 'ending' || clampedStepIndex >= totalSteps) {
          stepElapsedRef.current = 0;
          setStepIndex(0);
          setSegmentKind('opening');
          progressAnim.setValue(0);
        }
      }
      return !prev;
    });
  }, [clampedStepIndex, progressAnim, segmentKind, totalSteps]);

  const handleStepPrev = useCallback(() => {
    setPlaying(false);
    stepElapsedRef.current = 0;
    if (segmentKind === 'ending' && totalSteps > 0) {
      setStepIndex(totalSteps);
      setSegmentKind('step');
      return;
    }
    const next = stepReplayIndex(clampedStepIndex, -1, totalSteps);
    setStepIndex(next);
    setSegmentKind(next === 0 ? 'opening' : 'step');
  }, [clampedStepIndex, segmentKind, totalSteps]);

  const handleStepNext = useCallback(() => {
    if (totalSteps === 0) return;
    setPlaying(false);
    stepElapsedRef.current = 0;
    if (clampedStepIndex >= totalSteps) {
      setSegmentKind('ending');
      return;
    }
    const next = stepReplayIndex(clampedStepIndex, 1, totalSteps);
    setStepIndex(next);
    setSegmentKind(next === 0 ? 'opening' : 'step');
  }, [clampedStepIndex, totalSteps]);

  const handleJumpStep = useCallback(
    (targetStep: number) => {
      setPlaying(false);
      stepElapsedRef.current = 0;
      const clamped = Math.max(0, Math.min(totalSteps, targetStep));
      setStepIndex(clamped);
      setSegmentKind(clamped === 0 ? 'opening' : 'step');
    },
    [totalSteps],
  );

  const handleJumpPhase = useCallback(
    (phaseId: string) => {
      const target = jumpToPhaseStep(timeline, phaseId);
      handleJumpStep(target);
    },
    [handleJumpStep, timeline],
  );

  const handleCycleSpeed = useCallback(() => {
    setSpeed((prev) => {
      const idx = SPEED_OPTIONS.indexOf(prev);
      return SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length] ?? 1;
    });
  }, []);

  const handleProgressBarLayout = useCallback((e: LayoutChangeEvent) => {
    setProgressBarWidth(e.nativeEvent.layout.width);
  }, []);

  const handleScrubPress = useCallback(
    (e: GestureResponderEvent) => {
      if (totalSteps === 0 || progressBarWidth <= 0) return;
      const x = e.nativeEvent.locationX;
      const ratio = Math.max(0, Math.min(1, x / progressBarWidth));
      const target = Math.round(ratio * totalSteps);
      handleJumpStep(target);
    },
    [handleJumpStep, progressBarWidth, totalSteps],
  );

  // Symmetric circle geometry strictly verified for zero-overlap on 390x844 (12 seats)
  const stageGeometry = useMemo(() => {
    const safeWidth = Math.max(
      320,
      Math.min(Math.floor(windowWidth || 390), 420),
    );
    const scale = Math.min(1, safeWidth / 390);
    const playerCount = Math.max(displayPlayers.length, 1);
    const isCrowded = playerCount > 12;

    if (tableFocusMode) {
      const radius = Math.round(152 * scale);
      const medallionSize = isCrowded ? 31 : Math.round(35 * scale);
      const boxWidth = Math.round(62 * scale);
      const stageHeight = Math.round(416 * scale);
      return {
        width: safeWidth,
        height: stageHeight,
        cx: Math.round(safeWidth / 2),
        cy: Math.round(stageHeight / 2) - 4,
        radius,
        medallionSize,
        boxWidth,
        crystalSize: Math.round(118 * scale),
        bubbleDiameter: Math.round(radius * 2.4),
      };
    }

    const radius = Math.round(146 * scale);
    const medallionSize = isCrowded ? 28 : Math.round(32 * scale);
    const boxWidth = Math.round(62 * scale);
    const stageHeight = Math.round(386 * scale);
    return {
      width: safeWidth,
      height: stageHeight,
      cx: Math.round(safeWidth / 2),
      cy: Math.round(stageHeight / 2) - 4,
      radius,
      medallionSize,
      boxWidth,
      crystalSize: Math.round(108 * scale),
      bubbleDiameter: Math.round(radius * 2.4),
    };
  }, [displayPlayers.length, tableFocusMode, windowWidth]);

  // Arc SVG overlay size mapped cleanly so 800x800 viewBox matches seatRadius pixel-for-pixel
  const arcSvgSize = useMemo(
    () => (stageGeometry.radius / ARC_SVG_RADIUS_PX) * 800,
    [stageGeometry.radius],
  );

  const currentPhaseId = currentFrame.phase?.id ?? match.phases[0]?.id ?? null;
  const currentPhaseFrames = useMemo(() => {
    if (!currentPhaseId) {
      return timeline.frames.filter((f) => f.stepIndex > 0);
    }
    return timeline.frames.filter(
      (f) => f.stepIndex > 0 && f.phase?.id === currentPhaseId,
    );
  }, [currentPhaseId, timeline.frames]);

  useEffect(() => {
    if (tableFocusMode || clampedStepIndex === 0) return;
    const localIdx = currentPhaseFrames.findIndex(
      (f) => f.stepIndex === clampedStepIndex,
    );
    if (localIdx >= 0 && logScrollRef.current) {
      logScrollRef.current.scrollTo({
        y: Math.max(0, localIdx * 54 - 28),
        animated: true,
      });
    }
  }, [clampedStepIndex, currentPhaseFrames, tableFocusMode]);

  const outcomeSeal = useMemo(
    () => getOutcomeSealDisplay(timeline.outcome),
    [timeline.outcome],
  );
  const showCornerOutcomeSeal =
    Boolean(outcomeSeal) &&
    totalSteps > 0 &&
    clampedStepIndex === totalSteps &&
    segmentKind !== 'ending';

  const headerPhaseText =
    segmentKind === 'ending'
      ? `终局 · ${totalSteps}/${totalSteps}`
      : `${currentFrame.phaseLabel} · ${clampedStepIndex}/${totalSteps}`;

  const progressFillWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  const handRotate = handAngleAnim.interpolate({
    inputRange: [0, 360],
    outputRange: ['0deg', '360deg'],
  });

  const lunarPhaseIndex = useMemo(() => {
    if (segmentKind === 'ending') return 4;
    if (totalSteps <= 0 || clampedStepIndex === 0) return 0;
    return Math.min(4, Math.max(1, Math.round((clampedStepIndex / totalSteps) * 4)));
  }, [clampedStepIndex, segmentKind, totalSteps]);

  const normalizedLogoUrl = scriptLogoUrl?.trim() ?? '';
  const showScriptLogo =
    normalizedLogoUrl.length > 0 && failedLogoUrl !== normalizedLogoUrl;

  const dialSize = stageGeometry.crystalSize;
  const dialHalf = dialSize / 2;

  return (
    <View testID={testID} style={styles.root}>
      <CelestialBackdrop tone="light" />

      {/* Top Navigation & Mode Toggles on Marble White */}
      <View style={styles.topBar}>
        <Pressable
          testID="replay-back-btn"
          accessibilityRole="button"
          accessibilityLabel="返回"
          onPress={onBack}
          style={({ pressed }) => [
            styles.iconBtn,
            pressed ? styles.pressed : null,
          ]}
        >
          <ChevronLeft size={20} color={COLORS.ink} />
        </Pressable>

        <View style={styles.topBarCenter}>
          <Text style={styles.topBarTitle} numberOfLines={1}>
            {scriptName}
          </Text>
          <Text style={styles.topBarSubtitle} numberOfLines={1}>
            {headerPhaseText}
          </Text>
        </View>

        <View style={styles.topBarActions}>
          <Pressable
            testID="replay-focus-toggle"
            accessibilityRole="button"
            accessibilityState={{ selected: tableFocusMode }}
            accessibilityLabel={tableFocusMode ? '退出纯圆桌' : '纯圆桌模式'}
            onPress={() => setTableFocusMode((v) => !v)}
            style={({ pressed }) => [
              styles.toggleChip,
              tableFocusMode ? styles.toggleChipActive : null,
              pressed ? styles.pressed : null,
            ]}
          >
            {tableFocusMode ? (
              <Minimize2 size={12} color={COLORS.klein} />
            ) : (
              <Maximize2 size={12} color={COLORS.ink} />
            )}
            <Text
              style={[
                styles.toggleChipText,
                tableFocusMode ? styles.toggleChipTextActive : null,
              ]}
            >
              纯圆桌
            </Text>
          </Pressable>

          <Pressable
            testID="replay-perspective-toggle"
            accessibilityRole="button"
            accessibilityState={{ selected: perspective === 'blind' }}
            accessibilityLabel={
              perspective === 'blind' ? '切换上帝视角' : '切换盲视视角'
            }
            onPress={() =>
              setPerspective((prev) =>
                prev === 'omniscient' ? 'blind' : 'omniscient',
              )
            }
            style={({ pressed }) => [
              styles.toggleChip,
              perspective === 'blind' ? styles.toggleChipBlind : null,
              pressed ? styles.pressed : null,
            ]}
          >
            {perspective === 'blind' ? (
              <EyeOff size={12} color={COLORS.klein} />
            ) : (
              <Eye size={12} color={COLORS.ink} />
            )}
            <Text
              style={[
                styles.toggleChipText,
                perspective === 'blind' ? styles.toggleChipTextBlind : null,
              ]}
            >
              {perspective === 'blind' ? '盲视' : '上帝'}
            </Text>
          </Pressable>

          {onOpenExport ? (
            <Pressable
              testID="replay-export-btn"
              accessibilityRole="button"
              accessibilityLabel="导出回放"
              onPress={onOpenExport}
              style={({ pressed }) => [
                styles.iconBtn,
                pressed ? styles.pressed : null,
              ]}
            >
              <Download size={16} color={COLORS.ink} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* Main Marble Architectural Round-Table Stage */}
      <View
        style={[
          styles.stageOuter,
          tableFocusMode ? styles.stageOuterFocused : null,
        ]}
      >
        <View
          testID="replay-round-table"
          style={[
            styles.tableStage,
            {
              width: stageGeometry.width,
              height: stageGeometry.height,
            },
          ]}
        >
          {/* Marble Dial: concentric orbital rings + 36 radial ticks + Klein Blue horizontal crosshair */}
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Svg
              width={stageGeometry.width}
              height={stageGeometry.height}
              viewBox={`0 0 ${stageGeometry.width} ${stageGeometry.height}`}
              fill="none"
            >
              {/* Concentric orbital rings */}
              <Circle
                cx={stageGeometry.cx}
                cy={stageGeometry.cy}
                r={stageGeometry.radius + 16}
                stroke={COLORS.hairline}
                strokeWidth="0.75"
                strokeDasharray="2 5"
              />
              <Circle
                cx={stageGeometry.cx}
                cy={stageGeometry.cy}
                r={stageGeometry.radius}
                stroke={COLORS.ink}
                strokeWidth="1"
                strokeOpacity={0.78}
              />
              <Circle
                cx={stageGeometry.cx}
                cy={stageGeometry.cy}
                r={Math.max(40, stageGeometry.radius - 42)}
                stroke={COLORS.hairline}
                strokeWidth="0.75"
              />

              {/* Klein Blue horizontal datum crosshair + subtle vertical meridian */}
              <Line
                x1={stageGeometry.cx - stageGeometry.radius - 16}
                y1={stageGeometry.cy}
                x2={stageGeometry.cx + stageGeometry.radius + 16}
                y2={stageGeometry.cy}
                stroke={COLORS.klein}
                strokeWidth="0.95"
                strokeOpacity={0.44}
              />
              <Line
                x1={stageGeometry.cx}
                y1={stageGeometry.cy - stageGeometry.radius - 14}
                x2={stageGeometry.cx}
                y2={stageGeometry.cy + stageGeometry.radius + 14}
                stroke={COLORS.klein}
                strokeWidth="0.75"
                strokeOpacity={0.22}
                strokeDasharray="3 4"
              />

              {/* 36 precision radial compass ticks */}
              {DIAL_TICK_INDICES.map((idx) => {
                const rad = (idx / 36) * Math.PI * 2 - Math.PI / 2;
                const isCardinal = idx % 9 === 0;
                const isMajor = idx % 3 === 0;
                const rIn = stageGeometry.radius - (isCardinal ? 7 : isMajor ? 5 : 2.5);
                const rOut = stageGeometry.radius + (isCardinal ? 5 : isMajor ? 3.5 : 1.5);
                return (
                  <Line
                    key={idx}
                    x1={stageGeometry.cx + Math.cos(rad) * rIn}
                    y1={stageGeometry.cy + Math.sin(rad) * rIn}
                    x2={stageGeometry.cx + Math.cos(rad) * rOut}
                    y2={stageGeometry.cy + Math.sin(rad) * rOut}
                    stroke={isCardinal ? COLORS.klein : COLORS.ink}
                    strokeWidth={isCardinal ? '1.3' : isMajor ? '1' : '0.65'}
                    strokeOpacity={isCardinal ? 0.92 : isMajor ? 0.62 : 0.34}
                  />
                );
              })}

              {/* 12 o'clock Klein Blue architectural apex marker */}
              <Polygon
                points={`${stageGeometry.cx},${stageGeometry.cy - stageGeometry.radius - 19} ${stageGeometry.cx + 3},${stageGeometry.cy - stageGeometry.radius - 15} ${stageGeometry.cx},${stageGeometry.cy - stageGeometry.radius - 11} ${stageGeometry.cx - 3},${stageGeometry.cy - stageGeometry.radius - 15}`}
                fill={COLORS.klein}
              />
            </Svg>
          </View>

          {/* SVG High-Contrast Narrative Bezier Arcs */}
          {arcGeometries.length > 0 ? (
            <View
              pointerEvents="none"
              testID="replay-narrative-arcs"
              style={[
                styles.arcOverlay,
                {
                  width: arcSvgSize,
                  height: arcSvgSize,
                  left: stageGeometry.cx - arcSvgSize / 2,
                  top: stageGeometry.cy - arcSvgSize / 2,
                },
              ]}
            >
              <Svg
                width={arcSvgSize}
                height={arcSvgSize}
                viewBox="0 0 800 800"
                fill="none"
              >
                {arcGeometries.map((arc) => {
                  const stroke = resolveArchitecturalArcStroke(
                    arc.tone,
                    currentFrame.event,
                  );
                  return (
                    <React.Fragment key={arc.key}>
                      <Path
                        d={arc.pathD}
                        stroke={stroke}
                        strokeWidth={arc.emphasized ? 3.2 : 2}
                        strokeOpacity={arc.emphasized ? 0.92 : 0.48}
                        strokeLinecap="round"
                        fill="none"
                      />
                      <Path
                        d={arc.arrowD}
                        stroke={stroke}
                        strokeWidth={arc.emphasized ? 3 : 2}
                        strokeOpacity={arc.emphasized ? 0.95 : 0.54}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        fill="none"
                      />
                      <Circle
                        cx={arc.startX}
                        cy={arc.startY}
                        r={arc.emphasized ? 4.5 : 3}
                        fill={stroke}
                        fillOpacity={arc.emphasized ? 0.94 : 0.54}
                      />
                    </React.Fragment>
                  );
                })}
              </Svg>
            </View>
          ) : null}

          {/* Center Marble Sub-Dial with Spring-Driven Charcoal Hand */}
          <Animated.View
            pointerEvents="none"
            testID="replay-crystal-ball"
            style={[
              styles.centerDial,
              {
                width: dialSize,
                height: dialSize,
                borderRadius: dialHalf,
                left: stageGeometry.cx - dialHalf,
                top: stageGeometry.cy - dialHalf,
                opacity: crystalOpacityAnim,
              },
            ]}
          >
            {/* Rotating fine charcoal dial hand anchored strictly at (dialHalf, dialHalf) */}
            <Animated.View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                { transform: [{ rotate: handRotate }] },
              ]}
            >
              <Svg
                width={dialSize}
                height={dialSize}
                viewBox={`0 0 ${dialSize} ${dialSize}`}
                fill="none"
              >
                {/* Main charcoal needle pointing to 12 o'clock at 0deg */}
                <Line
                  x1={dialHalf}
                  y1={dialHalf + 8}
                  x2={dialHalf}
                  y2={8}
                  stroke={COLORS.ink}
                  strokeWidth={1.25}
                  strokeOpacity={0.86}
                  strokeLinecap="square"
                />
                {/* Fine Klein Blue counterweight pivot */}
                <Circle
                  cx={dialHalf}
                  cy={dialHalf}
                  r={2.4}
                  fill={COLORS.klein}
                  stroke={COLORS.surface}
                  strokeWidth={0.8}
                />
              </Svg>
            </Animated.View>

            {showScriptLogo ? (
              <Image
                source={{ uri: normalizedLogoUrl }}
                resizeMode="contain"
                onError={() => setFailedLogoUrl(normalizedLogoUrl)}
                style={{
                  width: Math.round(dialSize * 0.62),
                  height: Math.round(dialSize * 0.4),
                }}
              />
            ) : (
              <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
                {currentFrame.phase?.kind === 'day' ? (
                  <>
                    <Circle
                      cx="12"
                      cy="12"
                      r="4.2"
                      stroke={COLORS.ink}
                      strokeWidth="1.3"
                    />
                    <Line
                      x1="12"
                      y1="3.5"
                      x2="12"
                      y2="5.8"
                      stroke={COLORS.silver}
                      strokeWidth="1.1"
                    />
                    <Line
                      x1="12"
                      y1="18.2"
                      x2="12"
                      y2="20.5"
                      stroke={COLORS.silver}
                      strokeWidth="1.1"
                    />
                    <Line
                      x1="3.5"
                      y1="12"
                      x2="5.8"
                      y2="12"
                      stroke={COLORS.silver}
                      strokeWidth="1.1"
                    />
                    <Line
                      x1="18.2"
                      y1="12"
                      x2="20.5"
                      y2="12"
                      stroke={COLORS.silver}
                      strokeWidth="1.1"
                    />
                  </>
                ) : (
                  <Path
                    d="M14.2 5.2 A6.8 6.8 0 1 0 18.8 15.8 A5.2 5.2 0 1 1 14.2 5.2 Z"
                    fill={COLORS.ink}
                  />
                )}
              </Svg>
            )}
            <Text style={styles.crystalScript} numberOfLines={1}>
              {scriptName}
            </Text>
            <Text style={styles.crystalPhase} numberOfLines={1}>
              {clampedStepIndex === 0 ? '开局阵型' : currentFrame.phaseLabel}
            </Text>
          </Animated.View>

          {/* 12 Untinted RoleMedallion Hour Markers (zero-overlap geometry preserved) */}
          {displayPlayers.map((player, index) => {
            const total = Math.max(displayPlayers.length, 1);
            const angle = (index / total) * Math.PI * 2 - Math.PI / 2;
            const seatX =
              stageGeometry.cx + Math.cos(angle) * stageGeometry.radius;
            const seatY =
              stageGeometry.cy + Math.sin(angle) * stageGeometry.radius;

            const isBlind = perspective === 'blind';
            const resolved = isBlind
              ? null
              : resolveSeatRoles(player, match.script.roles, 'zh-CN');
            const liveStatus = currentFrame.statusesAfter.get(player.id);
            const isDead = Boolean(liveStatus?.dead);
            const isInvolved = Boolean(
              narrativeArcs?.involvedPlayerIds.has(player.id),
            );

            const seatRankInfo = nightRanks.byPlayerId.get(player.id);
            const nightRank =
              !isBlind && nightKind === 'first'
                ? seatRankInfo?.firstNightRank
                : !isBlind && nightKind === 'other'
                  ? seatRankInfo?.otherNightRank
                  : undefined;

            const medallionHalf =
              (stageGeometry.medallionSize + (isInvolved ? 6 : 4)) / 2;

            return (
              <View
                key={player.id}
                testID={`replay-seat-${player.id}`}
                style={[
                  styles.seatNode,
                  {
                    width: stageGeometry.boxWidth,
                    left: seatX - stageGeometry.boxWidth / 2,
                    top: seatY - medallionHalf,
                  },
                ]}
              >
                <View style={styles.medallionAnchor}>
                  <RoleMedallion
                    size={stageGeometry.medallionSize}
                    seatNumber={player.seatIndex + 1}
                    onDarkDial={false}
                    roleName={
                      isBlind ? '？' : (resolved?.mainRole?.name ?? '未知')
                    }
                    faction={isBlind ? undefined : resolved?.mainRole?.faction}
                    imageUrl={
                      isBlind ? undefined : resolved?.mainRole?.imageUrl
                    }
                    overrideRoleName={
                      isBlind ? undefined : resolved?.overrideRole?.name
                    }
                    overrideImageUrl={
                      isBlind ? undefined : resolved?.overrideRole?.imageUrl
                    }
                    overrideFaction={
                      isBlind ? undefined : resolved?.overrideRole?.faction
                    }
                    nightRank={nightRank}
                    nightKind={nightKind ?? undefined}
                    selected={isInvolved}
                    dead={isDead}
                  />

                  {!isBlind &&
                  liveStatus &&
                  liveStatus.conditions.length > 0 ? (
                    <View
                      pointerEvents="none"
                      style={styles.conditionDotsBadge}
                    >
                      {liveStatus.conditions.map((cond) => (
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
                    isDead ? styles.seatTextDead : null,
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
                        : getFactionColor(resolved?.trueRole?.faction),
                    },
                    isDead ? styles.seatTextDead : null,
                  ]}
                >
                  {isBlind
                    ? isDead
                      ? '已出局'
                      : '存活'
                    : resolved?.overrideRole
                      ? `${resolved.mainRole?.name ?? ''}·${resolved.overrideRole.name}`
                      : (resolved?.mainRole?.name ?? '未指派')}
                </Text>
              </View>
            );
          })}

          {/* Corner Outcome Seal on final event step */}
          {showCornerOutcomeSeal && outcomeSeal ? (
            <View
              pointerEvents="none"
              testID="replay-outcome-seal"
              style={styles.cornerOutcomeSeal}
            >
              <GothicBadge label={outcomeSeal.label} tone={outcomeSeal.tone} />
            </View>
          ) : null}

          {/* In-Table Silver-Frost Narrative Bubble */}
          <ReplayTableBubble
            match={match}
            timeline={timeline}
            frame={currentFrame}
            segmentKind={segmentKind}
            perspective={perspective}
            displayPlayers={displayPlayers}
            tableCenterX={stageGeometry.cx}
            tableCenterY={stageGeometry.cy}
            tableDiameter={stageGeometry.bubbleDiameter}
            playing={playing}
            onHoldChange={handleHoldChange}
            testID="replay-table-bubble"
          />
        </View>
      </View>

      {/* Bottom Dock: Phase Jump Strip + Playback Console + Optional Phase Log List */}
      <View
        style={[
          styles.bottomDock,
          tableFocusMode ? styles.bottomDockFloating : styles.bottomDockFlex,
        ]}
      >
        {/* Phase Anchor Jump Bar */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.phaseScroll}
          contentContainerStyle={styles.phaseStripContent}
        >
          <Pressable
            testID="replay-phase-opening"
            accessibilityRole="button"
            accessibilityState={{ selected: clampedStepIndex === 0 }}
            onPress={() => handleJumpStep(0)}
            style={[
              styles.phaseChip,
              clampedStepIndex === 0 ? styles.phaseChipActive : null,
            ]}
          >
            <Text
              style={[
                styles.phaseChipText,
                clampedStepIndex === 0 ? styles.phaseChipTextActive : null,
              ]}
            >
              开局
            </Text>
          </Pressable>

          {timeline.phaseAnchors.map((anchor) => {
            const isActive =
              clampedStepIndex > 0 && currentFrame.phase?.id === anchor.phaseId;
            const phaseObj =
              match.phases.find((p) => p.id === anchor.phaseId) ?? null;
            return (
              <Pressable
                key={anchor.phaseId}
                testID={`replay-phase-anchor-${anchor.phaseId}`}
                accessibilityRole="button"
                accessibilityState={{
                  selected: isActive,
                  disabled: anchor.eventCount === 0,
                }}
                disabled={anchor.eventCount === 0}
                onPress={() => handleJumpPhase(anchor.phaseId)}
                style={[
                  styles.phaseChip,
                  isActive ? styles.phaseChipActive : null,
                  anchor.eventCount === 0 ? styles.phaseChipDisabled : null,
                ]}
              >
                {anchor.kind === 'night' ? (
                  <Moon
                    size={11}
                    color={isActive ? COLORS.klein : COLORS.inkMuted}
                  />
                ) : anchor.kind === 'day' ? (
                  <Sun
                    size={11}
                    color={isActive ? COLORS.klein : COLORS.inkMuted}
                  />
                ) : null}
                <Text
                  style={[
                    styles.phaseChipText,
                    isActive ? styles.phaseChipTextActive : null,
                  ]}
                >
                  {shortPhaseLabel(phaseObj, anchor.phaseCode)}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Playback Controls + Scrubbing Progress Bar + Lunar Rhythm Strip */}
        <View style={styles.controlsCard}>
          <View style={styles.progressHeaderRow}>
            <LunarPhaseStrip
              size={8}
              activeIndex={lunarPhaseIndex}
              color={COLORS.ink}
              activeColor={COLORS.klein}
              gap={5}
            />
            <Text style={styles.stepCounterText}>
              {clampedStepIndex}/{totalSteps}
            </Text>
          </View>

          <Pressable
            testID="replay-progress-bar"
            accessibilityRole="adjustable"
            accessibilityLabel="回放进度条"
            onLayout={handleProgressBarLayout}
            onPress={handleScrubPress}
            style={styles.progressTrackHit}
          >
            <View style={styles.progressTrack}>
              <Animated.View
                style={[styles.progressFill, { width: progressFillWidth }]}
              />
            </View>
          </Pressable>

          <View style={styles.controlsRow}>
            <Pressable
              testID="replay-speed-btn"
              accessibilityRole="button"
              accessibilityLabel={`切换倍速，当前 ${speed}x`}
              onPress={handleCycleSpeed}
              style={({ pressed }) => [
                styles.speedBtn,
                speed !== 1 ? styles.speedBtnActive : null,
                pressed ? styles.pressed : null,
              ]}
            >
              <Text
                style={[
                  styles.speedBtnText,
                  speed !== 1 ? styles.speedBtnTextActive : null,
                ]}
              >
                {speed}x
              </Text>
            </Pressable>

            <View style={styles.transportGroup}>
              <Pressable
                testID="replay-prev-btn"
                accessibilityRole="button"
                accessibilityLabel="上一步"
                disabled={clampedStepIndex === 0 && segmentKind !== 'ending'}
                onPress={handleStepPrev}
                style={({ pressed }) => [
                  styles.transportBtn,
                  clampedStepIndex === 0 && segmentKind !== 'ending'
                    ? styles.btnDisabled
                    : null,
                  pressed ? styles.pressed : null,
                ]}
              >
                <SkipBack size={16} color={COLORS.ink} />
              </Pressable>

              {/* Sharp architectural Klein Blue square play block */}
              <Pressable
                testID="replay-play-btn"
                accessibilityRole="button"
                accessibilityLabel={playing ? '暂停回放' : '开始回放'}
                disabled={totalSteps === 0}
                onPress={handleTogglePlay}
                style={({ pressed }) => [
                  styles.playCrownBtn,
                  totalSteps === 0 ? styles.btnDisabled : null,
                  pressed ? styles.pressed : null,
                ]}
              >
                {playing ? (
                  <Pause size={18} color="#FFFFFF" fill="#FFFFFF" />
                ) : (
                  <Play size={18} color="#FFFFFF" fill="#FFFFFF" />
                )}
              </Pressable>

              <Pressable
                testID="replay-next-btn"
                accessibilityRole="button"
                accessibilityLabel="下一步"
                disabled={
                  totalSteps === 0 ||
                  (clampedStepIndex >= totalSteps && segmentKind === 'ending')
                }
                onPress={handleStepNext}
                style={({ pressed }) => [
                  styles.transportBtn,
                  totalSteps === 0 ||
                  (clampedStepIndex >= totalSteps && segmentKind === 'ending')
                    ? styles.btnDisabled
                    : null,
                  pressed ? styles.pressed : null,
                ]}
              >
                <SkipForward size={16} color={COLORS.ink} />
              </Pressable>
            </View>

            <View style={styles.stepCounterBox}>
              <Text style={styles.phaseMicroCode} numberOfLines={1}>
                {currentFrame.phaseCode}
              </Text>
            </View>
          </View>
        </View>

        {/* Compact Current-Phase Log List (hidden in Pure Round-Table Focus Mode) */}
        {!tableFocusMode ? (
          <View style={styles.logSection}>
            <View style={styles.logSectionHeader}>
              <Text style={styles.logSectionTitle}>
                {currentFrame.phaseLabel} 日志
              </Text>
              <Text style={styles.logSectionCount}>
                {currentPhaseFrames.length} 条
              </Text>
            </View>

            {totalSteps === 0 ? (
              <View style={styles.emptyLogBox}>
                <Text style={styles.emptyLogText}>本局暂无可回放日志</Text>
              </View>
            ) : currentPhaseFrames.length === 0 ? (
              <View style={styles.emptyLogBox}>
                <Text style={styles.emptyLogText}>当前阶段暂无事件记录</Text>
              </View>
            ) : (
              <ScrollView
                ref={logScrollRef}
                style={styles.logScroll}
                contentContainerStyle={styles.logScrollContent}
                showsVerticalScrollIndicator={false}
              >
                {currentPhaseFrames.map((item) => {
                  const isCurrent =
                    item.stepIndex === clampedStepIndex &&
                    segmentKind !== 'opening';
                  const isDeath = item.diff.diedIds.length > 0;
                  const deadSet = new Set<string>();
                  for (const [pid, st] of item.statusesBefore.entries()) {
                    if (st.dead) deadSet.add(pid);
                  }

                  return (
                    <Pressable
                      key={item.event?.id ?? `step-${item.stepIndex}`}
                      testID={`replay-log-step-${item.stepIndex}`}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isCurrent }}
                      onPress={() => handleJumpStep(item.stepIndex)}
                      style={({ pressed }) => [
                        styles.logRow,
                        isCurrent ? styles.logRowActive : null,
                        pressed ? styles.pressed : null,
                      ]}
                    >
                      <View style={styles.logRowLead}>
                        <Text
                          style={[
                            styles.logStepBadge,
                            isCurrent ? styles.logStepBadgeActive : null,
                          ]}
                        >
                          #{String(item.stepIndex).padStart(2, '0')}
                        </Text>
                        {isDeath ? (
                          <Skull size={11} color={COLORS.crimson} />
                        ) : null}
                      </View>
                      <View style={styles.logRowBody}>
                        <ReplayRichLogText
                          text={item.event?.text ?? ''}
                          players={item.playersBefore}
                          roles={match.script.roles}
                          perspective={perspective}
                          deadPlayerIds={deadSet}
                          style={styles.logRowText}
                        />
                      </View>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.canvas,
    position: 'relative',
    overflow: 'hidden',
  },
  pressed: {
    opacity: 0.82,
  },
  btnDisabled: {
    opacity: 0.36,
  },

  // Top bar (marble white + architectural 1px charcoal baseline)
  topBar: {
    height: 50,
    paddingHorizontal: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.ink,
    backgroundColor: COLORS.canvas,
    zIndex: 10,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.ink,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBarCenter: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  topBarTitle: {
    fontFamily: FONTS.display,
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.ink,
    letterSpacing: 0.2,
  },
  topBarSubtitle: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
    color: COLORS.inkSecondary,
  },
  topBarActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  toggleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 30,
    paddingHorizontal: 8,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.ink,
    backgroundColor: COLORS.surface,
  },
  toggleChipActive: {
    borderColor: COLORS.klein,
    backgroundColor: COLORS.kleinTint,
  },
  toggleChipBlind: {
    borderColor: COLORS.klein,
    backgroundColor: COLORS.kleinTint,
  },
  toggleChipText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.ink,
  },
  toggleChipTextActive: {
    color: COLORS.klein,
    fontWeight: '700',
  },
  toggleChipTextBlind: {
    color: COLORS.klein,
    fontWeight: '700',
  },

  // Stage container
  stageOuter: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  stageOuterFocused: {
    flex: 1,
    justifyContent: 'center',
  },
  tableStage: {
    alignSelf: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  arcOverlay: {
    position: 'absolute',
    zIndex: 3,
  },

  // Center architectural marble sub-dial
  centerDial: {
    position: 'absolute',
    backgroundColor: COLORS.surface,
    borderWidth: 1.2,
    borderColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    gap: 3,
    zIndex: 4,
  },
  crystalScript: {
    fontFamily: FONTS.display,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
    letterSpacing: 0.2,
  },
  crystalPhase: {
    fontFamily: FONTS.body,
    fontSize: 10,
    fontWeight: '500',
    color: COLORS.inkSecondary,
  },

  // Seat node (on marble dial)
  seatNode: {
    position: 'absolute',
    alignItems: 'center',
    zIndex: 8,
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
    borderRadius: 2.5,
  },
  seatNickname: {
    marginTop: 3,
    fontFamily: FONTS.body,
    fontSize: 10,
    lineHeight: 11,
    fontWeight: '600',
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
  cornerOutcomeSeal: {
    position: 'absolute',
    top: 8,
    right: 10,
    zIndex: 25,
  },

  // Architectural bottom dock (1.5px #0B0C10 top lintel beam, sharp 0-2px, zero shadow)
  bottomDock: {
    backgroundColor: COLORS.surface,
    borderTopWidth: 1.5,
    borderTopColor: COLORS.ink,
  },
  bottomDockFlex: {
    flex: 1,
  },
  bottomDockFloating: {
    marginHorizontal: SPACING.md,
    marginBottom: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
  },

  // Phase jump strip
  phaseScroll: {
    flexGrow: 0,
    backgroundColor: COLORS.canvas,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  phaseStripContent: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 8,
    gap: 6,
    alignItems: 'center',
  },
  phaseChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    height: 28,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.goldLine,
    backgroundColor: COLORS.surface,
  },
  phaseChipActive: {
    borderColor: COLORS.klein,
    backgroundColor: COLORS.kleinTint,
  },
  phaseChipDisabled: {
    opacity: 0.35,
  },
  phaseChipText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  phaseChipTextActive: {
    color: COLORS.klein,
    fontWeight: '700',
  },

  // Playback console
  controlsCard: {
    backgroundColor: COLORS.surface,
    paddingHorizontal: SPACING.md,
    paddingTop: 8,
    paddingBottom: 10,
    gap: 6,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  progressHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  progressTrackHit: {
    paddingVertical: 4,
    justifyContent: 'center',
  },
  progressTrack: {
    height: 4,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.elevated,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: COLORS.klein,
    borderRadius: RADII.xs,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  speedBtn: {
    minWidth: 52,
    height: 34,
    paddingHorizontal: 10,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.ink,
    backgroundColor: COLORS.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  speedBtnActive: {
    borderColor: COLORS.klein,
    backgroundColor: COLORS.kleinTint,
  },
  speedBtnText: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: COLORS.ink,
  },
  speedBtnTextActive: {
    color: COLORS.klein,
  },
  transportGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  transportBtn: {
    width: 36,
    height: 36,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.ink,
    backgroundColor: COLORS.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playCrownBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.klein,
    borderWidth: 1,
    borderColor: COLORS.kleinDeep,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepCounterBox: {
    minWidth: 52,
    alignItems: 'flex-end',
  },
  stepCounterText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: COLORS.inkSecondary,
  },
  phaseMicroCode: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    color: COLORS.ink,
    borderWidth: 1,
    borderColor: COLORS.goldLine,
    borderRadius: RADII.xs,
    paddingHorizontal: 6,
    paddingVertical: 2,
    backgroundColor: COLORS.canvas,
  },

  // Current phase log list (open hairline rows on marble console)
  logSection: {
    flex: 1,
    minHeight: 0,
    backgroundColor: COLORS.surface,
  },
  logSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingTop: 8,
    paddingBottom: 6,
  },
  logSectionTitle: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.ink,
    letterSpacing: 0.3,
  },
  logSectionCount: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
    color: COLORS.inkMuted,
  },
  logScroll: {
    flex: 1,
  },
  logScrollContent: {
    paddingHorizontal: SPACING.md,
    paddingBottom: SPACING.lg,
    gap: 0,
  },
  logRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 9,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  logRowActive: {
    backgroundColor: COLORS.kleinTint,
    borderRadius: RADII.xs,
    borderTopColor: 'transparent',
    borderLeftWidth: 2.5,
    borderLeftColor: COLORS.klein,
  },
  logRowLead: {
    width: 32,
    alignItems: 'center',
    gap: 3,
    paddingTop: 1,
  },
  logStepBadge: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
    color: COLORS.inkMuted,
  },
  logStepBadgeActive: {
    color: COLORS.klein,
    fontWeight: '700',
  },
  logRowBody: {
    flex: 1,
    minWidth: 0,
  },
  logRowText: {
    fontSize: 12,
    lineHeight: 19,
    color: COLORS.ink,
  },
  emptyLogBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.xl,
  },
  emptyLogText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.inkMuted,
  },
});
