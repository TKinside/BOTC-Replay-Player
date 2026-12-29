import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Svg, { Circle, Line, Path, Polygon } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BookOpen, Compass, Plus, Trophy, User } from 'lucide-react-native';
import type { FactionId } from '../core/sharedEngine';
import {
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

const ROLE_DISC_MARBLE = require('../../assets/role-disc-marble.webp');
const OVERRIDE_DISC_KLEIN = require('../../assets/override-disc-klein.webp');

/* -------------------------------------------------------------------------- */
/* 1. CelestialBackdrop                                                       */
/* -------------------------------------------------------------------------- */

export interface CelestialBackdropProps {
  tone?: 'light' | 'dial';
  style?: StyleProp<ViewStyle>;
  opacity?: number;
}

const BACKDROP_CX = 195;
const BACKDROP_CY = 892;

interface BackdropTick {
  angle: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  major: boolean;
}

const BACKDROP_TICKS: readonly BackdropTick[] = Array.from(
  { length: 25 },
  (_, idx) => {
    const angle = -138 + idx * 4;
    const rad = (angle * Math.PI) / 180;
    const major = idx % 4 === 0;
    const outerR = 340;
    const innerR = major ? 324 : 332;
    return {
      angle,
      x1: BACKDROP_CX + innerR * Math.cos(rad),
      y1: BACKDROP_CY + innerR * Math.sin(rad),
      x2: BACKDROP_CX + outerR * Math.cos(rad),
      y2: BACKDROP_CY + outerR * Math.sin(rad),
      major,
    };
  },
);

interface HalftoneDot {
  key: string;
  cx: number;
  cy: number;
  r: number;
}

const TOP_RIGHT_HALFTONE: readonly HalftoneDot[] = Array.from(
  { length: 20 },
  (_, idx) => {
    const col = idx % 5;
    const row = Math.floor(idx / 5);
    return {
      key: `tr-${row}-${col}`,
      cx: 312 + col * 14,
      cy: 56 + row * 14,
      r: col >= 2 && row <= 1 ? 1.85 : 1.35,
    };
  },
);

const BOTTOM_LEFT_HALFTONE: readonly HalftoneDot[] = Array.from(
  { length: 16 },
  (_, idx) => {
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    return {
      key: `bl-${row}-${col}`,
      cx: 24 + col * 14,
      cy: 742 + row * 14,
      r: col <= 1 && row >= 2 ? 1.85 : 1.35,
    };
  },
);

const LEFT_FLUTES = [12, 19, 26] as const;
const RIGHT_FLUTES = [364, 371, 378] as const;

/**
 * Minimalist Greco-architectural elevation drafting watermark.
 * Strictly pointerEvents="none" with opacity clamped <= 0.055.
 * Features flanking Doric vertical flute hairlines, lower eccentric orbital arcs,
 * and two restrained Klein Blue halftone corner dot matrices.
 */
export function CelestialBackdrop({
  style,
  opacity,
}: CelestialBackdropProps) {
  const safeOpacity = Math.min(Math.max(opacity ?? 0.048, 0), 0.055);

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, styles.backdropRoot, style]}
    >
      <Svg
        width="100%"
        height="100%"
        viewBox="0 0 390 844"
        preserveAspectRatio="xMidYMax slice"
        opacity={safeOpacity}
      >
        {/* Flanking Doric vertical column flute lines */}
        {LEFT_FLUTES.map((x) => (
          <Line
            key={`lf-${x}`}
            x1={x}
            y1={28}
            x2={x}
            y2={816}
            stroke={COLORS.ink}
            strokeWidth={0.85}
          />
        ))}
        {RIGHT_FLUTES.map((x) => (
          <Line
            key={`rf-${x}`}
            x1={x}
            y1={28}
            x2={x}
            y2={816}
            stroke={COLORS.ink}
            strokeWidth={0.85}
          />
        ))}

        {/* Restrained entablature top & plinth baseline hairlines */}
        <Line
          x1={8}
          y1={28}
          x2={382}
          y2={28}
          stroke={COLORS.ink}
          strokeWidth={0.85}
        />
        <Line
          x1={8}
          y1={816}
          x2={382}
          y2={816}
          stroke={COLORS.ink}
          strokeWidth={0.85}
        />

        {/* Lower eccentric concentric surveying orbital arcs */}
        <Circle
          cx={BACKDROP_CX}
          cy={BACKDROP_CY}
          r={340}
          stroke={COLORS.ink}
          strokeWidth={0.95}
          fill="none"
        />
        <Circle
          cx={BACKDROP_CX}
          cy={BACKDROP_CY}
          r={314}
          stroke={COLORS.ink}
          strokeWidth={0.75}
          fill="none"
        />
        <Circle
          cx={BACKDROP_CX}
          cy={BACKDROP_CY}
          r={274}
          stroke={COLORS.ink}
          strokeWidth={0.65}
          strokeDasharray="2 8"
          fill="none"
        />
        {BACKDROP_TICKS.map((tick) => (
          <Line
            key={tick.angle}
            x1={tick.x1}
            y1={tick.y1}
            x2={tick.x2}
            y2={tick.y2}
            stroke={COLORS.ink}
            strokeWidth={tick.major ? 1.15 : 0.7}
          />
        ))}

        {/* Two restrained Klein Blue architectural halftone corner matrices */}
        {TOP_RIGHT_HALFTONE.map((dot) => (
          <Circle
            key={dot.key}
            cx={dot.cx}
            cy={dot.cy}
            r={dot.r}
            fill={COLORS.klein}
          />
        ))}
        {BOTTOM_LEFT_HALFTONE.map((dot) => (
          <Circle
            key={dot.key}
            cx={dot.cx}
            cy={dot.cy}
            r={dot.r}
            fill={COLORS.klein}
          />
        ))}
      </Svg>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. ClocktowerCrestIcon                                                     */
/* -------------------------------------------------------------------------- */

export interface ClocktowerCrestIconProps {
  size?: number;
  color?: string;
  accentColor?: string;
}

/** Minimalist Greek pediment + solar-lunar crosshair emblem with Klein Blue datum line. */
export function ClocktowerCrestIcon({
  size = 24,
  color = COLORS.ink,
  accentColor = COLORS.klein,
}: ClocktowerCrestIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 28 28" fill="none">
      {/* Classical triangular pediment */}
      <Polygon
        points="4,10 14,3.2 24,10"
        stroke={color}
        strokeWidth={1.4}
        strokeLinejoin="miter"
      />
      {/* Entablature baseline */}
      <Line
        x1={3}
        y1={10}
        x2={25}
        y2={10}
        stroke={color}
        strokeWidth={1.4}
      />
      {/* Solar-lunar calibration ring */}
      <Circle
        cx={14}
        cy={18.5}
        r={6.2}
        stroke={color}
        strokeWidth={1.35}
      />
      {/* Vertical meridian axis */}
      <Line
        x1={14}
        y1={10.5}
        x2={14}
        y2={26}
        stroke={color}
        strokeWidth={1.15}
      />
      {/* Klein Blue horizontal calibration datum */}
      <Line
        x1={4}
        y1={18.5}
        x2={24}
        y2={18.5}
        stroke={accentColor}
        strokeWidth={1.45}
      />
      {/* Center solar pivot */}
      <Circle cx={14} cy={18.5} r={1.6} fill={color} />
    </Svg>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. LunarPhaseStrip                                                         */
/* -------------------------------------------------------------------------- */

export interface LunarPhaseStripProps {
  size?: number;
  activeIndex?: number;
  color?: string;
  activeColor?: string;
  gap?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const LUNAR_PHASES = [0, 1, 2, 3, 4] as const;

/**
 * 5 minimalist geometric lunar phases:
 * 0 new moon (hollow ring), 1 crescent, 2 half moon, 3 gibbous, 4 full moon (solid).
 */
export function LunarPhaseStrip({
  size = 10,
  activeIndex,
  color = COLORS.ink,
  activeColor = COLORS.klein,
  gap = 6,
  style,
  testID,
}: LunarPhaseStripProps) {
  return (
    <View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.lunarStripRow, { gap }, style]}
    >
      {LUNAR_PHASES.map((phase) => {
        const strokeColor =
          activeIndex === phase ? activeColor : color;
        return (
          <Svg
            key={phase}
            width={size}
            height={size}
            viewBox="0 0 12 12"
            fill="none"
          >
            {phase === 0 ? (
              <Circle
                cx={6}
                cy={6}
                r={4.5}
                stroke={strokeColor}
                strokeWidth={1.2}
              />
            ) : null}
            {phase === 1 ? (
              <>
                <Circle
                  cx={6}
                  cy={6}
                  r={4.5}
                  stroke={strokeColor}
                  strokeWidth={1.1}
                />
                <Path
                  d="M 6 1.5 A 4.5 4.5 0 0 1 6 10.5 A 2.6 4.5 0 0 0 6 1.5 Z"
                  fill={strokeColor}
                />
              </>
            ) : null}
            {phase === 2 ? (
              <>
                <Circle
                  cx={6}
                  cy={6}
                  r={4.5}
                  stroke={strokeColor}
                  strokeWidth={1.1}
                />
                <Path
                  d="M 6 1.5 A 4.5 4.5 0 0 1 6 10.5 Z"
                  fill={strokeColor}
                />
              </>
            ) : null}
            {phase === 3 ? (
              <>
                <Circle
                  cx={6}
                  cy={6}
                  r={4.5}
                  stroke={strokeColor}
                  strokeWidth={1.1}
                />
                <Path
                  d="M 6 1.5 A 4.5 4.5 0 1 1 6 10.5 A 2.1 4.5 0 0 1 6 1.5 Z"
                  fill={strokeColor}
                />
              </>
            ) : null}
            {phase === 4 ? (
              <Circle cx={6} cy={6} r={4.6} fill={strokeColor} />
            ) : null}
          </Svg>
        );
      })}
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* 4. SectionHeader                                                           */
/* -------------------------------------------------------------------------- */

export interface SectionHeaderProps {
  title: string;
  meta?: string;
  right?: React.ReactNode;
  accentColor?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Architectural entablature & triglyph section header:
 * 3 vertical Doric 2x12px bars + serif/editorial title + 1px charcoal baseline.
 */
export function SectionHeader({
  title,
  meta,
  right,
  accentColor = COLORS.klein,
  style,
  testID,
}: SectionHeaderProps) {
  return (
    <View testID={testID} style={[styles.sectionHeaderRoot, style]}>
      <View style={styles.sectionHeaderLeft}>
        <View style={styles.triglyphGroup} pointerEvents="none">
          <View style={[styles.triglyphBar, { backgroundColor: accentColor }]} />
          <View style={[styles.triglyphBar, { backgroundColor: accentColor }]} />
          <View style={[styles.triglyphBar, { backgroundColor: accentColor }]} />
        </View>
        <Text numberOfLines={1} style={styles.sectionHeaderTitle}>
          {title}
        </Text>
      </View>
      <View style={styles.sectionHeaderRight}>
        {meta ? (
          <Text numberOfLines={1} style={styles.sectionHeaderMeta}>
            {meta}
          </Text>
        ) : null}
        {right ?? null}
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* 5. TarotCard                                                               */
/* -------------------------------------------------------------------------- */

export type TarotCardVariant = 'featured' | 'folio' | 'inset';

export interface TarotCardProps {
  variant?: TarotCardVariant;
  accentBar?: boolean | 'klein' | 'ink' | 'crimson';
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  children: React.ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  testID?: string;
}

/**
 * Crisp 0-2px white marble elevation block.
 * Single structural hairline/charcoal frame, optional 2px Klein Blue datum bar,
 * zero soft shadows and zero nested double borders.
 */
export function TarotCard({
  variant = 'folio',
  accentBar,
  style,
  contentStyle,
  children,
  onPress,
  accessibilityLabel,
  testID,
}: TarotCardProps) {
  const isFeatured = variant === 'featured';
  const isInset = variant === 'inset';

  const cardSurfaceStyle: ViewStyle = isFeatured
    ? styles.cardFeatured
    : isInset
      ? styles.cardInset
      : styles.cardFolio;

  const resolvedAccentBar =
    accentBar === undefined ? (isFeatured ? 'klein' : false) : accentBar;
  const accentColor =
    resolvedAccentBar === 'crimson'
      ? COLORS.crimson
      : resolvedAccentBar === 'ink'
        ? COLORS.ink
        : resolvedAccentBar
          ? COLORS.klein
          : null;

  const innerContent = (
    <View style={[styles.cardBase, cardSurfaceStyle, style]}>
      {accentColor ? (
        <View
          pointerEvents="none"
          style={[styles.cardAccentBar, { backgroundColor: accentColor }]}
        />
      ) : null}
      <View style={[styles.cardContent, contentStyle]}>{children}</View>
    </View>
  );

  if (!onPress) {
    return (
      <View testID={testID} accessibilityLabel={accessibilityLabel}>
        {innerContent}
      </View>
    );
  }

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [pressed ? styles.cardPressed : null]}
    >
      {innerContent}
    </Pressable>
  );
}

/* -------------------------------------------------------------------------- */
/* 6. WaxSealButton / CrimsonPillButton / GhostActionButton                   */
/* -------------------------------------------------------------------------- */

export type WaxSealButtonVariant =
  | 'klein'
  | 'ink'
  | 'crimson'
  | 'danger'
  | 'gold'
  | 'ghost';

export interface WaxSealButtonProps {
  label: string;
  onPress?: () => void;
  variant?: WaxSealButtonVariant;
  destructive?: boolean;
  size?: 'md' | 'sm';
  icon?: React.ReactNode;
  disabled?: boolean;
  fullWidth?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Architectural sharp-corner action block (>=44px hit target, interruptible 0.97 press scale).
 * Routine primary actions default to Klein Blue (#1434EA); crimson (#C81D2B) is reserved for
 * explicit destructive/execution/demon states via variant="danger" or destructive={true}.
 */
export function WaxSealButton({
  label,
  onPress,
  variant = 'klein',
  destructive = false,
  size = 'md',
  icon,
  disabled = false,
  fullWidth = false,
  style,
  testID,
}: WaxSealButtonProps) {
  const reducedMotion = useReducedMotionPref();
  const [pressScale] = useState(() => new Animated.Value(1));
  const springRef = useRef<Animated.CompositeAnimation | null>(null);

  const animateScale = (toValue: number) => {
    springRef.current?.stop();
    if (reducedMotion) {
      pressScale.setValue(toValue);
      return;
    }
    const anim = Animated.spring(pressScale, {
      toValue,
      ...HOROLOGY_SPRINGS.snappy,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    springRef.current = anim;
    anim.start();
  };

  useEffect(
    () => () => {
      springRef.current?.stop();
    },
    [],
  );

  const handlePress = () => {
    if (disabled) return;
    if (Platform.OS !== 'web') {
      void import('expo-haptics')
        .then((haptics) => haptics.selectionAsync())
        .catch(() => {});
    }
    onPress?.();
  };

  const isDanger = destructive || variant === 'danger';
  const containerVariant = isDanger
    ? styles.waxDanger
    : variant === 'ink'
      ? styles.waxInk
      : variant === 'gold'
        ? styles.waxOutline
        : variant === 'ghost'
          ? styles.waxGhost
          : styles.waxKlein;

  const textColor =
    isDanger || variant === 'klein' || variant === 'crimson' || variant === 'ink'
      ? '#FFFFFF'
      : COLORS.ink;

  return (
    <Animated.View
      style={[
        fullWidth ? styles.waxFullWidth : null,
        style,
        { transform: [{ scale: pressScale }] },
      ]}
    >
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={handlePress}
        onPressIn={() => {
          if (!disabled) animateScale(0.97);
        }}
        onPressOut={() => {
          animateScale(1);
        }}
        style={[
          styles.waxBase,
          size === 'sm' ? styles.waxSm : styles.waxMd,
          containerVariant,
          fullWidth ? styles.waxFullWidth : null,
          disabled ? styles.waxDisabled : null,
        ]}
      >
        {icon ? <View style={styles.waxIconWrap}>{icon}</View> : null}
        <Text
          numberOfLines={1}
          style={[
            styles.waxLabel,
            size === 'sm' ? styles.waxLabelSm : null,
            { color: textColor },
          ]}
        >
          {label}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

export type CrimsonPillButtonProps = WaxSealButtonProps;

/**
 * Architectural primary action button (sharp 2px corner).
 * Defaults to Klein Blue (#1434EA); pass destructive or variant="danger" for crimson alert actions.
 */
export function CrimsonPillButton({
  variant = 'klein',
  ...rest
}: CrimsonPillButtonProps) {
  return <WaxSealButton variant={variant} {...rest} />;
}

export interface GhostActionButtonProps {
  label: string;
  onPress?: () => void;
  size?: 'md' | 'sm';
  tone?: 'ink' | 'klein' | 'crimson';
  outlined?: boolean;
  icon?: React.ReactNode;
  disabled?: boolean;
  fullWidth?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** Crisp 0-2px architectural ghost/outline button. */
export function GhostActionButton({
  label,
  onPress,
  size = 'sm',
  tone = 'ink',
  outlined = true,
  icon,
  disabled = false,
  fullWidth = false,
  style,
  testID,
}: GhostActionButtonProps) {
  const toneColor =
    tone === 'crimson'
      ? COLORS.crimson
      : tone === 'klein'
        ? COLORS.klein
        : COLORS.ink;
  const borderColor =
    tone === 'crimson'
      ? 'rgba(200, 29, 43, 0.42)'
      : tone === 'klein'
        ? COLORS.kleinHairline
        : COLORS.lineStrong;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={disabled ? undefined : onPress}
      style={({ pressed }) => [
        styles.waxBase,
        size === 'sm' ? styles.waxSm : styles.waxMd,
        outlined
          ? [styles.ghostOutlined, { borderColor }]
          : styles.waxGhost,
        fullWidth ? styles.waxFullWidth : null,
        disabled ? styles.waxDisabled : null,
        pressed && !disabled ? styles.waxPressed : null,
        style,
      ]}
    >
      {icon ? <View style={styles.waxIconWrap}>{icon}</View> : null}
      <Text
        numberOfLines={1}
        style={[
          styles.waxLabel,
          size === 'sm' ? styles.waxLabelSm : null,
          { color: toneColor },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/* -------------------------------------------------------------------------- */
/* 7. RoleMedallion                                                           */
/* -------------------------------------------------------------------------- */

export interface RoleMedallionProps {
  roleName: string;
  faction?: FactionId;
  imageUrl?: string;
  size?: number;
  selected?: boolean;
  dead?: boolean;
  onDarkDial?: boolean;
  seatNumber?: number;
  overrideRoleName?: string;
  overrideImageUrl?: string;
  overrideFaction?: FactionId;
  nightRank?: number;
  nightKind?: 'first' | 'other';
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Cold white marble carved circular character medallion (`role-disc-marble.webp`, untinted)
 * with 1.2px charcoal outer ring. Selected state switches outer ring to 1.5px Klein Blue
 * + 4 outward calibration crosshairs. Cognitive override corner badge renders
 * `override-disc-klein.webp` inside a double Klein Blue ring.
 */
export function RoleMedallion({
  roleName,
  faction,
  imageUrl,
  size = 52,
  selected = false,
  dead = false,
  seatNumber,
  overrideRoleName,
  overrideImageUrl,
  overrideFaction,
  nightRank,
  nightKind,
  style,
  testID,
}: RoleMedallionProps) {
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  const [failedOverrideUrl, setFailedOverrideUrl] = useState<string | null>(
    null,
  );

  const normalizedImageUrl = imageUrl?.trim() ?? '';
  const normalizedOverrideUrl = overrideImageUrl?.trim() ?? '';
  const showImage =
    normalizedImageUrl.length > 0 && failedImageUrl !== normalizedImageUrl;
  const showOverrideImg =
    normalizedOverrideUrl.length > 0 &&
    failedOverrideUrl !== normalizedOverrideUrl;
  const factionInk = getFactionColor(faction);
  const glyph = (roleName.trim() || '？').slice(0, size >= 52 ? 2 : 1);
  const outerRingSize = size + 4;
  const crosshairExtend = 5;
  const crosshairSvgSize = outerRingSize + crosshairExtend * 2;
  const crosshairCenter = crosshairSvgSize / 2;
  const crosshairInner = outerRingSize / 2 - 0.5;
  const crosshairOuter = crosshairInner + crosshairExtend;
  const overrideSize = Math.max(20, Math.round(size * 0.54));
  const iconSize = Math.round(size * 0.82);

  return (
    <View
      testID={testID}
      style={[
        styles.medallionWrap,
        { width: outerRingSize, height: outerRingSize },
        style,
      ]}
    >
      {/* Outward 4-way Klein Blue calibration crosshairs when selected */}
      {selected ? (
        <View
          pointerEvents="none"
          style={[
            styles.selectedCrosshairLayer,
            {
              width: crosshairSvgSize,
              height: crosshairSvgSize,
              top: -crosshairExtend,
              left: -crosshairExtend,
            },
          ]}
        >
          <Svg
            width={crosshairSvgSize}
            height={crosshairSvgSize}
            viewBox={`0 0 ${crosshairSvgSize} ${crosshairSvgSize}`}
            fill="none"
          >
            <Line
              x1={crosshairCenter}
              y1={crosshairCenter - crosshairOuter}
              x2={crosshairCenter}
              y2={crosshairCenter - crosshairInner}
              stroke={COLORS.klein}
              strokeWidth={1.5}
            />
            <Line
              x1={crosshairCenter}
              y1={crosshairCenter + crosshairInner}
              x2={crosshairCenter}
              y2={crosshairCenter + crosshairOuter}
              stroke={COLORS.klein}
              strokeWidth={1.5}
            />
            <Line
              x1={crosshairCenter - crosshairOuter}
              y1={crosshairCenter}
              x2={crosshairCenter - crosshairInner}
              y2={crosshairCenter}
              stroke={COLORS.klein}
              strokeWidth={1.5}
            />
            <Line
              x1={crosshairCenter + crosshairInner}
              y1={crosshairCenter}
              x2={crosshairCenter + crosshairOuter}
              y2={crosshairCenter}
              stroke={COLORS.klein}
              strokeWidth={1.5}
            />
          </Svg>
        </View>
      ) : null}

      {/* Cold white marble outer ring: 1.2px #0B0C10 default, 1.5px #1434EA when selected */}
      <View
        style={[
          styles.medallionOuterRing,
          {
            width: outerRingSize,
            height: outerRingSize,
            borderRadius: outerRingSize / 2,
            borderColor: selected ? COLORS.klein : COLORS.medallionRing,
            borderWidth: selected ? 1.5 : 1.2,
          },
        ]}
      >
        {/* Cold white marble carved relief disc (strictly untinted) */}
        <View
          style={[
            styles.medallionDisc,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              backgroundColor: COLORS.medallionBase,
            },
          ]}
        >
          <Image
            source={ROLE_DISC_MARBLE}
            resizeMode="cover"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.medallionDiscTexture,
              {
                width: size,
                height: size,
                borderRadius: size / 2,
              },
            ]}
          />

          {showImage ? (
            <Image
              source={{ uri: normalizedImageUrl }}
              resizeMode="contain"
              onError={() => setFailedImageUrl(normalizedImageUrl)}
              style={[
                {
                  width: iconSize,
                  height: iconSize,
                  borderRadius: iconSize / 2,
                },
                dead ? styles.medallionDeadMedia : null,
              ]}
            />
          ) : (
            <View style={styles.medallionFallbackWrap}>
              <Text
                numberOfLines={1}
                style={[
                  styles.medallionGlyph,
                  { fontSize: Math.max(12, Math.round(size * 0.3)) },
                  dead ? styles.medallionDeadMedia : null,
                ]}
              >
                {glyph}
              </Text>
              <View
                style={[
                  styles.medallionFactionUnderline,
                  { backgroundColor: factionInk },
                ]}
              />
            </View>
          )}

          {/* Crisp 1.8px crimson diagonal slash when dead */}
          {dead ? (
            <View pointerEvents="none" style={styles.deadShroudOverlay}>
              <Svg width={size} height={size} viewBox="0 0 52 52">
                <Line
                  x1="10"
                  y1="42"
                  x2="42"
                  y2="10"
                  stroke={COLORS.crimson}
                  strokeWidth="1.8"
                  strokeOpacity={0.92}
                />
              </Svg>
            </View>
          ) : null}
        </View>
      </View>

      {/* Seat number sharp square tag (top-left): #0B0C10 default, #1434EA selected */}
      {typeof seatNumber === 'number' ? (
        <View
          style={[
            styles.seatNumberBadge,
            selected ? styles.seatNumberBadgeSelected : null,
          ]}
        >
          <Text style={styles.seatNumberText}>{seatNumber}</Text>
        </View>
      ) : null}

      {/* Night order sharp rectangular stamp (top-right): first=#C81D2B, other=#1434EA */}
      {typeof nightRank === 'number' && nightRank > 0 ? (
        <View
          style={[
            styles.nightRankBadge,
            {
              backgroundColor:
                nightKind === 'other' ? COLORS.klein : COLORS.crimson,
            },
          ]}
        >
          <Text style={styles.nightRankText}>{nightRank}</Text>
        </View>
      ) : null}

      {/* Cognitive override corner medallion: Klein-blue crescent relief disc + double #1434EA ring */}
      {overrideRoleName ? (
        <View
          style={[
            styles.overrideBadge,
            {
              width: overrideSize,
              height: overrideSize,
              borderRadius: overrideSize / 2,
            },
          ]}
        >
          <Image
            source={OVERRIDE_DISC_KLEIN}
            resizeMode="cover"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.medallionDiscTexture,
              {
                width: overrideSize,
                height: overrideSize,
                borderRadius: overrideSize / 2,
              },
            ]}
          />
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Svg
              width={overrideSize}
              height={overrideSize}
              viewBox="0 0 28 28"
              fill="none"
            >
              {/* Inner concentric Klein Blue double ring */}
              <Circle
                cx={14}
                cy={14}
                r={11.2}
                stroke={COLORS.klein}
                strokeWidth={0.85}
                strokeOpacity={0.82}
              />
            </Svg>
          </View>
          {showOverrideImg ? (
            <Image
              source={{ uri: normalizedOverrideUrl }}
              resizeMode="contain"
              onError={() => setFailedOverrideUrl(normalizedOverrideUrl)}
              style={{
                width: overrideSize * 0.74,
                height: overrideSize * 0.74,
                borderRadius: (overrideSize * 0.74) / 2,
              }}
            />
          ) : (
            <Text
              numberOfLines={1}
              style={[
                styles.overrideGlyph,
                {
                  fontSize: Math.max(9, Math.round(overrideSize * 0.4)),
                  color: overrideFaction
                    ? getFactionColor(overrideFaction)
                    : COLORS.ink,
                },
              ]}
            >
              {overrideRoleName.slice(0, 1)}
            </Text>
          )}
        </View>
      ) : null}
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* 8. GothicBottomBar                                                         */
/* -------------------------------------------------------------------------- */

export type GothicTabKey = 'folio' | 'plaza' | 'new' | 'leaderboard' | 'profile';

export interface GothicBottomBarProps {
  activeTab: GothicTabKey;
  onSelectTab: (tab: GothicTabKey) => void;
  onPressNewMatch?: () => void;
  testID?: string;
}

const SIDE_TABS: readonly {
  key: Exclude<GothicTabKey, 'new'>;
  label: string;
  slotIndex: number;
  Icon: typeof BookOpen;
}[] = [
  { key: 'folio', label: '手札', slotIndex: 0, Icon: BookOpen },
  { key: 'plaza', label: '广场', slotIndex: 1, Icon: Compass },
  { key: 'leaderboard', label: '大榜', slotIndex: 3, Icon: Trophy },
  { key: 'profile', label: '我的', slotIndex: 4, Icon: User },
];

const INDICATOR_WIDTH = 28;

function getTabSlotIndex(tab: GothicTabKey): number | null {
  switch (tab) {
    case 'folio':
      return 0;
    case 'plaza':
      return 1;
    case 'leaderboard':
      return 3;
    case 'profile':
      return 4;
    default:
      return null;
  }
}

/**
 * Architectural marble plinth bottom bar:
 * #FFFFFF surface, 1.5px #0B0C10 top architrave beam, 2px #1434EA top active indicator,
 * and sharp square #1434EA center plinth '+' button. Zero floating capsules or soft shadows.
 */
export function GothicBottomBar({
  activeTab,
  onSelectTab,
  onPressNewMatch,
  testID,
}: GothicBottomBarProps) {
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotionPref();
  const bottomPad = Math.max(insets.bottom, 8);

  const [rowWidth, setRowWidth] = useState(0);
  const [indicatorX] = useState(() => new Animated.Value(0));
  const [indicatorOpacity] = useState(() => new Animated.Value(0));
  const initializedRef = useRef(false);
  const animRef = useRef<Animated.CompositeAnimation | null>(null);

  const handleRowLayout = (event: LayoutChangeEvent) => {
    const nextWidth = event.nativeEvent.layout.width;
    if (nextWidth > 0 && Math.abs(nextWidth - rowWidth) > 0.5) {
      setRowWidth(nextWidth);
    }
  };

  useEffect(() => {
    if (rowWidth <= 0) return undefined;

    const slotIndex = getTabSlotIndex(activeTab);
    animRef.current?.stop();

    if (slotIndex === null) {
      if (reducedMotion) {
        indicatorOpacity.setValue(0);
        return undefined;
      }
      const fade = Animated.timing(indicatorOpacity, {
        toValue: 0,
        duration: 120,
        useNativeDriver: USE_NATIVE_DRIVER,
      });
      animRef.current = fade;
      fade.start();
      return () => {
        fade.stop();
      };
    }

    const slotWidth = rowWidth / 5;
    const targetX = slotIndex * slotWidth + (slotWidth - INDICATOR_WIDTH) / 2;

    if (!initializedRef.current || reducedMotion) {
      initializedRef.current = true;
      indicatorX.setValue(targetX);
      indicatorOpacity.setValue(1);
      return undefined;
    }

    const anim = Animated.parallel([
      Animated.spring(indicatorX, {
        toValue: targetX,
        ...HOROLOGY_SPRINGS.smooth,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(indicatorOpacity, {
        toValue: 1,
        duration: 120,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]);

    animRef.current = anim;
    anim.start();
    return () => {
      anim.stop();
    };
  }, [activeTab, indicatorOpacity, indicatorX, reducedMotion, rowWidth]);

  const renderSlot = (item: (typeof SIDE_TABS)[number]) => {
    const isActive = activeTab === item.key;
    const Icon = item.Icon;
    return (
      <Pressable
        key={item.key}
        testID={`tab-${item.key}`}
        accessibilityRole="tab"
        accessibilityState={{ selected: isActive }}
        accessibilityLabel={item.label}
        onPress={() => onSelectTab(item.key)}
        style={styles.bottomTabSlot}
      >
        <Icon
          size={18}
          strokeWidth={isActive ? 1.8 : 1.5}
          color={isActive ? COLORS.klein : COLORS.inkMuted}
        />
        <Text
          style={[
            styles.bottomTabLabel,
            isActive ? styles.bottomTabLabelActive : null,
          ]}
        >
          {item.label}
        </Text>
      </Pressable>
    );
  };

  const handleNewPress = () => {
    if (onPressNewMatch) {
      onPressNewMatch();
      return;
    }
    onSelectTab('new');
  };

  return (
    <View
      testID={testID ?? 'gothic-bottom-bar'}
      style={[styles.bottomBarShell, { paddingBottom: bottomPad }]}
    >
      <View onLayout={handleRowLayout} style={styles.bottomBarRow}>
        {/* Continuous spring-gliding 2px Klein Blue top active bar */}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.bottomSlidingCursor,
            {
              opacity: indicatorOpacity,
              transform: [{ translateX: indicatorX }],
            },
          ]}
        />

        {renderSlot(SIDE_TABS[0]!)}
        {renderSlot(SIDE_TABS[1]!)}

        {/* Sharp square Klein Blue architectural plinth '+' button */}
        <Pressable
          testID="tab-new"
          accessibilityRole="button"
          accessibilityLabel="新建对局"
          onPress={handleNewPress}
          style={({ pressed }) => [
            styles.centerCrownSlot,
            pressed ? styles.waxPressed : null,
          ]}
        >
          <View
            style={[
              styles.centerPlinthSquare,
              activeTab === 'new' ? styles.centerPlinthSquareActive : null,
            ]}
          >
            <Plus size={18} strokeWidth={1.85} color="#FFFFFF" />
          </View>
        </Pressable>

        {renderSlot(SIDE_TABS[2]!)}
        {renderSlot(SIDE_TABS[3]!)}
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* 9. GothicBadge / StatusChip / PhaseBadge                                   */
/* -------------------------------------------------------------------------- */

export type GothicBadgeTone =
  | 'klein'
  | 'ink'
  | 'gold'
  | 'crimson'
  | 'good'
  | 'evil'
  | 'poisoned'
  | 'drunk'
  | 'muted'
  | 'official'
  | 'custom'
  | 'firstNight'
  | 'otherNight';

export interface GothicBadgeProps {
  label: string;
  tone?: GothicBadgeTone;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const BADGE_PALETTE: Record<
  GothicBadgeTone,
  { bg: string; border: string; text: string }
> = {
  klein: {
    bg: COLORS.kleinTint,
    border: COLORS.kleinHairline,
    text: COLORS.klein,
  },
  ink: {
    bg: COLORS.surface,
    border: COLORS.lineStrong,
    text: COLORS.ink,
  },
  gold: {
    bg: COLORS.kleinTint,
    border: COLORS.kleinHairline,
    text: COLORS.klein,
  },
  crimson: {
    bg: COLORS.crimsonTint,
    border: 'rgba(200, 29, 43, 0.34)',
    text: COLORS.crimson,
  },
  good: {
    bg: COLORS.kleinTint,
    border: COLORS.kleinHairline,
    text: COLORS.good,
  },
  evil: {
    bg: COLORS.crimsonTint,
    border: 'rgba(200, 29, 43, 0.34)',
    text: COLORS.evil,
  },
  poisoned: {
    bg: 'rgba(30, 122, 70, 0.08)',
    border: 'rgba(30, 122, 70, 0.32)',
    text: COLORS.poisoned,
  },
  drunk: {
    bg: 'rgba(138, 99, 29, 0.09)',
    border: 'rgba(138, 99, 29, 0.32)',
    text: COLORS.drunk,
  },
  muted: {
    bg: COLORS.elevated,
    border: COLORS.hairline,
    text: COLORS.inkSecondary,
  },
  official: {
    bg: COLORS.surface,
    border: COLORS.goldLine,
    text: COLORS.ink,
  },
  custom: {
    bg: 'rgba(91, 56, 166, 0.08)',
    border: 'rgba(91, 56, 166, 0.28)',
    text: COLORS.loric,
  },
  firstNight: {
    bg: COLORS.crimsonTint,
    border: 'rgba(200, 29, 43, 0.34)',
    text: COLORS.crimson,
  },
  otherNight: {
    bg: COLORS.kleinTint,
    border: COLORS.kleinHairline,
    text: COLORS.otherNightSeal,
  },
};

/** Sharp 0-2px architectural micro stamp with zero glow. */
export function GothicBadge({
  label,
  tone = 'ink',
  compact = false,
  style,
  testID,
}: GothicBadgeProps) {
  const colors = BADGE_PALETTE[tone];
  return (
    <View
      testID={testID}
      style={[
        styles.badgeBase,
        compact ? styles.badgeCompact : null,
        {
          backgroundColor: colors.bg,
          borderColor: colors.border,
        },
        style,
      ]}
    >
      <Text
        numberOfLines={1}
        style={[
          styles.badgeText,
          compact ? styles.badgeTextCompact : null,
          { color: colors.text },
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

export interface StatusChipProps {
  label: string;
  tone?: GothicBadgeTone;
  active?: boolean;
  compact?: boolean;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** Sharp 0-2px architectural status chip (Klein Blue / Charcoal default; crimson for evil/dead). */
export function StatusChip({
  label,
  tone = 'ink',
  active = false,
  compact = false,
  onPress,
  style,
  testID,
}: StatusChipProps) {
  const palette = active
    ? tone === 'crimson' || tone === 'evil' || tone === 'firstNight'
      ? { bg: COLORS.crimson, border: COLORS.crimson, text: '#FFFFFF' }
      : { bg: COLORS.klein, border: COLORS.klein, text: '#FFFFFF' }
    : BADGE_PALETTE[tone];

  const chipBody = (
    <View
      style={[
        styles.badgeBase,
        compact ? styles.badgeCompact : null,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
        },
        style,
      ]}
    >
      <Text
        numberOfLines={1}
        style={[
          styles.badgeText,
          compact ? styles.badgeTextCompact : null,
          { color: palette.text },
        ]}
      >
        {label}
      </Text>
    </View>
  );

  if (!onPress) {
    return <View testID={testID}>{chipBody}</View>;
  }

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [pressed ? styles.waxPressed : null]}
    >
      {chipBody}
    </Pressable>
  );
}

export type PhaseBadgeKind =
  | 'firstNight'
  | 'otherNight'
  | 'night'
  | 'day'
  | 'setup'
  | 'end';

export interface PhaseBadgeProps {
  label: string;
  phase?: PhaseBadgeKind;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** Sharp 0-2px phase stamp: First Night crimson, Other/Night Klein Blue, Day charcoal. */
export function PhaseBadge({
  label,
  phase = 'day',
  compact = false,
  style,
  testID,
}: PhaseBadgeProps) {
  const tone: GothicBadgeTone =
    phase === 'firstNight'
      ? 'firstNight'
      : phase === 'otherNight' || phase === 'night'
        ? 'otherNight'
        : phase === 'setup'
          ? 'muted'
          : 'ink';

  return (
    <GothicBadge
      label={label}
      tone={tone}
      compact={compact}
      style={style}
      testID={testID}
    />
  );
}

/* -------------------------------------------------------------------------- */
/* Styles                                                                     */
/* -------------------------------------------------------------------------- */

const styles = StyleSheet.create({
  backdropRoot: {
    overflow: 'hidden',
    zIndex: 0,
  },

  // LunarPhaseStrip
  lunarStripRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  // SectionHeader (Entablature & Triglyph)
  sectionHeaderRoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 7,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.ink,
  },
  sectionHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
  },
  triglyphGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    marginRight: 8,
  },
  triglyphBar: {
    width: 2,
    height: 12,
    borderRadius: 0,
  },
  sectionHeaderTitle: {
    fontFamily: FONTS.display,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    letterSpacing: 0.4,
    color: COLORS.ink,
  },
  sectionHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginLeft: 8,
  },
  sectionHeaderMeta: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
    color: COLORS.inkMuted,
  },

  // TarotCard (0-2px white marble architectural block, zero soft shadows, zero double borders)
  cardBase: {
    position: 'relative',
    overflow: 'hidden',
  },
  cardFeatured: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.ink,
    borderRadius: RADII.sm,
  },
  cardFolio: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: 'rgba(11, 12, 16, 0.18)',
    borderRadius: RADII.sm,
  },
  cardInset: {
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.xs,
  },
  cardAccentBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 2,
    zIndex: 1,
  },
  cardContent: {
    padding: SPACING.lg,
  },
  cardPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.99 }],
  },

  // WaxSealButton / CrimsonPillButton / GhostActionButton
  waxBase: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
    paddingHorizontal: SPACING.lg,
    overflow: 'hidden',
  },
  waxMd: {
    minHeight: 46,
    paddingVertical: 11,
  },
  waxSm: {
    minHeight: 44,
    paddingHorizontal: SPACING.md,
    paddingVertical: 9,
  },
  waxFullWidth: {
    width: '100%',
  },
  waxKlein: {
    backgroundColor: COLORS.klein,
    borderWidth: 1,
    borderColor: COLORS.klein,
  },
  waxInk: {
    backgroundColor: COLORS.ink,
    borderWidth: 1,
    borderColor: COLORS.ink,
  },
  waxDanger: {
    backgroundColor: COLORS.crimson,
    borderWidth: 1,
    borderColor: COLORS.crimson,
  },
  waxOutline: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
  },
  ghostOutlined: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
  },
  waxGhost: {
    backgroundColor: 'transparent',
    borderWidth: 0,
  },
  waxPressed: {
    opacity: 0.86,
    transform: [{ scale: 0.97 }],
  },
  waxDisabled: {
    opacity: 0.42,
  },
  waxIconWrap: {
    marginRight: 7,
  },
  waxLabel: {
    fontFamily: FONTS.body,
    fontSize: 14,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
  waxLabelSm: {
    fontSize: 13,
  },

  // RoleMedallion (pure white marble geometric ring, zero soft shadows)
  medallionWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedCrosshairLayer: {
    position: 'absolute',
    zIndex: 0,
  },
  medallionOuterRing: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.medallionBase,
  },
  medallionDisc: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  medallionDiscTexture: {
    ...StyleSheet.absoluteFillObject,
  },
  medallionFallbackWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  medallionGlyph: {
    fontFamily: FONTS.display,
    fontWeight: '600',
    color: COLORS.medallionInk,
    letterSpacing: 0.3,
    textShadowColor: 'rgba(255, 255, 255, 0.92)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 4,
  },
  medallionFactionUnderline: {
    width: 14,
    height: 2,
    borderRadius: 0,
    marginTop: 2,
  },
  medallionDeadMedia: {
    opacity: 0.45,
  },
  deadShroudOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seatNumberBadge: {
    position: 'absolute',
    top: -3,
    left: -3,
    minWidth: 17,
    height: 17,
    paddingHorizontal: 3,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seatNumberBadgeSelected: {
    backgroundColor: COLORS.klein,
  },
  seatNumberText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: '#FFFFFF',
  },
  nightRankBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 17,
    height: 17,
    paddingHorizontal: 3,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nightRankText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: '#FFFFFF',
  },
  overrideBadge: {
    position: 'absolute',
    right: -4,
    bottom: -3,
    backgroundColor: COLORS.medallionBase,
    borderWidth: 1.2,
    borderColor: COLORS.klein,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  overrideGlyph: {
    fontFamily: FONTS.display,
    fontWeight: '600',
    textShadowColor: 'rgba(255, 255, 255, 0.92)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 3,
  },

  // GothicBottomBar (sharp architectural marble plinth)
  bottomBarShell: {
    backgroundColor: COLORS.surface,
    borderTopWidth: 1.5,
    borderTopColor: COLORS.ink,
    zIndex: 20,
    elevation: 8,
  },
  bottomBarRow: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    height: 56,
  },
  bottomSlidingCursor: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: INDICATOR_WIDTH,
    height: 2,
    borderRadius: 0,
    backgroundColor: COLORS.klein,
  },
  bottomTabSlot: {
    flex: 1,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 4,
  },
  bottomTabLabel: {
    marginTop: 4,
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '500',
    color: COLORS.inkMuted,
  },
  bottomTabLabelActive: {
    color: COLORS.klein,
    fontWeight: '600',
  },
  centerCrownSlot: {
    flex: 1,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerPlinthSquare: {
    width: 38,
    height: 38,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.klein,
    borderWidth: 1,
    borderColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerPlinthSquareActive: {
    backgroundColor: COLORS.kleinDeep,
  },

  // GothicBadge / StatusChip / PhaseBadge (0-2px architectural stamp)
  badgeBase: {
    alignSelf: 'flex-start',
    borderRadius: RADII.sm,
    borderWidth: 1,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
  },
  badgeCompact: {
    paddingHorizontal: 5,
    paddingVertical: 1.5,
  },
  badgeText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '500',
    letterSpacing: 0.2,
  },
  badgeTextCompact: {
    fontSize: 10,
  },
});
