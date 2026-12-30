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
  type ImageStyle,
  type LayoutChangeEvent,
  type StyleProp,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Path, Polygon } from 'react-native-svg';
import {
  ChevronLeft,
  Copy,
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
import type {
  DerivedMatchOutcome,
  EventImageAttachment,
  Match,
  Phase,
} from '@/domain';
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
import { ImageLightboxModal } from '../components/ImageLightboxModal';
import {
  buildImageSource,
  buildProxiedImageUri,
  resolveImageUri,
} from '../core/mobileImagePicker';
import { authSyncStore, useAuthSync } from '../storage/authSyncStore';
import {
  HOROLOGY_EASE_OUT,
  HOROLOGY_SPRINGS,
  USE_NATIVE_DRIVER,
  useReducedMotionPref,
} from '../motion/horologyMotion';
import { triggerHaptic } from '../motion/haptics';
import {
  COLORS,
  FONTS,
  RADII,
  SPACING,
  getFactionColor,
} from '../theme/gothicTarot';

const SPEED_OPTIONS = [0.75, 1, 1.5, 2] as const;
type MobileReplaySpeed = (typeof SPEED_OPTIONS)[number];

const LOG_WINDOW_PAGE_SIZE = 40;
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

function computeProgressRatio(
  stepIdx: number,
  segmentKind: ReplayVideoSegment['kind'],
  localProgress: number,
  totalSteps: number,
): number {
  if (totalSteps <= 0) return 0;
  if (segmentKind === 'ending') return 1;
  const clampedLocal = Math.max(0, Math.min(1, localProgress));
  const totalSlots = totalSteps + 1;
  if (segmentKind === 'opening') {
    return Math.min(1, clampedLocal / totalSlots);
  }
  return Math.min(1, (stepIdx + clampedLocal) / totalSlots);
}

export interface ReplayGrimoireScreenProps {
  match: Match;
  onBack: () => void;
  onOpenExport?: () => void;
  onSaveCopy?: (match: Match) => void;
  testID?: string;
}

/**
 * 60fps Swiss haute-horlogerie silver-frost astronomical dial replay theater with
 * 36 precision ticks, spring-driven center dial hand, in-table pointer bubbles,
 * Bezier narrative arcs, press-to-hold pause, and pure-table focus mode.
 */
function ProxiedReplayImage({
  uri,
  serverBaseUrl,
  style,
}: {
  uri: string;
  serverBaseUrl?: string;
  style: StyleProp<ImageStyle>;
}) {
  const proxiedUri = useMemo(
    () => buildProxiedImageUri(uri, serverBaseUrl),
    [uri, serverBaseUrl],
  );
  const stageKey = `${uri}|${serverBaseUrl ?? ''}`;
  const [stageState, setStageState] = useState<{
    key: string;
    stage: 0 | 1 | 2;
  }>({ key: '', stage: 0 });
  const stage: 0 | 1 | 2 = stageState.key === stageKey ? stageState.stage : 0;
  const activeUri = stage === 0 ? uri : stage === 1 ? proxiedUri : null;
  if (!activeUri) return null;

  return (
    <Image
      key={`${stageKey}-${stage}`}
      source={buildImageSource(activeUri, serverBaseUrl)}
      resizeMode="cover"
      onError={() => {
        if (stage === 0 && proxiedUri) {
          setStageState({ key: stageKey, stage: 1 });
        } else {
          setStageState({ key: stageKey, stage: 2 });
        }
      }}
      style={style}
    />
  );
}

export function ReplayGrimoireScreen(props: ReplayGrimoireScreenProps) {
  return <ReplayGrimoireScreenContent key={props.match.id} {...props} />;
}

function ReplayGrimoireScreenContent({
  match,
  onBack,
  onOpenExport,
  onSaveCopy,
  testID = 'replay-grimoire-screen',
}: ReplayGrimoireScreenProps) {
  const { width: windowWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotionPref();
  const authSync = useAuthSync(authSyncStore);
  const [lightboxState, setLightboxState] = useState<{
    images: readonly EventImageAttachment[];
    index: number;
  } | null>(null);

  const [cursor, setCursor] = useState<{
    stepIndex: number;
    segmentKind: ReplayVideoSegment['kind'];
  }>({
    stepIndex: 0,
    segmentKind: 'opening',
  });
  const [logWindowState, setLogWindowState] = useState<{
    phaseId: string | null;
    limit: number;
  }>({
    phaseId: null,
    limit: LOG_WINDOW_PAGE_SIZE,
  });
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<MobileReplaySpeed>(1);
  const [perspective, setPerspective] =
    useState<ReplayPerspective>('omniscient');
  const [tableFocusMode, setTableFocusMode] = useState(false);
  const [failedLogoUrl, setFailedLogoUrl] = useState<string | null>(null);
  const [progressBarWidth, setProgressBarWidth] = useState(0);

  const holdPausedRef = useRef(false);
  // Normalized progress within the current segment [0..1] so mid-step speed changes never jump.
  const stepProgressRef = useRef(0);
  const speedRef = useRef<MobileReplaySpeed>(speed);
  const logScrollRef = useRef<ScrollView | null>(null);
  const logRowYMapRef = useRef<Map<number, number>>(new Map());
  const handSpringRef = useRef<Animated.CompositeAnimation | null>(null);
  const crystalFadeRef = useRef<Animated.CompositeAnimation | null>(null);

  const [progressAnim] = useState(() => new Animated.Value(0));
  const [crystalOpacityAnim] = useState(() => new Animated.Value(1));
  const [handAngleAnim] = useState(() => new Animated.Value(0));

  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  const timeline = useMemo(
    () => buildReplayTimeline(match, { locale: 'zh-CN', showPhaseWeb: false }),
    [match],
  );

  const totalSteps = timeline.totalSteps;
  const clampedStepIndex = Math.max(0, Math.min(totalSteps, cursor.stepIndex));
  const effectiveSegmentKind: ReplayVideoSegment['kind'] =
    totalSteps === 0 ? 'opening' : cursor.segmentKind;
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
    if (effectiveSegmentKind === 'opening' || effectiveSegmentKind === 'phase-cut') {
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
    effectiveSegmentKind,
    match.script.roles,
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
    effectiveSegmentKind === 'ending' ||
    (effectiveSegmentKind === 'step' && Boolean(currentFrame.event));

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

  // Smoothly sweep center charcoal dial hand around 0..360deg with mechanical spring
  const targetHandDeg = useMemo(() => {
    if (totalSteps <= 0) return 0;
    if (effectiveSegmentKind === 'ending') return 360;
    return (clampedStepIndex / (totalSteps + 1)) * 360;
  }, [clampedStepIndex, effectiveSegmentKind, totalSteps]);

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

  // Sync progress bar when paused or after discrete step jumps
  useEffect(() => {
    if (!playing) {
      progressAnim.setValue(
        computeProgressRatio(
          clampedStepIndex,
          effectiveSegmentKind,
          stepProgressRef.current,
          totalSteps,
        ),
      );
    }
  }, [clampedStepIndex, effectiveSegmentKind, playing, progressAnim, totalSteps]);

  // 60fps requestAnimationFrame playback driver tracking normalized [0..1] progress
  useEffect(() => {
    if (!playing || totalSteps === 0) return;

    let rafId = 0;
    let lastTs = Date.now();

    const tick = () => {
      const now = Date.now();
      const dt = Math.min(200, Math.max(0, now - lastTs));
      lastTs = now;

      if (!holdPausedRef.current) {
        const segDurationMs = resolveSegmentDurationMs(
          currentFrame,
          effectiveSegmentKind,
          speedRef.current,
        );
        stepProgressRef.current = Math.min(
          1,
          stepProgressRef.current + dt / segDurationMs,
        );
        const localProgress = stepProgressRef.current;

        progressAnim.setValue(
          computeProgressRatio(
            clampedStepIndex,
            effectiveSegmentKind,
            localProgress,
            totalSteps,
          ),
        );

        if (localProgress >= 1) {
          stepProgressRef.current = 0;
          if (effectiveSegmentKind === 'opening') {
            setCursor({ stepIndex: 1, segmentKind: 'step' });
            return;
          }
          if (effectiveSegmentKind === 'step') {
            if (clampedStepIndex < totalSteps) {
              setCursor({
                stepIndex: clampedStepIndex + 1,
                segmentKind: 'step',
              });
              return;
            }
            setCursor({ stepIndex: totalSteps, segmentKind: 'ending' });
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
    effectiveSegmentKind,
    playing,
    progressAnim,
    totalSteps,
  ]);

  const handleHoldChange = useCallback((held: boolean) => {
    holdPausedRef.current = held;
  }, []);

  const handleTogglePlay = useCallback(() => {
    if (totalSteps === 0) return;
    triggerHaptic('selection');
    if (playing) {
      setPlaying(false);
      return;
    }
    // Only restart from step 0 when already on the ending stage.
    if (effectiveSegmentKind === 'ending') {
      stepProgressRef.current = 0;
      setCursor({ stepIndex: 0, segmentKind: 'opening' });
      progressAnim.setValue(0);
    }
    setPlaying(true);
  }, [effectiveSegmentKind, playing, progressAnim, totalSteps]);

  const handleStepPrev = useCallback(() => {
    if (totalSteps === 0) return;
    triggerHaptic('selection');
    setPlaying(false);
    stepProgressRef.current = 0;
    setCursor((prev) => {
      const curStep = Math.max(0, Math.min(totalSteps, prev.stepIndex));
      if (curStep === 0 && prev.segmentKind !== 'ending') {
        return prev;
      }
      if (prev.segmentKind === 'ending') {
        return { stepIndex: totalSteps, segmentKind: 'step' };
      }
      const next = stepReplayIndex(curStep, -1, totalSteps);
      return {
        stepIndex: next,
        segmentKind: next === 0 ? 'opening' : 'step',
      };
    });
  }, [totalSteps]);

  const handleStepNext = useCallback(() => {
    if (totalSteps === 0) return;
    triggerHaptic('selection');
    setPlaying(false);
    stepProgressRef.current = 0;
    setCursor((prev) => {
      const curStep = Math.max(0, Math.min(totalSteps, prev.stepIndex));
      if (prev.segmentKind === 'ending') {
        return prev;
      }
      if (curStep >= totalSteps) {
        return { stepIndex: totalSteps, segmentKind: 'ending' };
      }
      const next = stepReplayIndex(curStep, 1, totalSteps);
      return {
        stepIndex: next,
        segmentKind: next === 0 ? 'opening' : 'step',
      };
    });
  }, [totalSteps]);

  const handleJumpStep = useCallback(
    (targetStep: number, jumpOptions?: { toEnding?: boolean }) => {
      triggerHaptic('selection');
      setPlaying(false);
      stepProgressRef.current = 0;
      if ((jumpOptions?.toEnding || targetStep > totalSteps) && totalSteps > 0) {
        setCursor({ stepIndex: totalSteps, segmentKind: 'ending' });
        return;
      }
      const clamped = Math.max(0, Math.min(totalSteps, targetStep));
      setCursor({
        stepIndex: clamped,
        segmentKind: clamped === 0 ? 'opening' : 'step',
      });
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
    triggerHaptic('selection');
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
      if (ratio >= 0.98) {
        handleJumpStep(totalSteps, { toEnding: true });
        return;
      }
      const targetSlot = Math.round(ratio * (totalSteps + 1));
      handleJumpStep(targetSlot);
    },
    [handleJumpStep, progressBarWidth, totalSteps],
  );

  // Responsive circle geometry matching MatchGrimoireScreen viewport scaling + compact 13-20 seat layout
  const stageGeometry = useMemo(() => {
    const safeWidth = Math.min(
      Math.max(Math.floor(windowWidth || 390), 340),
      460,
    );
    const scale = Math.min(1.12, safeWidth / 390);
    const playerCount = Math.max(displayPlayers.length, 1);
    const isCrowded = playerCount >= 13;
    const isDense = playerCount >= 16;

    if (tableFocusMode) {
      const radius = Math.round(
        (isDense ? 156 : isCrowded ? 154 : 150) * scale,
      );
      const medallionSize = Math.round(
        (isDense ? 26 : isCrowded ? 30 : 36) * scale,
      );
      const boxWidth = Math.round((isDense ? 48 : isCrowded ? 54 : 64) * scale);
      const stageHeight = Math.round(
        (isDense ? 436 : isCrowded ? 428 : 416) * scale,
      );
      return {
        width: safeWidth,
        height: stageHeight,
        cx: Math.round(safeWidth / 2),
        cy: Math.round(stageHeight / 2) - 4,
        radius,
        medallionSize,
        boxWidth,
        crystalSize: Math.round((isDense ? 104 : 116) * scale),
        bubbleDiameter: Math.round(radius * 2.4),
        isCrowded,
        isDense,
      };
    }

    const radius = Math.round(
      (isDense ? 152 : isCrowded ? 150 : 146) * scale,
    );
    const medallionSize = Math.round(
      (isDense ? 24 : isCrowded ? 28 : 32) * scale,
    );
    const boxWidth = Math.round((isDense ? 48 : isCrowded ? 52 : 62) * scale);
    const stageHeight = Math.round(
      (isDense ? 408 : isCrowded ? 400 : 386) * scale,
    );
    return {
      width: safeWidth,
      height: stageHeight,
      cx: Math.round(safeWidth / 2),
      cy: Math.round(stageHeight / 2) - 4,
      radius,
      medallionSize,
      boxWidth,
      crystalSize: Math.round((isDense ? 96 : 108) * scale),
      bubbleDiameter: Math.round(radius * 2.4),
      isCrowded,
      isDense,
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

  const effectiveLogLimit =
    logWindowState.phaseId === currentPhaseId
      ? logWindowState.limit
      : LOG_WINDOW_PAGE_SIZE;

  const visiblePhaseFrames = useMemo(() => {
    if (currentPhaseFrames.length <= effectiveLogLimit) {
      return currentPhaseFrames;
    }
    const activeLocalIdx = currentPhaseFrames.findIndex(
      (f) => f.stepIndex === clampedStepIndex,
    );
    if (activeLocalIdx < 0) {
      return currentPhaseFrames.slice(0, effectiveLogLimit);
    }
    const leadOffset = Math.floor(effectiveLogLimit / 3);
    const maxStart = Math.max(0, currentPhaseFrames.length - effectiveLogLimit);
    const start = Math.max(0, Math.min(maxStart, activeLocalIdx - leadOffset));
    return currentPhaseFrames.slice(start, start + effectiveLogLimit);
  }, [clampedStepIndex, currentPhaseFrames, effectiveLogLimit]);

  const hiddenPhaseLogCount = Math.max(
    0,
    currentPhaseFrames.length - visiblePhaseFrames.length,
  );

  const phaseDeadSetsByStep = useMemo(() => {
    const map = new Map<number, ReadonlySet<string>>();
    for (const item of visiblePhaseFrames) {
      const deadSet = new Set<string>();
      for (const [pid, st] of item.statusesBefore.entries()) {
        if (st.dead) deadSet.add(pid);
      }
      map.set(item.stepIndex, deadSet);
    }
    return map;
  }, [visiblePhaseFrames]);

  useEffect(() => {
    logRowYMapRef.current.clear();
  }, [currentPhaseId]);

  useEffect(() => {
    if (tableFocusMode || clampedStepIndex === 0) return;
    const measuredY = logRowYMapRef.current.get(clampedStepIndex);
    if (typeof measuredY === 'number' && logScrollRef.current) {
      logScrollRef.current.scrollTo({
        y: Math.max(0, measuredY - 12),
        animated: true,
      });
      return;
    }
    const localIdx = visiblePhaseFrames.findIndex(
      (f) => f.stepIndex === clampedStepIndex,
    );
    if (localIdx >= 0 && logScrollRef.current) {
      logScrollRef.current.scrollTo({
        y: Math.max(0, localIdx * 54 - 12),
        animated: true,
      });
    }
  }, [clampedStepIndex, tableFocusMode, visiblePhaseFrames]);

  const outcomeSeal = useMemo(
    () => getOutcomeSealDisplay(timeline.outcome),
    [timeline.outcome],
  );
  const showCornerOutcomeSeal =
    Boolean(outcomeSeal) &&
    totalSteps > 0 &&
    clampedStepIndex === totalSteps &&
    effectiveSegmentKind !== 'ending';

  const headerPhaseText =
    effectiveSegmentKind === 'ending'
      ? '对局终局'
      : clampedStepIndex === 0
        ? '开局阵型'
        : currentFrame.phaseLabel;

  const progressFillWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  const handRotate = handAngleAnim.interpolate({
    inputRange: [0, 360],
    outputRange: ['0deg', '360deg'],
  });

  const lunarPhaseIndex = useMemo(() => {
    if (effectiveSegmentKind === 'ending') return 4;
    if (totalSteps <= 0 || clampedStepIndex === 0) return 0;
    return Math.min(4, Math.max(1, Math.round((clampedStepIndex / totalSteps) * 4)));
  }, [clampedStepIndex, effectiveSegmentKind, totalSteps]);

  const handleOpenLightbox = useCallback(
    (images: readonly EventImageAttachment[], index: number) => {
      if (images.length === 0) return;
      triggerHaptic('selection');
      setPlaying(false);
      setLightboxState({ images, index });
    },
    [],
  );

  const activeBubbleImages = useMemo(() => {
    const ev = currentFrame.event;
    if (effectiveSegmentKind !== 'step' || !ev?.images?.length) {
      return [];
    }
    return ev.images.filter(
      (img) =>
        Boolean(img) &&
        typeof img.dataUrl === 'string' &&
        img.dataUrl.trim().length > 0,
    );
  }, [currentFrame.event, effectiveSegmentKind]);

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
          onPress={() => {
            triggerHaptic('selection');
            onBack();
          }}
          style={({ pressed }) => [
            styles.iconBtn,
            pressed ? styles.pressed : null,
          ]}
        >
          <ChevronLeft size={20} strokeWidth={1.6} color={COLORS.ink} />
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
            hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
            onPress={() => {
              triggerHaptic('selection');
              setTableFocusMode((v) => !v);
            }}
            style={({ pressed }) => [
              styles.toggleChip,
              tableFocusMode ? styles.toggleChipActive : null,
              pressed ? styles.pressed : null,
            ]}
          >
            {tableFocusMode ? (
              <Minimize2 size={14} strokeWidth={1.6} color={COLORS.klein} />
            ) : (
              <Maximize2 size={14} strokeWidth={1.6} color={COLORS.ink} />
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
            hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
            onPress={() => {
              triggerHaptic('selection');
              setPerspective((prev) =>
                prev === 'omniscient' ? 'blind' : 'omniscient',
              );
            }}
            style={({ pressed }) => [
              styles.toggleChip,
              perspective === 'blind' ? styles.toggleChipBlind : null,
              pressed ? styles.pressed : null,
            ]}
          >
            {perspective === 'blind' ? (
              <EyeOff size={14} strokeWidth={1.6} color={COLORS.klein} />
            ) : (
              <Eye size={14} strokeWidth={1.6} color={COLORS.ink} />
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
              onPress={() => {
                triggerHaptic('selection');
                onOpenExport();
              }}
              style={({ pressed }) => [
                styles.iconBtn,
                pressed ? styles.pressed : null,
              ]}
            >
              <Download size={16} strokeWidth={1.6} color={COLORS.ink} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* Optional Read-Only Fork Banner when viewing public/shared replays */}
      {onSaveCopy ? (
        <View style={styles.forkBannerBar}>
          <Text style={styles.forkBannerLabel} numberOfLines={1}>
            复盘回放预览 · 可存为本地手札副本继续编辑
          </Text>
          <Pressable
            testID="replay-fork-copy-btn"
            accessibilityRole="button"
            accessibilityLabel="存为本地副本"
            onPress={() => {
              triggerHaptic('light');
              onSaveCopy(match);
            }}
            style={({ pressed }) => [
              styles.forkCopyBtn,
              pressed ? styles.pressed : null,
            ]}
          >
            <Copy size={12} strokeWidth={1.7} color="#FFFFFF" />
            <Text style={styles.forkCopyBtnText}>存为本地副本</Text>
          </Pressable>
        </View>
      ) : null}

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
          </Animated.View>

          {/* Untinted RoleMedallion Hour Markers (responsive 5-20 seats) */}
          {displayPlayers.map((player, index) => {
            const total = Math.max(displayPlayers.length, 1);
            const angle = (index / total) * Math.PI * 2 - Math.PI / 2;
            const seatX =
              stageGeometry.cx + Math.cos(angle) * stageGeometry.radius;
            const seatY =
              stageGeometry.cy + Math.sin(angle) * stageGeometry.radius;
            const denseStaggerY =
              stageGeometry.isDense && index % 2 === 1 ? 2 : 0;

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
                    top: seatY - medallionHalf + denseStaggerY,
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
            segmentKind={effectiveSegmentKind}
            perspective={perspective}
            displayPlayers={displayPlayers}
            tableCenterX={stageGeometry.cx}
            tableCenterY={stageGeometry.cy}
            tableDiameter={stageGeometry.bubbleDiameter}
            playing={playing}
            onHoldChange={handleHoldChange}
            testID="replay-table-bubble"
          />

          {/* Active Replay Event Image Strip */}
          {activeBubbleImages.length > 0 ? (
            <View
              testID="replay-bubble-images"
              style={styles.bubbleImagesDock}
            >
              {activeBubbleImages.map((img, idx) => {
                const uri = resolveImageUri(
                  img.dataUrl,
                  authSync.serverBaseUrl,
                );
                if (!uri) return null;
                return (
                  <Pressable
                    key={`${img.id}-${idx}`}
                    testID={`replay-bubble-image-thumb-${idx}`}
                    accessibilityRole="button"
                    accessibilityLabel={`预览第 ${idx + 1} 张附图`}
                    onPress={() => handleOpenLightbox(activeBubbleImages, idx)}
                    style={({ pressed }) => [
                      styles.bubbleImageThumbBtn,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <ProxiedReplayImage
                      uri={uri}
                      serverBaseUrl={authSync.serverBaseUrl}
                      style={styles.bubbleImageThumb}
                    />
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </View>
      </View>

      {/* Bottom Dock: Phase Jump Strip + Playback Console + Optional Phase Log List */}
      <View
        style={[
          styles.bottomDock,
          tableFocusMode
            ? [
                styles.bottomDockFloating,
                { marginBottom: Math.max(insets.bottom, SPACING.md) },
              ]
            : [
                styles.bottomDockFlex,
                { paddingBottom: Math.max(insets.bottom, SPACING.md) },
              ],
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
            accessibilityState={{
              selected:
                clampedStepIndex === 0 && effectiveSegmentKind === 'opening',
            }}
            hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
            onPress={() => handleJumpStep(0)}
            style={({ pressed }) => [
              styles.phaseChip,
              clampedStepIndex === 0 && effectiveSegmentKind === 'opening'
                ? styles.phaseChipActive
                : null,
              pressed ? styles.pressed : null,
            ]}
          >
            <Text
              style={[
                styles.phaseChipText,
                clampedStepIndex === 0 && effectiveSegmentKind === 'opening'
                  ? styles.phaseChipTextActive
                  : null,
              ]}
            >
              开局
            </Text>
          </Pressable>

          {timeline.phaseAnchors.map((anchor) => {
            const isActive =
              effectiveSegmentKind === 'step' &&
              clampedStepIndex > 0 &&
              currentFrame.phase?.id === anchor.phaseId;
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
                hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
                disabled={anchor.eventCount === 0}
                onPress={() => handleJumpPhase(anchor.phaseId)}
                style={({ pressed }) => [
                  styles.phaseChip,
                  isActive ? styles.phaseChipActive : null,
                  anchor.eventCount === 0 ? styles.phaseChipDisabled : null,
                  pressed ? styles.pressed : null,
                ]}
              >
                {anchor.kind === 'night' ? (
                  <Moon
                    size={12}
                    strokeWidth={1.6}
                    color={isActive ? COLORS.klein : COLORS.inkMuted}
                  />
                ) : anchor.kind === 'day' ? (
                  <Sun
                    size={12}
                    strokeWidth={1.6}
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

          {totalSteps > 0 ? (
            <Pressable
              testID="replay-phase-ending"
              accessibilityRole="button"
              accessibilityState={{
                selected: effectiveSegmentKind === 'ending',
              }}
              hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
              onPress={() => handleJumpStep(totalSteps, { toEnding: true })}
              style={({ pressed }) => [
                styles.phaseChip,
                effectiveSegmentKind === 'ending'
                  ? styles.phaseChipActive
                  : null,
                pressed ? styles.pressed : null,
              ]}
            >
              <Text
                style={[
                  styles.phaseChipText,
                  effectiveSegmentKind === 'ending'
                    ? styles.phaseChipTextActive
                    : null,
                ]}
              >
                终局
              </Text>
            </Pressable>
          ) : null}
        </ScrollView>

        {/* Playback Controls + Scrubbing Progress Bar + Lunar Rhythm Strip */}
        <View style={styles.controlsCard}>
          <View style={styles.progressHeaderRow}>
            <LunarPhaseStrip
              size={8}
              activeIndex={lunarPhaseIndex}
              color={COLORS.ink}
              activeColor={COLORS.klein}
              gap={4}
            />
          </View>

          <Pressable
            testID="replay-progress-bar"
            accessibilityRole="adjustable"
            accessibilityLabel="回放进度条"
            hitSlop={{ top: 8, bottom: 8, left: 0, right: 0 }}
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
                disabled={
                  clampedStepIndex === 0 && effectiveSegmentKind !== 'ending'
                }
                onPress={handleStepPrev}
                style={({ pressed }) => [
                  styles.transportBtn,
                  clampedStepIndex === 0 && effectiveSegmentKind !== 'ending'
                    ? styles.btnDisabled
                    : null,
                  pressed ? styles.pressed : null,
                ]}
              >
                <SkipBack size={16} strokeWidth={1.6} color={COLORS.ink} />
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
                  <Pause
                    size={18}
                    strokeWidth={1.6}
                    color="#FFFFFF"
                    fill="#FFFFFF"
                  />
                ) : (
                  <Play
                    size={18}
                    strokeWidth={1.6}
                    color="#FFFFFF"
                    fill="#FFFFFF"
                  />
                )}
              </Pressable>

              <Pressable
                testID="replay-next-btn"
                accessibilityRole="button"
                accessibilityLabel="下一步"
                disabled={
                  totalSteps === 0 || effectiveSegmentKind === 'ending'
                }
                onPress={handleStepNext}
                style={({ pressed }) => [
                  styles.transportBtn,
                  totalSteps === 0 || effectiveSegmentKind === 'ending'
                    ? styles.btnDisabled
                    : null,
                  pressed ? styles.pressed : null,
                ]}
              >
                <SkipForward size={16} strokeWidth={1.6} color={COLORS.ink} />
              </Pressable>
            </View>

            <View style={styles.stepCounterBox}>
              <Text style={styles.stepCounterText} numberOfLines={1}>
                {clampedStepIndex}/{totalSteps}
              </Text>
            </View>
          </View>
        </View>

        {/* Compact Current-Phase Log List (hidden in Pure Round-Table Focus Mode) */}
        {!tableFocusMode ? (
          <View style={styles.logSection}>
            <View style={styles.logSectionHeader}>
              <Text style={styles.logSectionTitle}>阶段日志</Text>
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
                {visiblePhaseFrames.map((item) => {
                  const isCurrent =
                    item.stepIndex === clampedStepIndex &&
                    effectiveSegmentKind === 'step';
                  const isDeath = item.diff.diedIds.length > 0;
                  const deadSet = phaseDeadSetsByStep.get(item.stepIndex);

                  const rowImages = (item.event?.images ?? []).filter(
                    (img) =>
                      Boolean(img) &&
                      typeof img.dataUrl === 'string' &&
                      img.dataUrl.trim().length > 0,
                  );

                  return (
                    <View
                      key={item.event?.id ?? `step-${item.stepIndex}`}
                      onLayout={(e) => {
                        logRowYMapRef.current.set(
                          item.stepIndex,
                          e.nativeEvent.layout.y,
                        );
                      }}
                      style={[
                        styles.logRowWrap,
                        isCurrent ? styles.logRowActive : null,
                      ]}
                    >
                      <Pressable
                        testID={`replay-log-step-${item.stepIndex}`}
                        accessibilityRole="button"
                        accessibilityState={{ selected: isCurrent }}
                        onPress={() => handleJumpStep(item.stepIndex)}
                        style={({ pressed }) => [
                          styles.logRow,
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
                            <Skull
                              size={12}
                              strokeWidth={1.6}
                              color={COLORS.crimson}
                            />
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

                      {rowImages.length > 0 ? (
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={styles.logImageStrip}
                        >
                          {rowImages.map((img, idx) => {
                            const uri = resolveImageUri(
                              img.dataUrl,
                              authSync.serverBaseUrl,
                            );
                            if (!uri) return null;
                            return (
                              <Pressable
                                key={`${img.id}-${idx}`}
                                testID={`replay-log-image-thumb-${item.event?.id ?? item.stepIndex}-${idx}`}
                                accessibilityRole="button"
                                accessibilityLabel={`预览第 ${idx + 1} 张附图`}
                                onPress={() =>
                                  handleOpenLightbox(rowImages, idx)
                                }
                                style={({ pressed }) => [
                                  styles.logImageThumbBtn,
                                  pressed ? styles.pressed : null,
                                ]}
                              >
                                <ProxiedReplayImage
                                  uri={uri}
                                  serverBaseUrl={authSync.serverBaseUrl}
                                  style={styles.logImageThumb}
                                />
                              </Pressable>
                            );
                          })}
                        </ScrollView>
                      ) : null}
                    </View>
                  );
                })}

                {hiddenPhaseLogCount > 0 ? (
                  <Pressable
                    testID="replay-load-more-btn"
                    accessibilityRole="button"
                    accessibilityLabel="显示更多记录"
                    onPress={() => {
                      triggerHaptic('selection');
                      setLogWindowState({
                        phaseId: currentPhaseId,
                        limit: effectiveLogLimit + LOG_WINDOW_PAGE_SIZE,
                      });
                    }}
                    style={({ pressed }) => [
                      styles.loadMoreBtn,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <Text style={styles.loadMoreBtnText}>
                      显示更多记录（剩余 {hiddenPhaseLogCount} 条）
                    </Text>
                  </Pressable>
                ) : null}
              </ScrollView>
            )}
          </View>
        ) : null}
      </View>

      <ImageLightboxModal
        visible={lightboxState !== null}
        images={lightboxState?.images ?? []}
        initialIndex={lightboxState?.index ?? 0}
        serverBaseUrl={authSync.serverBaseUrl}
        onClose={() => setLightboxState(null)}
      />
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
    minHeight: 56,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    zIndex: 10,
  },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBarCenter: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  topBarTitle: {
    fontFamily: FONTS.display,
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.ink,
    letterSpacing: 0.2,
  },
  topBarSubtitle: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.inkSecondary,
  },
  topBarActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  toggleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    height: 36,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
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
  forkBannerBar: {
    minHeight: 38,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  forkBannerLabel: {
    flex: 1,
    minWidth: 0,
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.inkSecondary,
  },
  forkCopyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: 30,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.klein,
  },
  forkCopyBtnText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  bubbleImagesDock: {
    position: 'absolute',
    bottom: 6,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    padding: 4,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1.2,
    borderColor: COLORS.ink,
    zIndex: 24,
  },
  bubbleImageThumbBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    overflow: 'hidden',
  },
  bubbleImageThumb: {
    width: '100%',
    height: '100%',
  },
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
    borderWidth: 1,
    borderColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.sm,
    gap: SPACING.xs,
    zIndex: 4,
  },
  crystalScript: {
    fontFamily: FONTS.display,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
    letterSpacing: 0.2,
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
    left: -4,
    bottom: -2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: SPACING.xs,
    paddingVertical: 2,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  conditionDot: {
    width: 6,
    height: 6,
    borderRadius: RADII.sm,
  },
  seatNickname: {
    marginTop: SPACING.xs,
    fontFamily: FONTS.body,
    fontSize: 10,
    lineHeight: 12,
    fontWeight: '600',
    color: COLORS.ink,
    textAlign: 'center',
  },
  seatRoleName: {
    fontFamily: FONTS.body,
    fontSize: 10,
    lineHeight: 12,
    fontWeight: '500',
    textAlign: 'center',
  },
  seatTextDead: {
    opacity: 0.52,
  },
  cornerOutcomeSeal: {
    position: 'absolute',
    top: SPACING.sm,
    right: SPACING.md,
    zIndex: 25,
  },

  // Architectural bottom dock (1.5px #0B0C10 top lintel beam, softened hairline inner borders)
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
    borderRadius: RADII.sm,
    borderWidth: 1,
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
    paddingVertical: SPACING.sm,
    gap: SPACING.sm,
    alignItems: 'center',
  },
  phaseChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    minHeight: 36,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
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
    fontSize: 12,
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
    paddingVertical: SPACING.sm,
    gap: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  progressHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTrackHit: {
    minHeight: 28,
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
    height: 44,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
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
    gap: SPACING.md,
  },
  transportBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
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
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: COLORS.inkSecondary,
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
    paddingVertical: SPACING.sm,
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
    paddingBottom: SPACING.md,
    gap: 0,
  },
  logRowWrap: {
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  logRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    minHeight: 44,
    gap: SPACING.sm,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm,
  },
  logRowActive: {
    backgroundColor: COLORS.kleinTint,
    borderRadius: RADII.xs,
    borderTopColor: 'transparent',
    borderLeftWidth: 2,
    borderLeftColor: COLORS.klein,
  },
  logImageStrip: {
    paddingLeft: 48,
    paddingRight: SPACING.sm,
    paddingBottom: SPACING.sm,
    gap: SPACING.sm,
    alignItems: 'center',
  },
  logImageThumbBtn: {
    width: 56,
    height: 56,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.ink,
    backgroundColor: COLORS.canvas,
    overflow: 'hidden',
  },
  logImageThumb: {
    width: '100%',
    height: '100%',
  },
  logRowLead: {
    width: 32,
    alignItems: 'center',
    gap: SPACING.xs,
    paddingTop: 2,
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
  loadMoreBtn: {
    marginTop: SPACING.sm,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.klein,
    backgroundColor: COLORS.surface,
    paddingHorizontal: SPACING.md,
  },
  loadMoreBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.klein,
    fontVariant: ['tabular-nums'],
  },
});
