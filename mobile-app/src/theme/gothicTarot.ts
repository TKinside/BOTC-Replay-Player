import { Platform, type TextStyle } from 'react-native';
import type { FactionId } from '../core/sharedEngine';

export const COLORS = {
  // Architectural marble-white primary surfaces
  canvas: '#F6F6F3',
  surface: '#FFFFFF',
  elevated: '#ECECE8',
  overlay: '#FFFFFF',
  scrim: 'rgba(11, 12, 16, 0.46)',

  // Charcoal ink & architectural structural lines
  ink: '#0B0C10',
  inkSecondary: '#444852',
  inkMuted: '#7B808C',
  hairline: 'rgba(11, 12, 16, 0.14)',
  lineStrong: 'rgba(11, 12, 16, 0.84)',
  silver: '#0B0C10',
  silverBright: '#0B0C10',
  silverMuted: '#6A707D',
  gold: '#1434EA',
  goldBright: '#0D25B8',
  goldMuted: '#5C6270',
  goldLine: 'rgba(11, 12, 16, 0.22)',
  goldHairline: 'rgba(11, 12, 16, 0.12)',
  topSpecular: 'rgba(255, 255, 255, 0.95)',

  // Primary Klein Blue emphasis & selective crimson danger/demon alerts
  klein: '#1434EA',
  kleinDeep: '#0D25B8',
  kleinTint: 'rgba(20, 52, 234, 0.08)',
  kleinHairline: 'rgba(20, 52, 234, 0.24)',
  crimson: '#C81D2B',
  crimsonBright: '#DF2434',
  crimsonTint: 'rgba(200, 29, 43, 0.08)',

  // High-contrast faction inks for light marble surfaces (text/bars/rings only)
  townsfolk: '#1434EA',
  outsider: '#0F6A6E',
  minion: '#B83B28',
  demon: '#C81D2B',
  traveler: '#6D541E',
  fabled: '#3F4858',
  loric: '#5B38A6',
  unknown: '#6A707D',

  // Pure white marble medallion tokens
  medallionBase: '#FFFFFF',
  medallionInk: '#0B0C10',
  medallionRing: '#0B0C10',

  // Status & seal accents
  good: '#1434EA',
  evil: '#C81D2B',
  otherNightSeal: '#1434EA',
  poisoned: '#1E7A46',
  drunk: '#8A631D',
  dead: '#C81D2B',
} as const;

export const DIAL_COLORS = {
  // Light marble-white architectural round-table stage (zero dark navy residue)
  canvas: COLORS.canvas,
  surface: COLORS.surface,
  elevated: COLORS.elevated,
  bezelBg: COLORS.surface,
  hairline: COLORS.hairline,
  lineStrong: COLORS.lineStrong,

  // Charcoal structural accents on light marble dial
  silver: COLORS.silver,
  silverBright: COLORS.silverBright,
  silverMuted: COLORS.silverMuted,

  // High-contrast charcoal typography
  ink: COLORS.ink,
  inkSecondary: COLORS.inkSecondary,
  inkMuted: COLORS.inkMuted,

  // Klein blue primary & selective crimson alert
  klein: COLORS.klein,
  kleinDeep: COLORS.kleinDeep,
  kleinTint: COLORS.kleinTint,
  crimson: COLORS.crimson,
  crimsonTint: COLORS.crimsonTint,

  // Faction inks mapped directly onto light marble palette
  townsfolk: COLORS.townsfolk,
  outsider: COLORS.outsider,
  minion: COLORS.minion,
  demon: COLORS.demon,
  traveler: COLORS.traveler,
  fabled: COLORS.fabled,
  loric: COLORS.loric,
  unknown: COLORS.unknown,
} as const;

export const FONTS = {
  display: Platform.select({
    ios: 'Georgia',
    android: 'serif',
    default: 'Georgia, "Noto Serif SC", "Songti SC", "STSong", serif',
  }) as string,
  body: Platform.select({
    ios: 'System',
    android: 'sans-serif',
    default:
      '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif',
  }) as string,
  mono: Platform.select({
    ios: 'Menlo',
    android: 'monospace',
    default: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  }) as string,
} as const;

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
  xxxl: 36,
} as const;

export const RADII = {
  xs: 0,
  sm: 2,
  md: 2,
  lg: 4,
  pill: 2,
} as const;

const ANDROID_FONT_PADDING_FIX: TextStyle =
  Platform.OS === 'android' ? { includeFontPadding: false } : {};

export const TYPOGRAPHY: Record<
  | 'display'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'cardTitle'
  | 'body'
  | 'bodyMuted'
  | 'caption'
  | 'micro'
  | 'overline'
  | 'numeric',
  TextStyle
> = {
  display: {
    ...ANDROID_FONT_PADDING_FIX,
    fontFamily: FONTS.display,
    fontSize: 24,
    lineHeight: 34,
    fontWeight: '600',
    fontStyle: 'normal',
    letterSpacing: 0.4,
    color: COLORS.ink,
  },
  h1: {
    ...ANDROID_FONT_PADDING_FIX,
    fontFamily: FONTS.display,
    fontSize: 20,
    lineHeight: 28,
    fontWeight: '600',
    fontStyle: 'normal',
    letterSpacing: 0.3,
    color: COLORS.ink,
  },
  h2: {
    ...ANDROID_FONT_PADDING_FIX,
    fontFamily: FONTS.display,
    fontSize: 17,
    lineHeight: 25,
    fontWeight: '600',
    fontStyle: 'normal',
    letterSpacing: 0.2,
    color: COLORS.ink,
  },
  h3: {
    ...ANDROID_FONT_PADDING_FIX,
    fontFamily: FONTS.body,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '600',
    fontStyle: 'normal',
    color: COLORS.ink,
  },
  cardTitle: {
    ...ANDROID_FONT_PADDING_FIX,
    fontFamily: FONTS.display,
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '600',
    fontStyle: 'normal',
    letterSpacing: 0.2,
    color: COLORS.ink,
  },
  body: {
    ...ANDROID_FONT_PADDING_FIX,
    fontFamily: FONTS.body,
    fontSize: 14,
    lineHeight: 22,
    fontWeight: '400',
    fontStyle: 'normal',
    color: COLORS.ink,
  },
  bodyMuted: {
    ...ANDROID_FONT_PADDING_FIX,
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 21,
    fontWeight: '400',
    fontStyle: 'normal',
    color: COLORS.inkSecondary,
  },
  caption: {
    ...ANDROID_FONT_PADDING_FIX,
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '500',
    fontStyle: 'normal',
    color: COLORS.inkSecondary,
  },
  micro: {
    ...ANDROID_FONT_PADDING_FIX,
    fontFamily: FONTS.body,
    fontSize: 11,
    lineHeight: 16,
    fontWeight: '500',
    fontStyle: 'normal',
    color: COLORS.inkMuted,
  },
  overline: {
    ...ANDROID_FONT_PADDING_FIX,
    fontFamily: FONTS.body,
    fontSize: 11,
    lineHeight: 16,
    fontWeight: '500',
    fontStyle: 'normal',
    letterSpacing: 0.4,
    color: COLORS.silverMuted,
  },
  numeric: {
    ...ANDROID_FONT_PADDING_FIX,
    fontFamily: FONTS.mono,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '600',
    fontStyle: 'normal',
    fontVariant: ['tabular-nums'],
    color: COLORS.ink,
  },
};

export function getFactionColor(faction?: FactionId | string): string {
  switch (faction) {
    case 'townsfolk':
      return COLORS.townsfolk;
    case 'outsider':
      return COLORS.outsider;
    case 'minion':
      return COLORS.minion;
    case 'demon':
      return COLORS.demon;
    case 'traveler':
      return COLORS.traveler;
    case 'fabled':
      return COLORS.fabled;
    case 'loric':
      return COLORS.loric;
    default:
      return COLORS.unknown;
  }
}

export function getDialFactionColor(faction?: FactionId | string): string {
  return getFactionColor(faction);
}

export function getFactionLabel(faction?: FactionId | string): string {
  switch (faction) {
    case 'townsfolk':
      return '镇民';
    case 'outsider':
      return '外来者';
    case 'minion':
      return '爪牙';
    case 'demon':
      return '恶魔';
    case 'traveler':
      return '旅行者';
    case 'fabled':
      return '传奇角色';
    case 'loric':
      return '奇异角色';
    default:
      return '未知阵营';
  }
}
