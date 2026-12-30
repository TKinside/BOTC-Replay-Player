import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  type LayoutChangeEvent,
} from 'react-native';
import Svg, { Circle, G, Line, Path, Polygon, Rect } from 'react-native-svg';
import {
  HOROLOGY_DURATION,
  HOROLOGY_EASE_IN,
  HOROLOGY_EASE_OUT,
  USE_NATIVE_DRIVER,
  useReducedMotionPref,
  type HorologyIntroMode,
} from '../motion/horologyMotion';
import { COLORS, FONTS } from '../theme/gothicTarot';

export interface HorologicalIntroCurtainProps {
  visible: boolean;
  mode: HorologyIntroMode;
  forcedProgress?: number | null;
  onDone: () => void;
}

const POSTER_W = 390;
const POSTER_H = 844;
const ECLIPSE_CX = 195;
const ECLIPSE_CY = 392;
const ROTATING_SIZE = 390;
const ROTATING_CENTER = ROTATING_SIZE / 2;
const ECLIPSE_CORE_BOX = 160;
const ECLIPSE_CORE_CENTER = ECLIPSE_CORE_BOX / 2;

const GRID_VERTICALS = [46, 98, 146, 195, 244, 292, 344] as const;
const GRID_HORIZONTALS = [96, 180, 286, 392, 498, 585, 715, 756] as const;
const HORIZONTAL_RAIL_TICK_XS = [54, 98, 146, 244, 292, 336] as const;
const VERTICAL_RAIL_TICK_YS = [140, 224, 392, 560, 680] as const;
const REGISTRATION_CROSSES = [
  { key: 'rc-tl', cx: 36, cy: 46 },
  { key: 'rc-tr', cx: 354, cy: 46 },
  { key: 'rc-bl', cx: 36, cy: 798 },
  { key: 'rc-br', cx: 354, cy: 798 },
] as const;

interface HalftoneDot {
  key: string;
  cx: number;
  cy: number;
  r: number;
  opacity: number;
}

function buildTopRightHalftone(): readonly HalftoneDot[] {
  const dots: HalftoneDot[] = [];
  const cols = 8;
  const rows = 8;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const diag = col + (rows - 1 - row);
      if (diag < 6) continue;
      const t = (diag - 6) / (cols + rows - 8);
      dots.push({
        key: `htr-${row}-${col}`,
        cx: Number((260 + col * 11.4).toFixed(1)),
        cy: Number((78 + row * 10.8).toFixed(1)),
        r: Number((1.05 + t * 1.55).toFixed(2)),
        opacity: Number((0.18 + t * 0.14).toFixed(2)),
      });
    }
  }
  return dots;
}

function buildBottomLeftHalftone(): readonly HalftoneDot[] {
  const dots: HalftoneDot[] = [];
  const cols = 8;
  const rows = 8;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const diag = cols - 1 - col + row;
      if (diag < 6) continue;
      const t = (diag - 6) / (cols + rows - 8);
      dots.push({
        key: `hbl-${row}-${col}`,
        cx: Number((50 + col * 11.4).toFixed(1)),
        cy: Number((688 + row * 10.8).toFixed(1)),
        r: Number((1.05 + t * 1.55).toFixed(2)),
        opacity: Number((0.18 + t * 0.14).toFixed(2)),
      });
    }
  }
  return dots;
}

const TOP_RIGHT_HALFTONE = buildTopRightHalftone();
const BOTTOM_LEFT_HALFTONE = buildBottomLeftHalftone();

interface SunburstRay {
  index: number;
  points: string;
  fill: string;
  opacity: number;
  spine?: { x1: number; y1: number; x2: number; y2: number };
}

function buildSunburstRays(): readonly SunburstRay[] {
  const rays: SunburstRay[] = [];
  const baseR = 60;
  for (let i = 0; i < 36; i += 1) {
    const angleDeg = i * 10 - 90;
    const rad = (angleDeg * Math.PI) / 180;
    const isCardinal = i % 9 === 0;
    const isMajor = !isCardinal && i % 3 === 0;
    const isMedium = !isCardinal && !isMajor && i % 2 === 0;
    const isKleinSpark = i === 5 || i === 13 || i === 23 || i === 31;

    const outerR = isCardinal ? 156 : isMajor ? 136 : isMedium ? 114 : 96;
    const halfSpreadDeg = isCardinal
      ? 3.25
      : isMajor
        ? 2.45
        : isMedium
          ? 1.55
          : 1.15;
    const radL = ((angleDeg - halfSpreadDeg) * Math.PI) / 180;
    const radR = ((angleDeg + halfSpreadDeg) * Math.PI) / 180;

    const xL = ROTATING_CENTER + baseR * Math.cos(radL);
    const yL = ROTATING_CENTER + baseR * Math.sin(radL);
    const xTip = ROTATING_CENTER + outerR * Math.cos(rad);
    const yTip = ROTATING_CENTER + outerR * Math.sin(rad);
    const xR = ROTATING_CENTER + baseR * Math.cos(radR);
    const yR = ROTATING_CENTER + baseR * Math.sin(radR);

    const points = `${xL.toFixed(1)},${yL.toFixed(1)} ${xTip.toFixed(1)},${yTip.toFixed(1)} ${xR.toFixed(1)},${yR.toFixed(1)}`;
    const fill = isKleinSpark ? COLORS.klein : COLORS.ink;
    const opacity = isCardinal
      ? 0.96
      : isMajor
        ? 0.9
        : isKleinSpark
          ? 0.82
          : isMedium
            ? 0.78
            : 0.6;

    const spine = isCardinal
      ? {
          x1: Number((ROTATING_CENTER + 66 * Math.cos(rad)).toFixed(1)),
          y1: Number((ROTATING_CENTER + 66 * Math.sin(rad)).toFixed(1)),
          x2: Number((ROTATING_CENTER + 128 * Math.cos(rad)).toFixed(1)),
          y2: Number((ROTATING_CENTER + 128 * Math.sin(rad)).toFixed(1)),
        }
      : undefined;

    rays.push({ index: i, points, fill, opacity, spine });
  }
  return rays;
}

const SUNBURST_RAYS = buildSunburstRays();

function buildRotatedEllipsePath(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  angleDeg: number,
): string {
  const rad = (angleDeg * Math.PI) / 180;
  const dx = rx * Math.cos(rad);
  const dy = rx * Math.sin(rad);
  const x0 = (cx + dx).toFixed(2);
  const y0 = (cy + dy).toFixed(2);
  const x1 = (cx - dx).toFixed(2);
  const y1 = (cy - dy).toFixed(2);
  return `M ${x0} ${y0} A ${rx} ${ry} ${angleDeg} 1 0 ${x1} ${y1} A ${rx} ${ry} ${angleDeg} 1 0 ${x0} ${y0} Z`;
}

function pointOnRotatedEllipse(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  angleDeg: number,
  tDeg: number,
): { x: number; y: number } {
  const a = (angleDeg * Math.PI) / 180;
  const t = (tDeg * Math.PI) / 180;
  const lx = rx * Math.cos(t);
  const ly = ry * Math.sin(t);
  return {
    x: Number((cx + lx * Math.cos(a) - ly * Math.sin(a)).toFixed(2)),
    y: Number((cy + lx * Math.sin(a) + ly * Math.cos(a)).toFixed(2)),
  };
}

function diamondPoints(cx: number, cy: number, rx: number, ry: number): string {
  return `${cx},${cy - ry} ${cx + rx},${cy} ${cx},${cy + ry} ${cx - rx},${cy}`;
}

const ORBIT_A_PATH = buildRotatedEllipsePath(
  ROTATING_CENTER,
  ROTATING_CENTER,
  166,
  48,
  -24,
);
const ORBIT_A_INNER_PATH = buildRotatedEllipsePath(
  ROTATING_CENTER,
  ROTATING_CENTER,
  158,
  43,
  -24,
);
const ORBIT_B_PATH = buildRotatedEllipsePath(
  ROTATING_CENTER,
  ROTATING_CENTER,
  166,
  48,
  21,
);
const ORBIT_B_OUTER_PATH = buildRotatedEllipsePath(
  ROTATING_CENTER,
  ROTATING_CENTER,
  171,
  51,
  21,
);

const ORBIT_NODES = {
  kleinOrb: pointOnRotatedEllipse(
    ROTATING_CENTER,
    ROTATING_CENTER,
    166,
    48,
    -24,
    22,
  ),
  inkStar: pointOnRotatedEllipse(
    ROTATING_CENTER,
    ROTATING_CENTER,
    166,
    48,
    -24,
    202,
  ),
  ringOrb: pointOnRotatedEllipse(
    ROTATING_CENTER,
    ROTATING_CENTER,
    166,
    48,
    21,
    154,
  ),
  kleinStar: pointOnRotatedEllipse(
    ROTATING_CENTER,
    ROTATING_CENTER,
    166,
    48,
    21,
    334,
  ),
} as const;

interface CrownMoon {
  index: number;
  cx: number;
  cy: number;
  r: number;
  kind:
    | 'wax-crescent'
    | 'first-quarter'
    | 'wax-gibbous'
    | 'zenith-full'
    | 'wane-gibbous'
    | 'last-quarter'
    | 'wane-crescent';
}

const CROWN_RADIUS = 204;

function buildLunarCrown(): readonly CrownMoon[] {
  const specs: ReadonlyArray<{
    deg: number;
    r: number;
    kind: CrownMoon['kind'];
  }> = [
    { deg: -36, r: 5.2, kind: 'wax-crescent' },
    { deg: -24, r: 5.8, kind: 'first-quarter' },
    { deg: -12, r: 6.4, kind: 'wax-gibbous' },
    { deg: 0, r: 7.4, kind: 'zenith-full' },
    { deg: 12, r: 6.4, kind: 'wane-gibbous' },
    { deg: 24, r: 5.8, kind: 'last-quarter' },
    { deg: 36, r: 5.2, kind: 'wane-crescent' },
  ];

  return specs.map((spec, index) => {
    const rad = ((spec.deg - 90) * Math.PI) / 180;
    return {
      index,
      cx: Number((ECLIPSE_CX + CROWN_RADIUS * Math.cos(rad)).toFixed(2)),
      cy: Number((ECLIPSE_CY + CROWN_RADIUS * Math.sin(rad)).toFixed(2)),
      r: spec.r,
      kind: spec.kind,
    };
  });
}

const CROWN_MOONS = buildLunarCrown();

function buildCrownArcPath(radius: number, halfSpanDeg: number): string {
  const startRad = ((-halfSpanDeg - 90) * Math.PI) / 180;
  const endRad = ((halfSpanDeg - 90) * Math.PI) / 180;
  const x1 = (ECLIPSE_CX + radius * Math.cos(startRad)).toFixed(2);
  const y1 = (ECLIPSE_CY + radius * Math.sin(startRad)).toFixed(2);
  const x2 = (ECLIPSE_CX + radius * Math.cos(endRad)).toFixed(2);
  const y2 = (ECLIPSE_CY + radius * Math.sin(endRad)).toFixed(2);
  return `M ${x1} ${y1} A ${radius} ${radius} 0 0 1 ${x2} ${y2}`;
}

const CROWN_OUTER_ARC = buildCrownArcPath(CROWN_RADIUS, 42);
const CROWN_INNER_ARC = buildCrownArcPath(CROWN_RADIUS - 12, 31);

function renderCrownMoon(moon: CrownMoon) {
  const { cx, cy, r, kind } = moon;
  const topY = cy - r;
  const botY = cy + r;

  if (kind === 'zenith-full') {
    return (
      <G key={`cm-${moon.index}`}>
        <Circle
          cx={cx}
          cy={cy}
          r={r + 4}
          fill="none"
          stroke={COLORS.ink}
          strokeOpacity={0.5}
          strokeWidth={0.9}
        />
        <Circle
          cx={cx}
          cy={cy}
          r={r}
          fill={COLORS.klein}
          stroke={COLORS.ink}
          strokeWidth={1.15}
        />
        <Circle cx={cx} cy={cy} r={1.8} fill={COLORS.surface} />
      </G>
    );
  }

  if (kind === 'wax-gibbous' || kind === 'wane-gibbous') {
    const isLeft = kind === 'wax-gibbous';
    const outerSweep = isLeft ? 0 : 1;
    const innerSweep = isLeft ? 1 : 0;
    const crescentPath = `M ${cx} ${topY} A ${r} ${r} 0 0 ${outerSweep} ${cx} ${botY} A ${(r * 0.45).toFixed(2)} ${r} 0 0 ${innerSweep} ${cx} ${topY} Z`;
    return (
      <G key={`cm-${moon.index}`}>
        <Circle
          cx={cx}
          cy={cy}
          r={r}
          fill={COLORS.surface}
          stroke={COLORS.ink}
          strokeWidth={1.15}
        />
        <Path d={crescentPath} fill={COLORS.klein} />
        <Circle
          cx={cx}
          cy={cy}
          r={r}
          fill="none"
          stroke={COLORS.ink}
          strokeWidth={1.15}
        />
      </G>
    );
  }

  if (kind === 'first-quarter' || kind === 'last-quarter') {
    const sweep = kind === 'first-quarter' ? 0 : 1;
    const halfPath = `M ${cx} ${topY} A ${r} ${r} 0 0 ${sweep} ${cx} ${botY} Z`;
    return (
      <G key={`cm-${moon.index}`}>
        <Circle
          cx={cx}
          cy={cy}
          r={r}
          fill={COLORS.surface}
          stroke={COLORS.ink}
          strokeWidth={1.15}
        />
        <Path d={halfPath} fill={COLORS.ink} />
      </G>
    );
  }

  // Thin crescent (dark body with sharp luminous white sliver facing zenith)
  const isLeft = kind === 'wax-crescent';
  const outerSweep = isLeft ? 0 : 1;
  const innerSweep = isLeft ? 0 : 1;
  const shadowPath = `M ${cx} ${topY} A ${r} ${r} 0 0 ${outerSweep} ${cx} ${botY} A ${(r * 0.48).toFixed(2)} ${r} 0 0 ${innerSweep} ${cx} ${topY} Z`;
  return (
    <G key={`cm-${moon.index}`}>
      <Circle
        cx={cx}
        cy={cy}
        r={r}
        fill={COLORS.surface}
        stroke={COLORS.ink}
        strokeWidth={1.15}
      />
      <Path d={shadowPath} fill={COLORS.ink} />
      <Circle
        cx={cx}
        cy={cy}
        r={r}
        fill="none"
        stroke={COLORS.ink}
        strokeWidth={1.15}
      />
    </G>
  );
}

/**
 * Full-bleed pure-vector structural geometric drafting poster intro curtain.
 * Outer drafting frame + datum rails + concentric & orbital construction axes +
 * 7-moon zenith crown + 36 tapered sunburst rays + counter-rotating tilted Klein
 * Blue orbits + architectural eclipse core + full-width Klein Blue horizontal beam.
 * Pure GPU transforms & opacity only; rotating layers sit in strictly centered
 * square Animated.Views aligned to (195, 392) for zero rotational eccentricity.
 */
export function HorologicalIntroCurtain({
  visible,
  mode,
  forcedProgress = null,
  onDone,
}: HorologicalIntroCurtainProps) {
  const isForced =
    typeof forcedProgress === 'number' && Number.isFinite(forcedProgress);
  const clampedForced = isForced
    ? Math.max(0, Math.min(1, forcedProgress))
    : null;
  const reducedMotion = useReducedMotionPref();
  const effectiveMode: HorologyIntroMode = isForced
    ? mode
    : reducedMotion
      ? 'instant'
      : mode;

  const [viewport, setViewport] = useState({
    width: POSTER_W,
    height: POSTER_H,
  });
  const [progress] = useState(
    () => new Animated.Value(clampedForced ?? (effectiveMode === 'quick' ? 1 : 0)),
  );
  const [curtainOpacity] = useState(() => new Animated.Value(1));

  const animRef = useRef<Animated.CompositeAnimation | null>(null);
  const doneCalledRef = useRef(false);
  const dismissingRef = useRef(false);
  const onDoneRef = useRef(onDone);

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (width <= 0 || height <= 0) return;
    setViewport((prev) =>
      Math.abs(prev.width - width) > 0.5 || Math.abs(prev.height - height) > 0.5
        ? { width, height }
        : prev,
    );
  }, []);

  const finishOnce = useCallback(() => {
    if (doneCalledRef.current) return;
    doneCalledRef.current = true;
    onDoneRef.current();
  }, []);

  const triggerSkipFade = useCallback(() => {
    if (isForced || dismissingRef.current || doneCalledRef.current) return;
    dismissingRef.current = true;
    animRef.current?.stop();

    const fade = Animated.timing(curtainOpacity, {
      toValue: 0,
      duration: HOROLOGY_DURATION.introQuick,
      easing: HOROLOGY_EASE_IN,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    animRef.current = fade;
    fade.start(() => {
      finishOnce();
    });
  }, [curtainOpacity, finishOnce, isForced]);

  useEffect(() => {
    if (!visible && !isForced) {
      doneCalledRef.current = false;
      dismissingRef.current = false;
      return undefined;
    }

    animRef.current?.stop();

    if (clampedForced !== null) {
      doneCalledRef.current = false;
      dismissingRef.current = false;
      progress.setValue(clampedForced);
      curtainOpacity.setValue(1);
      return undefined;
    }

    if (effectiveMode === 'instant') {
      const timer = setTimeout(() => {
        finishOnce();
      }, 0);
      return () => clearTimeout(timer);
    }

    doneCalledRef.current = false;
    dismissingRef.current = false;
    curtainOpacity.setValue(1);

    let cancelled = false;
    const failsafeMs =
      effectiveMode === 'quick'
        ? HOROLOGY_DURATION.introQuick + 350
        : HOROLOGY_DURATION.introFull + 450;
    const failsafeTimer = setTimeout(() => {
      if (!cancelled) finishOnce();
    }, failsafeMs);

    if (effectiveMode === 'quick') {
      progress.setValue(1);
      const quickAnim = Animated.timing(curtainOpacity, {
        toValue: 0,
        duration: HOROLOGY_DURATION.introQuick,
        easing: HOROLOGY_EASE_IN,
        useNativeDriver: USE_NATIVE_DRIVER,
      });
      animRef.current = quickAnim;
      quickAnim.start(({ finished }) => {
        clearTimeout(failsafeTimer);
        if (!cancelled && finished) finishOnce();
      });
      return () => {
        cancelled = true;
        clearTimeout(failsafeTimer);
        quickAnim.stop();
      };
    }

    // Full architectural calibration choreography (840ms = 690ms calibration + 150ms fade-out)
    const calibrationDuration = Math.max(
      420,
      HOROLOGY_DURATION.introFull - HOROLOGY_DURATION.introQuick,
    );
    progress.setValue(0);

    const sequence = Animated.sequence([
      Animated.timing(progress, {
        toValue: 1,
        duration: calibrationDuration,
        easing: HOROLOGY_EASE_OUT,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(curtainOpacity, {
        toValue: 0,
        duration: HOROLOGY_DURATION.introQuick,
        easing: HOROLOGY_EASE_IN,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]);

    animRef.current = sequence;
    sequence.start(({ finished }) => {
      clearTimeout(failsafeTimer);
      if (!cancelled && finished) finishOnce();
    });

    return () => {
      cancelled = true;
      clearTimeout(failsafeTimer);
      sequence.stop();
    };
  }, [
    clampedForced,
    curtainOpacity,
    effectiveMode,
    finishOnce,
    isForced,
    progress,
    visible,
  ]);

  // Web Escape key immediate skip
  useEffect(() => {
    if (
      Platform.OS !== 'web' ||
      !visible ||
      isForced ||
      effectiveMode === 'instant' ||
      typeof window === 'undefined'
    ) {
      return undefined;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        triggerSkipFade();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [effectiveMode, isForced, triggerSkipFade, visible]);

  if (!isForced && (!visible || effectiveMode === 'instant')) {
    return null;
  }

  // Project 390x844 poster coordinates identically to preserveAspectRatio="xMidYMid slice"
  const sliceScale = Math.max(
    viewport.width / POSTER_W,
    viewport.height / POSTER_H,
  );
  const eclipseScreenX =
    viewport.width / 2 + (ECLIPSE_CX - POSTER_W / 2) * sliceScale;
  const eclipseScreenY =
    viewport.height / 2 + (ECLIPSE_CY - POSTER_H / 2) * sliceScale;

  const rotatingBoxPx = ROTATING_SIZE * sliceScale;
  const rotatingLeft = eclipseScreenX - rotatingBoxPx / 2;
  const rotatingTop = eclipseScreenY - rotatingBoxPx / 2;

  const coreBoxPx = ECLIPSE_CORE_BOX * sliceScale;
  const coreLeft = eclipseScreenX - coreBoxPx / 2;
  const coreTop = eclipseScreenY - coreBoxPx / 2;

  const beamWidthPx = POSTER_W * sliceScale;
  const beamLeft = eclipseScreenX - beamWidthPx / 2;
  const beamHeightPx = 18 * sliceScale;
  const beamTop = eclipseScreenY - beamHeightPx / 2;

  const pivotBoxPx = 24 * sliceScale;
  const pivotLeft = eclipseScreenX - pivotBoxPx / 2;
  const pivotTop = eclipseScreenY - pivotBoxPx / 2;

  const plinthTop = viewport.height / 2 + (586 - POSTER_H / 2) * sliceScale;
  const plinthWidth = Math.min(
    Math.max(220, viewport.width - 104 * sliceScale),
    280 * sliceScale,
  );

  // Deterministic keyframe choreography for 0.2 / 0.6 / 1.0 inspection:
  // 0.2 -> Doric temple frame emerging (0.68), sunburst -21deg, orbits +12deg, Klein beam emerging (scaleX 0.24), inscription hidden
  // 0.6 -> Temple locked (1.0), 7-moon crown settled (0.85), sunburst -9deg, orbits +5deg, beam sweeping (scaleX 0.74), inscription rising (0.64)
  // 1.0 -> All celestial axes locked at 0deg, beam full-bleed across columns (1.0), inscription & subtitle crisp (1.0)
  const frameOpacity = progress.interpolate({
    inputRange: [0, 0.2, 0.48, 1],
    outputRange: [0.22, 0.68, 1, 1],
    extrapolate: 'clamp',
  });

  const crownOpacity = progress.interpolate({
    inputRange: [0, 0.2, 0.6, 0.85, 1],
    outputRange: [0.05, 0.34, 0.86, 1, 1],
    extrapolate: 'clamp',
  });
  const crownTranslateY = progress.interpolate({
    inputRange: [0, 0.2, 0.6, 0.85, 1],
    outputRange: [10, 7, 2, 0, 0],
    extrapolate: 'clamp',
  });

  const sunburstOpacity = progress.interpolate({
    inputRange: [0, 0.2, 0.55, 1],
    outputRange: [0.25, 0.72, 0.96, 1],
    extrapolate: 'clamp',
  });
  const sunburstScale = progress.interpolate({
    inputRange: [0, 0.2, 0.6, 1],
    outputRange: [0.88, 0.92, 0.98, 1],
    extrapolate: 'clamp',
  });
  const sunburstRotate = progress.interpolate({
    inputRange: [0, 0.2, 0.6, 1],
    outputRange: ['-28deg', '-21deg', '-9deg', '0deg'],
    extrapolate: 'clamp',
  });

  const orbitOpacity = progress.interpolate({
    inputRange: [0, 0.2, 0.6, 1],
    outputRange: [0.18, 0.58, 0.92, 1],
    extrapolate: 'clamp',
  });
  const orbitScale = progress.interpolate({
    inputRange: [0, 0.2, 0.6, 1],
    outputRange: [0.92, 0.94, 0.99, 1],
    extrapolate: 'clamp',
  });
  const orbitRotate = progress.interpolate({
    inputRange: [0, 0.2, 0.6, 1],
    outputRange: ['16deg', '12deg', '5deg', '0deg'],
    extrapolate: 'clamp',
  });

  const coreOpacity = progress.interpolate({
    inputRange: [0, 0.2, 0.45, 1],
    outputRange: [0.4, 0.86, 1, 1],
    extrapolate: 'clamp',
  });
  const coreScale = progress.interpolate({
    inputRange: [0, 0.2, 0.55, 1],
    outputRange: [0.9, 0.94, 1, 1],
    extrapolate: 'clamp',
  });

  const beamOpacity = progress.interpolate({
    inputRange: [0, 0.14, 0.32, 1],
    outputRange: [0, 0.78, 1, 1],
    extrapolate: 'clamp',
  });
  const beamScaleX = progress.interpolate({
    inputRange: [0, 0.2, 0.6, 0.92, 1],
    outputRange: [0.01, 0.24, 0.74, 1, 1],
    extrapolate: 'clamp',
  });

  const titleOpacity = progress.interpolate({
    inputRange: [0, 0.34, 0.6, 0.88, 1],
    outputRange: [0, 0, 0.64, 1, 1],
    extrapolate: 'clamp',
  });
  const titleTranslateY = progress.interpolate({
    inputRange: [0, 0.34, 0.6, 0.88, 1],
    outputRange: [12, 12, 4.5, 0, 0],
    extrapolate: 'clamp',
  });

  return (
    <Animated.View
      testID="horological-intro-curtain"
      onLayout={handleLayout}
      style={[
        StyleSheet.absoluteFill,
        styles.curtainRoot,
        { opacity: curtainOpacity },
      ]}
    >
      {/* Layer 1: Full-bleed structural geometric drafting frame, datum rails, guide axes & halftone matrices */}
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { opacity: frameOpacity }]}
      >
        <Svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${POSTER_W} ${POSTER_H}`}
          preserveAspectRatio="xMidYMid slice"
          fill="none"
        >
          {/* Architectural elevation proportion grid */}
          {GRID_VERTICALS.map((x) => (
            <Line
              key={`gv-${x}`}
              x1={x}
              y1={0}
              x2={x}
              y2={POSTER_H}
              stroke={COLORS.ink}
              strokeOpacity={0.06}
              strokeWidth={0.75}
            />
          ))}
          {GRID_HORIZONTALS.map((y) => (
            <Line
              key={`gh-${y}`}
              x1={0}
              y1={y}
              x2={POSTER_W}
              y2={y}
              stroke={COLORS.ink}
              strokeOpacity={0.06}
              strokeWidth={0.75}
            />
          ))}

          {/* Restrained concentric guide circles & frame-to-orbit construction hairlines */}
          <Circle
            cx={ECLIPSE_CX}
            cy={ECLIPSE_CY}
            r={178}
            stroke={COLORS.ink}
            strokeOpacity={0.12}
            strokeWidth={0.8}
          />
          <Circle
            cx={ECLIPSE_CX}
            cy={ECLIPSE_CY}
            r={218}
            stroke={COLORS.ink}
            strokeOpacity={0.14}
            strokeWidth={0.8}
            strokeDasharray="2 6"
          />
          <Line
            x1={36}
            y1={224}
            x2={354}
            y2={560}
            stroke={COLORS.ink}
            strokeOpacity={0.1}
            strokeWidth={0.75}
          />
          <Line
            x1={354}
            y1={224}
            x2={36}
            y2={560}
            stroke={COLORS.ink}
            strokeOpacity={0.1}
            strokeWidth={0.75}
          />
          <Line
            x1={18}
            y1={470.8}
            x2={372}
            y2={313.2}
            stroke={COLORS.klein}
            strokeOpacity={0.16}
            strokeWidth={0.75}
          />
          <Line
            x1={18}
            y1={324.1}
            x2={372}
            y2={459.9}
            stroke={COLORS.klein}
            strokeOpacity={0.16}
            strokeWidth={0.75}
          />

          {/* Single slender Klein Blue vertical structural datum axis */}
          <Line
            x1={ECLIPSE_CX}
            y1={64}
            x2={ECLIPSE_CX}
            y2={780}
            stroke={COLORS.klein}
            strokeOpacity={0.42}
            strokeWidth={0.95}
          />
          <Line
            x1={ECLIPSE_CX - 6}
            y1={140}
            x2={ECLIPSE_CX + 6}
            y2={140}
            stroke={COLORS.klein}
            strokeOpacity={0.48}
            strokeWidth={0.85}
          />
          <Line
            x1={ECLIPSE_CX - 6}
            y1={562}
            x2={ECLIPSE_CX + 6}
            y2={562}
            stroke={COLORS.klein}
            strokeOpacity={0.48}
            strokeWidth={0.85}
          />

          {/* Asymmetric Klein Blue halftone dot-matrices tucked inside inner rail margins */}
          {TOP_RIGHT_HALFTONE.map((dot) => (
            <Circle
              key={dot.key}
              cx={dot.cx}
              cy={dot.cy}
              r={dot.r}
              fill={COLORS.klein}
              fillOpacity={dot.opacity}
            />
          ))}
          {BOTTOM_LEFT_HALFTONE.map((dot) => (
            <Circle
              key={dot.key}
              cx={dot.cx}
              cy={dot.cy}
              r={dot.r}
              fill={COLORS.klein}
              fillOpacity={dot.opacity}
            />
          ))}

          {/* Outer structural frame & recessed inner hairline frame */}
          <Rect
            x={18}
            y={28}
            width={354}
            height={788}
            stroke={COLORS.ink}
            strokeOpacity={0.72}
            strokeWidth={1.05}
          />
          <Rect
            x={24}
            y={34}
            width={342}
            height={776}
            stroke={COLORS.ink}
            strokeOpacity={0.2}
            strokeWidth={0.7}
          />

          {/* Sharp 14px L-shaped corner registration brackets */}
          <Path
            d="M 18 42 L 18 28 L 32 28"
            stroke={COLORS.ink}
            strokeWidth={1.8}
            strokeLinecap="square"
            strokeLinejoin="miter"
          />
          <Path
            d="M 358 28 L 372 28 L 372 42"
            stroke={COLORS.ink}
            strokeWidth={1.8}
            strokeLinecap="square"
            strokeLinejoin="miter"
          />
          <Path
            d="M 18 802 L 18 816 L 32 816"
            stroke={COLORS.ink}
            strokeWidth={1.8}
            strokeLinecap="square"
            strokeLinejoin="miter"
          />
          <Path
            d="M 358 816 L 372 816 L 372 802"
            stroke={COLORS.ink}
            strokeWidth={1.8}
            strokeLinecap="square"
            strokeLinejoin="miter"
          />

          {/* Minimal + corner registration marks */}
          {REGISTRATION_CROSSES.map((mark) => (
            <G key={mark.key}>
              <Line
                x1={mark.cx - 3.5}
                y1={mark.cy}
                x2={mark.cx + 3.5}
                y2={mark.cy}
                stroke={COLORS.ink}
                strokeOpacity={0.58}
                strokeWidth={0.9}
              />
              <Line
                x1={mark.cx}
                y1={mark.cy - 3.5}
                x2={mark.cx}
                y2={mark.cy + 3.5}
                stroke={COLORS.ink}
                strokeOpacity={0.58}
                strokeWidth={0.9}
              />
            </G>
          ))}

          {/* Top & bottom horizontal datum rails (y=64 & y=780, x=18..372) */}
          <Line
            x1={18}
            y1={64}
            x2={372}
            y2={64}
            stroke={COLORS.ink}
            strokeOpacity={0.72}
            strokeWidth={1}
          />
          <Line
            x1={24}
            y1={68}
            x2={366}
            y2={68}
            stroke={COLORS.ink}
            strokeOpacity={0.28}
            strokeWidth={0.65}
          />
          <Line
            x1={18}
            y1={780}
            x2={372}
            y2={780}
            stroke={COLORS.ink}
            strokeOpacity={0.72}
            strokeWidth={1}
          />
          <Line
            x1={24}
            y1={776}
            x2={366}
            y2={776}
            stroke={COLORS.ink}
            strokeOpacity={0.28}
            strokeWidth={0.65}
          />

          {/* Horizontal rail vertical graduation ticks */}
          {HORIZONTAL_RAIL_TICK_XS.map((tx) => (
            <G key={`hrt-${tx}`}>
              <Line
                x1={tx}
                y1={60.5}
                x2={tx}
                y2={67.5}
                stroke={COLORS.ink}
                strokeOpacity={0.48}
                strokeWidth={0.85}
              />
              <Line
                x1={tx}
                y1={776.5}
                x2={tx}
                y2={783.5}
                stroke={COLORS.ink}
                strokeOpacity={0.48}
                strokeWidth={0.85}
              />
            </G>
          ))}

          {/* Centered Klein Blue structural anchor bars at (195, 64) & (195, 780) */}
          <Rect
            x={186}
            y={62.25}
            width={18}
            height={3.5}
            fill={COLORS.klein}
          />
          <Rect
            x={186}
            y={778.25}
            width={18}
            height={3.5}
            fill={COLORS.klein}
          />

          {/* Left & right vertical guide rails (x=36 & x=354, y=64..780) */}
          <Line
            x1={36}
            y1={64}
            x2={36}
            y2={780}
            stroke={COLORS.ink}
            strokeOpacity={0.32}
            strokeWidth={0.85}
          />
          <Line
            x1={354}
            y1={64}
            x2={354}
            y2={780}
            stroke={COLORS.ink}
            strokeOpacity={0.32}
            strokeWidth={0.85}
          />

          {/* Vertical rail horizontal elevation ticks */}
          {VERTICAL_RAIL_TICK_YS.map((ty) => (
            <G key={`vrt-${ty}`}>
              <Line
                x1={32}
                y1={ty}
                x2={40}
                y2={ty}
                stroke={COLORS.ink}
                strokeOpacity={0.48}
                strokeWidth={0.85}
              />
              <Line
                x1={350}
                y1={ty}
                x2={358}
                y2={ty}
                stroke={COLORS.ink}
                strokeOpacity={0.48}
                strokeWidth={0.85}
              />
            </G>
          ))}

          {/* Asymmetric 2px Klein Blue vertical structural accent segments */}
          <Line
            x1={36}
            y1={64}
            x2={36}
            y2={152}
            stroke={COLORS.klein}
            strokeWidth={2}
          />
          <Line
            x1={354}
            y1={692}
            x2={354}
            y2={780}
            stroke={COLORS.klein}
            strokeWidth={2}
          />
        </Svg>
      </Animated.View>

      {/* Layer 2A: Arched 7-moon zenith crown (y ≈ 180..228) */}
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            opacity: crownOpacity,
            transform: [{ translateY: crownTranslateY }],
          },
        ]}
      >
        <Svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${POSTER_W} ${POSTER_H}`}
          preserveAspectRatio="xMidYMid slice"
          fill="none"
        >
          <Path
            d={CROWN_OUTER_ARC}
            stroke={COLORS.ink}
            strokeOpacity={0.3}
            strokeWidth={0.9}
          />
          <Path
            d={CROWN_INNER_ARC}
            stroke={COLORS.ink}
            strokeOpacity={0.16}
            strokeWidth={0.75}
          />
          {CROWN_MOONS.map(renderCrownMoon)}
        </Svg>
      </Animated.View>

      {/* Layer 2B: 36 sharp tapered sunburst rays in strictly centered 390x390 Animated.View (-28deg -> 0deg) */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.centeredAbsoluteBox,
          {
            left: rotatingLeft,
            top: rotatingTop,
            width: rotatingBoxPx,
            height: rotatingBoxPx,
            opacity: sunburstOpacity,
            transform: [
              { scale: sunburstScale },
              { rotate: sunburstRotate },
            ],
          },
        ]}
      >
        <Svg
          width={rotatingBoxPx}
          height={rotatingBoxPx}
          viewBox={`0 0 ${ROTATING_SIZE} ${ROTATING_SIZE}`}
          fill="none"
        >
          <Circle
            cx={ROTATING_CENTER}
            cy={ROTATING_CENTER}
            r={142}
            stroke={COLORS.ink}
            strokeOpacity={0.14}
            strokeWidth={0.8}
          />
          {SUNBURST_RAYS.map((ray) => (
            <G key={`ray-${ray.index}`}>
              <Polygon
                points={ray.points}
                fill={ray.fill}
                fillOpacity={ray.opacity}
              />
              {ray.spine ? (
                <Line
                  x1={ray.spine.x1}
                  y1={ray.spine.y1}
                  x2={ray.spine.x2}
                  y2={ray.spine.y2}
                  stroke={COLORS.surface}
                  strokeOpacity={0.72}
                  strokeWidth={0.75}
                />
              ) : null}
            </G>
          ))}
        </Svg>
      </Animated.View>

      {/* Layer 2C: Two large tilted Klein Blue elliptical orbits in strictly centered 390x390 Animated.View (+16deg -> 0deg) */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.centeredAbsoluteBox,
          {
            left: rotatingLeft,
            top: rotatingTop,
            width: rotatingBoxPx,
            height: rotatingBoxPx,
            opacity: orbitOpacity,
            transform: [{ scale: orbitScale }, { rotate: orbitRotate }],
          },
        ]}
      >
        <Svg
          width={rotatingBoxPx}
          height={rotatingBoxPx}
          viewBox={`0 0 ${ROTATING_SIZE} ${ROTATING_SIZE}`}
          fill="none"
        >
          <Path
            d={ORBIT_A_INNER_PATH}
            stroke={COLORS.klein}
            strokeOpacity={0.28}
            strokeWidth={0.8}
          />
          <Path
            d={ORBIT_A_PATH}
            stroke={COLORS.klein}
            strokeWidth={1.7}
          />
          <Path
            d={ORBIT_B_OUTER_PATH}
            stroke={COLORS.ink}
            strokeOpacity={0.22}
            strokeWidth={0.8}
          />
          <Path
            d={ORBIT_B_PATH}
            stroke={COLORS.klein}
            strokeOpacity={0.92}
            strokeWidth={1.55}
          />

          {/* Orbital planetary & star nodes */}
          <Circle
            cx={ORBIT_NODES.kleinOrb.x}
            cy={ORBIT_NODES.kleinOrb.y}
            r={7}
            fill="none"
            stroke={COLORS.klein}
            strokeOpacity={0.5}
            strokeWidth={0.9}
          />
          <Circle
            cx={ORBIT_NODES.kleinOrb.x}
            cy={ORBIT_NODES.kleinOrb.y}
            r={3.8}
            fill={COLORS.klein}
          />
          <Polygon
            points={diamondPoints(
              ORBIT_NODES.inkStar.x,
              ORBIT_NODES.inkStar.y,
              5.5,
              5.5,
            )}
            fill={COLORS.ink}
            stroke={COLORS.surface}
            strokeWidth={0.75}
          />
          <Circle
            cx={ORBIT_NODES.ringOrb.x}
            cy={ORBIT_NODES.ringOrb.y}
            r={4.5}
            fill={COLORS.surface}
            stroke={COLORS.ink}
            strokeWidth={1.3}
          />
          <Circle
            cx={ORBIT_NODES.ringOrb.x}
            cy={ORBIT_NODES.ringOrb.y}
            r={1.7}
            fill={COLORS.klein}
          />
          <Polygon
            points={diamondPoints(
              ORBIT_NODES.kleinStar.x,
              ORBIT_NODES.kleinStar.y,
              5.8,
              5.8,
            )}
            fill={COLORS.klein}
            stroke={COLORS.ink}
            strokeWidth={0.85}
          />
        </Svg>
      </Animated.View>

      {/* Layer 2D: Black & white architectural eclipse core (r=62 @ (195, 392)) */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.centeredAbsoluteBox,
          {
            left: coreLeft,
            top: coreTop,
            width: coreBoxPx,
            height: coreBoxPx,
            opacity: coreOpacity,
            transform: [{ scale: coreScale }],
          },
        ]}
      >
        <Svg
          width={coreBoxPx}
          height={coreBoxPx}
          viewBox={`0 0 ${ECLIPSE_CORE_BOX} ${ECLIPSE_CORE_BOX}`}
          fill="none"
        >
          {/* Outer architectural auxiliary ring */}
          <Circle
            cx={ECLIPSE_CORE_CENTER}
            cy={ECLIPSE_CORE_CENTER}
            r={68}
            stroke={COLORS.ink}
            strokeOpacity={0.3}
            strokeWidth={0.85}
          />
          {/* Pure white marble disc */}
          <Circle
            cx={ECLIPSE_CORE_CENTER}
            cy={ECLIPSE_CORE_CENTER}
            r={62}
            fill={COLORS.surface}
            stroke={COLORS.ink}
            strokeWidth={1.85}
          />
          {/* Sharp charcoal crescent eclipse occultation */}
          <Path
            d="M 80 18 A 62 62 0 0 1 80 142 A 34 62 0 0 1 80 18 Z"
            fill={COLORS.ink}
          />
          {/* Fine concentric interior rings */}
          <Path
            d="M 80 28 A 52 52 0 0 1 80 132"
            stroke={COLORS.surface}
            strokeOpacity={0.22}
            strokeWidth={0.85}
          />
          <Circle
            cx={ECLIPSE_CORE_CENTER}
            cy={ECLIPSE_CORE_CENTER}
            r={22}
            stroke={COLORS.surface}
            strokeOpacity={0.38}
            strokeWidth={0.85}
          />
          {/* Crisp perimeter stroke re-lock */}
          <Circle
            cx={ECLIPSE_CORE_CENTER}
            cy={ECLIPSE_CORE_CENTER}
            r={62}
            fill="none"
            stroke={COLORS.ink}
            strokeWidth={1.85}
          />
        </Svg>
      </Animated.View>

      {/* Layer 2E: Full-width Klein Blue horizontal datum beam (y=392, scaleX: 0.01 -> 1) */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.centeredAbsoluteBox,
          {
            left: beamLeft,
            top: beamTop,
            width: beamWidthPx,
            height: beamHeightPx,
            opacity: beamOpacity,
            transform: [{ scaleX: beamScaleX }],
          },
        ]}
      >
        <Svg
          width="100%"
          height="100%"
          viewBox="0 0 390 18"
          preserveAspectRatio="none"
          fill="none"
        >
          {/* Flanking charcoal technical hairlines */}
          <Line
            x1={0}
            y1={5.2}
            x2={390}
            y2={5.2}
            stroke={COLORS.ink}
            strokeOpacity={0.82}
            strokeWidth={0.85}
          />
          <Line
            x1={0}
            y1={12.8}
            x2={390}
            y2={12.8}
            stroke={COLORS.ink}
            strokeOpacity={0.82}
            strokeWidth={0.85}
          />
          {/* Primary 4.5px Klein Blue horizontal ribbon piercing columns */}
          <Rect
            x={0}
            y={6.75}
            width={390}
            height={4.5}
            fill={COLORS.klein}
          />
          <Line
            x1={0}
            y1={9}
            x2={390}
            y2={9}
            stroke={COLORS.surface}
            strokeOpacity={0.5}
            strokeWidth={0.65}
          />
          {/* Sharp diamond flares at eclipse perimeter (x=133 & x=257) */}
          <Polygon
            points="116,9 133,2.5 144,9 133,15.5"
            fill={COLORS.klein}
            stroke={COLORS.ink}
            strokeWidth={0.9}
          />
          <Polygon
            points="246,9 257,2.5 274,9 257,15.5"
            fill={COLORS.klein}
            stroke={COLORS.ink}
            strokeWidth={0.9}
          />
          {/* Column-crossing register diamonds (x=46 & x=344) */}
          <Polygon
            points="41,9 46,5.2 51,9 46,12.8"
            fill={COLORS.klein}
            stroke={COLORS.ink}
            strokeWidth={0.8}
          />
          <Polygon
            points="339,9 344,5.2 349,9 344,12.8"
            fill={COLORS.klein}
            stroke={COLORS.ink}
            strokeWidth={0.8}
          />
        </Svg>
      </Animated.View>

      {/* Layer 2F: Central Klein Blue precision crosshair pivot at (195, 392) */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.centeredAbsoluteBox,
          {
            left: pivotLeft,
            top: pivotTop,
            width: pivotBoxPx,
            height: pivotBoxPx,
            opacity: coreOpacity,
            transform: [{ scale: coreScale }],
          },
        ]}
      >
        <Svg
          width={pivotBoxPx}
          height={pivotBoxPx}
          viewBox="0 0 24 24"
          fill="none"
        >
          <Line
            x1={12}
            y1={1}
            x2={12}
            y2={4.5}
            stroke={COLORS.surface}
            strokeWidth={1.1}
          />
          <Line
            x1={12}
            y1={19.5}
            x2={12}
            y2={23}
            stroke={COLORS.surface}
            strokeWidth={1.1}
          />
          <Circle
            cx={12}
            cy={12}
            r={7.2}
            fill={COLORS.surface}
            stroke={COLORS.ink}
            strokeWidth={1.4}
          />
          <Circle cx={12} cy={12} r={3.6} fill={COLORS.klein} />
        </Svg>
      </Animated.View>

      {/* Layer 3: Bottom inscription stone plinth (y ≈ 585..715, opacity + translateY: 12 -> 0) */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.inscriptionPlinth,
          {
            top: plinthTop,
            width: plinthWidth,
            opacity: titleOpacity,
            transform: [{ translateY: titleTranslateY }],
          },
        ]}
      >
        {/* Upper double cornice line & Klein Blue diamond keystone */}
        <Svg
          width="100%"
          height={14}
          viewBox="0 0 264 14"
          preserveAspectRatio="xMidYMid meet"
          fill="none"
        >
          <Line
            x1={14}
            y1={5}
            x2={122}
            y2={5}
            stroke={COLORS.ink}
            strokeWidth={1.1}
          />
          <Line
            x1={142}
            y1={5}
            x2={250}
            y2={5}
            stroke={COLORS.ink}
            strokeWidth={1.1}
          />
          <Line
            x1={32}
            y1={9}
            x2={122}
            y2={9}
            stroke={COLORS.ink}
            strokeOpacity={0.58}
            strokeWidth={0.8}
          />
          <Line
            x1={142}
            y1={9}
            x2={232}
            y2={9}
            stroke={COLORS.ink}
            strokeOpacity={0.58}
            strokeWidth={0.8}
          />
          <Polygon
            points="132,1.5 137.5,7 132,12.5 126.5,7"
            fill={COLORS.klein}
            stroke={COLORS.ink}
            strokeWidth={0.9}
          />
        </Svg>

        <Text style={styles.titleText}>说书人手札</Text>

        {/* Lower double cornice line & Klein Blue diamond keystone */}
        <Svg
          width="100%"
          height={14}
          viewBox="0 0 264 14"
          preserveAspectRatio="xMidYMid meet"
          fill="none"
        >
          <Line
            x1={32}
            y1={5}
            x2={122}
            y2={5}
            stroke={COLORS.ink}
            strokeOpacity={0.58}
            strokeWidth={0.8}
          />
          <Line
            x1={142}
            y1={5}
            x2={232}
            y2={5}
            stroke={COLORS.ink}
            strokeOpacity={0.58}
            strokeWidth={0.8}
          />
          <Line
            x1={14}
            y1={9}
            x2={122}
            y2={9}
            stroke={COLORS.ink}
            strokeWidth={1.1}
          />
          <Line
            x1={142}
            y1={9}
            x2={250}
            y2={9}
            stroke={COLORS.ink}
            strokeWidth={1.1}
          />
          <Polygon
            points="132,1.5 137.5,7 132,12.5 126.5,7"
            fill={COLORS.klein}
            stroke={COLORS.ink}
            strokeWidth={0.9}
          />
        </Svg>

        <Text style={styles.subtitleText}>血染钟楼离线魔典</Text>
      </Animated.View>

      {/* Fullscreen interactive hit layer for immediate tap-to-skip */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="跳过开场校准动画"
        onPress={triggerSkipFade}
        style={StyleSheet.absoluteFill}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  curtainRoot: {
    backgroundColor: COLORS.canvas,
    overflow: 'hidden',
    zIndex: 9999,
  },
  centeredAbsoluteBox: {
    position: 'absolute',
  },
  inscriptionPlinth: {
    position: 'absolute',
    alignSelf: 'center',
    alignItems: 'center',
    minHeight: 112,
  },
  titleText: {
    marginTop: 10,
    marginBottom: 10,
    fontFamily: FONTS.display,
    fontSize: 28,
    lineHeight: 38,
    fontWeight: '600',
    fontStyle: 'normal',
    letterSpacing: 8,
    paddingLeft: 8,
    color: COLORS.ink,
    textAlign: 'center',
  },
  subtitleText: {
    marginTop: 10,
    fontFamily: FONTS.body,
    fontSize: 11,
    lineHeight: 16,
    fontWeight: '500',
    fontStyle: 'normal',
    letterSpacing: 1.2,
    paddingLeft: 1.2,
    color: COLORS.inkSecondary,
    textAlign: 'center',
  },
});
