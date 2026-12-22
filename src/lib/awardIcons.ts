import type { AwardIconId } from '@/domain'

/** Ten curated copperplate line icons for custom awards (shared by React SVG and Canvas 2D export). */
export const AWARD_ICON_IDS: readonly AwardIconId[] = [
  'medal',
  'crown',
  'eye',
  'mask',
  'shield',
  'flame',
  'skull',
  'star',
  'pig',
  'clown',
] as const

export const DEFAULT_AWARD_ICON: AwardIconId = 'medal'

const VALID_AWARD_ICON_SET = new Set<AwardIconId>(AWARD_ICON_IDS)

/** Pure SVG path strings calibrated to a `0 0 16 16` viewBox with `strokeWidth: 1.4`. */
export const AWARD_ICON_PATHS: Readonly<Record<AwardIconId, readonly string[]>> = {
  medal: [
    'M8 2.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z',
    'M5.75 9.2 4.75 13.75 8 12.1l3.25 1.65-1-4.55',
  ],
  crown: [
    'M2.5 11.75 2 5.25l3.25 2.75L8 3.5l2.75 4.5L14 5.25l-.5 6.5Z',
    'M2.5 11.75h11v1.5h-11Z',
  ],
  eye: [
    'M1.75 8s2.45-4 6.25-4 6.25 4 6.25 4-2.45 4-6.25 4S1.75 8 1.75 8Z',
    'M8 6.1a1.9 1.9 0 1 0 0 3.8 1.9 1.9 0 0 0 0-3.8Z',
  ],
  mask: [
    'M2.75 4.25c1.8-.9 3.5-1.2 5.25-1.2s3.45.3 5.25 1.2v3.3c0 3.2-2.25 5.4-5.25 6.2-3-.8-5.25-3-5.25-6.2Z',
    'M5.4 7.1h1.5',
    'M9.1 7.1h1.5',
    'M6 10.1c.55.65 1.22.95 2 .95s1.45-.3 2-.95',
  ],
  shield: [
    'M8 2 13 3.9v3.85c0 3.35-2.1 5.55-5 6.55-2.9-1-5-3.2-5-6.55V3.9Z',
    'M8 2.4v11.5',
    'M3.4 7.35h9.2',
  ],
  flame: [
    'M8.3 2c.35 2.35-1.15 3.45-1.15 5.15a1.5 1.5 0 0 0 2.85.55c.65.9.9 1.9.9 2.9 0 2.2-1.65 3.65-3.55 3.65S3.8 12.8 3.8 10.45c0-2.1 1.25-3.55 2.15-4.7C6.85 4.55 7.9 3.4 8.3 2Z',
  ],
  skull: [
    'M8 2.25c-2.95 0-5 2.1-5 4.8 0 1.75.85 3.15 2.15 3.85V12.5c0 .7.55 1.25 1.25 1.25h3.2c.7 0 1.25-.55 1.25-1.25V10.9c1.3-.7 2.15-2.1 2.15-3.85 0-2.7-2.05-4.8-5-4.8Z',
    'M6.25 7.5a.9.9 0 1 0 0 .01',
    'M9.75 7.5a.9.9 0 1 0 0 .01',
    'M6.9 11.8v1.5',
    'M9.1 11.8v1.5',
  ],
  star: [
    'M8 2.1 9.85 5.85l4.15.6-3 2.92.71 4.13L8 11.55l-3.71 1.95.71-4.13-3-2.92 4.15-.6Z',
  ],
  pig: [
    'M3.2 5.4 2.1 3.1l2.75.95',
    'M12.8 5.4 13.9 3.1l-2.75.95',
    'M8 3.6c-3 0-5.1 2.05-5.1 4.85S5 13.3 8 13.3s5.1-2.05 5.1-4.85S11 3.6 8 3.6Z',
    'M5.75 7.25h.01',
    'M10.25 7.25h.01',
    'M8 8.35c-1.55 0-2.7.72-2.7 1.65S6.45 11.65 8 11.65s2.7-.72 2.7-1.65S9.55 8.35 8 8.35Z',
    'M7.05 10h.01',
    'M8.95 10h.01',
  ],
  clown: [
    'M5.1 4.35C5.1 2.7 6.3 2 8 2s2.9.7 2.9 2.35',
    'M3.1 6.15a1.55 1.55 0 1 0 0 3.1',
    'M12.9 6.15a1.55 1.55 0 1 1 0 3.1',
    'M8 4.1c-2.8 0-4.85 2.05-4.85 4.75S5.2 13.6 8 13.6s4.85-2.05 4.85-4.75S10.8 4.1 8 4.1Z',
    'M5.55 7.15c.25-.45.75-.45 1 0',
    'M9.45 7.15c.25-.45.75-.45 1 0',
    'M8 8.15a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Z',
    'M5.65 11.1c.65.9 1.45 1.3 2.35 1.3s1.7-.4 2.35-1.3',
  ],
}

export function isAwardIconId(value: unknown): value is AwardIconId {
  return typeof value === 'string' && VALID_AWARD_ICON_SET.has(value as AwardIconId)
}

export function normalizeAwardIcon(value: unknown): AwardIconId {
  return isAwardIconId(value) ? value : DEFAULT_AWARD_ICON
}
