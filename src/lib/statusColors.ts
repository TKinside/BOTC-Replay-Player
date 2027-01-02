export type StatusConditionId = 'poisoned' | 'drunk' | 'mad'

export interface StatusColorSpec {
  /** Primary ink color shared by round-table pill text, event logs, and long-image export. */
  text: string
  /** Translucent badge fill for round-table status pills. */
  bg: string
  /** Subtle badge border for round-table status pills. */
  border: string
  /** Stronger text color for pressed toggle buttons. */
  activeText: string
  /** Stronger fill for pressed toggle buttons. */
  activeBg: string
  /** Stronger border for pressed toggle buttons. */
  activeBorder: string
}

export interface ColoredStatusTag {
  key: string
  label: string
  color: StatusColorSpec
}

/**
 * Distinct mineral-ink colors for built-in anomaly statuses.
 * High-contrast across parchment (#F7F1E1), pure white (#FFFFFF), and night-gray (#F2F2F2).
 */
export const BUILTIN_STATUS_COLORS: Record<StatusConditionId, StatusColorSpec> = {
  poisoned: {
    text: '#166534',
    bg: 'rgba(22, 101, 52, 0.12)',
    border: 'rgba(22, 101, 52, 0.36)',
    activeText: '#14532d',
    activeBg: 'rgba(22, 101, 52, 0.16)',
    activeBorder: 'rgba(22, 101, 52, 0.56)',
  },
  drunk: {
    text: '#b45309',
    bg: 'rgba(217, 119, 6, 0.14)',
    border: 'rgba(180, 83, 9, 0.36)',
    activeText: '#92400e',
    activeBg: 'rgba(217, 119, 6, 0.19)',
    activeBorder: 'rgba(180, 83, 9, 0.56)',
  },
  mad: {
    text: '#6d28d9',
    bg: 'rgba(124, 58, 237, 0.12)',
    border: 'rgba(109, 40, 217, 0.36)',
    activeText: '#5b21b6',
    activeBg: 'rgba(124, 58, 237, 0.17)',
    activeBorder: 'rgba(109, 40, 217, 0.56)',
  },
}

export type SpecialDeathStateColorId = 'fake-dead' | 'living-corpse'

/** Mineral-ink colors for fake-dead (smoked sapphire) and living-corpse (matte carmine) states. */
export const SPECIAL_DEATH_STATE_COLORS: Record<
  SpecialDeathStateColorId,
  StatusColorSpec
> = {
  'fake-dead': {
    text: '#35536B',
    bg: 'rgba(53, 83, 107, 0.13)',
    border: 'rgba(53, 83, 107, 0.38)',
    activeText: '#263D50',
    activeBg: 'rgba(53, 83, 107, 0.19)',
    activeBorder: 'rgba(53, 83, 107, 0.58)',
  },
  'living-corpse': {
    text: '#8E3B36',
    bg: 'rgba(142, 59, 54, 0.12)',
    border: 'rgba(142, 59, 54, 0.38)',
    activeText: '#6F2B27',
    activeBg: 'rgba(142, 59, 54, 0.18)',
    activeBorder: 'rgba(142, 59, 54, 0.58)',
  },
}

/**
 * Curated 10-hue palette for custom statuses, distinct from poisoned (green),
 * drunk (orange), and mad (violet).
 */
export const CUSTOM_STATUS_PALETTE: readonly StatusColorSpec[] = [
  // 0: Teal / 青碧
  {
    text: '#0f766e',
    bg: 'rgba(13, 148, 136, 0.12)',
    border: 'rgba(15, 118, 110, 0.36)',
    activeText: '#115e59',
    activeBg: 'rgba(13, 148, 136, 0.18)',
    activeBorder: 'rgba(15, 118, 110, 0.56)',
  },
  // 1: Rose / 胭脂
  {
    text: '#be185d',
    bg: 'rgba(219, 39, 119, 0.11)',
    border: 'rgba(190, 24, 93, 0.36)',
    activeText: '#9d174d',
    activeBg: 'rgba(219, 39, 119, 0.17)',
    activeBorder: 'rgba(190, 24, 93, 0.56)',
  },
  // 2: Cerulean / 靛蓝
  {
    text: '#0369a1',
    bg: 'rgba(2, 132, 199, 0.12)',
    border: 'rgba(3, 105, 161, 0.36)',
    activeText: '#075985',
    activeBg: 'rgba(2, 132, 199, 0.18)',
    activeBorder: 'rgba(3, 105, 161, 0.56)',
  },
  // 3: Crimson / 绯红
  {
    text: '#b91c1c',
    bg: 'rgba(220, 38, 38, 0.11)',
    border: 'rgba(185, 28, 28, 0.36)',
    activeText: '#991b1b',
    activeBg: 'rgba(220, 38, 38, 0.17)',
    activeBorder: 'rgba(185, 28, 28, 0.56)',
  },
  // 4: Indigo / 藏青
  {
    text: '#4338ca',
    bg: 'rgba(79, 70, 229, 0.11)',
    border: 'rgba(67, 56, 202, 0.36)',
    activeText: '#3730a3',
    activeBg: 'rgba(79, 70, 229, 0.17)',
    activeBorder: 'rgba(67, 56, 202, 0.56)',
  },
  // 5: Fuchsia / 绛紫
  {
    text: '#a21caf',
    bg: 'rgba(192, 38, 211, 0.11)',
    border: 'rgba(162, 28, 175, 0.36)',
    activeText: '#86198f',
    activeBg: 'rgba(192, 38, 211, 0.17)',
    activeBorder: 'rgba(162, 28, 175, 0.56)',
  },
  // 6: Olive / 橄榄
  {
    text: '#4d7c0f',
    bg: 'rgba(101, 163, 13, 0.13)',
    border: 'rgba(77, 124, 15, 0.36)',
    activeText: '#3f6212',
    activeBg: 'rgba(101, 163, 13, 0.19)',
    activeBorder: 'rgba(77, 124, 15, 0.56)',
  },
  // 7: Rust / 赭褐
  {
    text: '#9a3412',
    bg: 'rgba(194, 65, 12, 0.12)',
    border: 'rgba(154, 52, 18, 0.36)',
    activeText: '#7c2d12',
    activeBg: 'rgba(194, 65, 12, 0.18)',
    activeBorder: 'rgba(154, 52, 18, 0.56)',
  },
  // 8: Cyan / 碧青
  {
    text: '#0e7490',
    bg: 'rgba(8, 145, 178, 0.12)',
    border: 'rgba(14, 116, 144, 0.36)',
    activeText: '#155e75',
    activeBg: 'rgba(8, 145, 178, 0.18)',
    activeBorder: 'rgba(14, 116, 144, 0.56)',
  },
  // 9: Plum / 梅红
  {
    text: '#881337',
    bg: 'rgba(159, 18, 57, 0.11)',
    border: 'rgba(136, 19, 55, 0.36)',
    activeText: '#6b0f2b',
    activeBg: 'rgba(159, 18, 57, 0.17)',
    activeBorder: 'rgba(136, 19, 55, 0.56)',
  },
]

function hashLabel(label: string): number {
  let h = 2166136261
  for (let i = 0; i < label.length; i += 1) {
    h ^= label.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function generateOverflowStatusColor(index: number): StatusColorSpec {
  // Golden-angle hue spread for matches with >10 distinct custom statuses.
  const hue = Math.round(((index * 137.508 + 195) % 360 + 360) % 360)
  return {
    text: `hsl(${hue}, 64%, 32%)`,
    bg: `hsla(${hue}, 64%, 42%, 0.12)`,
    border: `hsla(${hue}, 64%, 34%, 0.36)`,
    activeText: `hsl(${hue}, 68%, 26%)`,
    activeBg: `hsla(${hue}, 64%, 42%, 0.18)`,
    activeBorder: `hsla(${hue}, 64%, 34%, 0.56)`,
  }
}

/**
 * Assign each distinct custom status label in a match its own unique color
 * (zero collisions across up to 10+ distinct custom tags in the same match).
 */
export function buildCustomStatusColorMap(
  labels: Iterable<string>,
): Map<string, StatusColorSpec> {
  const map = new Map<string, StatusColorSpec>()
  let nextIdx = 0
  for (const raw of labels) {
    const label = raw.trim()
    if (!label || map.has(label)) continue
    const spec =
      nextIdx < CUSTOM_STATUS_PALETTE.length
        ? CUSTOM_STATUS_PALETTE[nextIdx]!
        : generateOverflowStatusColor(nextIdx - CUSTOM_STATUS_PALETTE.length)
    map.set(label, spec)
    nextIdx += 1
  }
  return map
}

/** Resolve the color spec for a custom status label, using the match map when available. */
export function resolveCustomStatusColor(
  label: string,
  customColorMap?: ReadonlyMap<string, StatusColorSpec>,
): StatusColorSpec {
  const trimmed = label.trim()
  const mapped = customColorMap?.get(trimmed)
  if (mapped) return mapped
  const idx = hashLabel(trimmed) % CUSTOM_STATUS_PALETTE.length
  return CUSTOM_STATUS_PALETTE[idx]!
}
