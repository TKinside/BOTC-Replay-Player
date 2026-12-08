export type SeatingViewMode = 'circle' | 'list'

export type SeatingCircleSizeMode = 'full' | 'embedded' | 'compact'

export interface SeatingCircleGeometry {
  radius: number
  tokenWidth: string
  iconSize: number
  minHeight: number
  badgeSize: number
  compactText: boolean
  centerSizeClass: string
}

/**
 * Resolve default view mode for SeatingStatusPanel:
 * - desktop sidebar ('panel') -> circular Grimoire ('circle')
 * - mobile bottom drawer ('sheet') -> two-column list ('list')
 */
export function getDefaultSeatingViewMode(
  variant: 'panel' | 'sheet',
): SeatingViewMode {
  return variant === 'sheet' ? 'list' : 'circle'
}

/**
 * Pure circular seating geometry scale for 'full' (圆桌 tab),
 * 'embedded' (编写日志 sidebar), and 'compact' (mobile sheet circular view).
 */
export function computeSeatingCircleGeometry(
  playerCount: number,
  mode: SeatingCircleSizeMode,
): SeatingCircleGeometry {
  if (mode === 'compact') {
    if (playerCount <= 8) {
      return {
        radius: 37.5,
        tokenWidth: '4.1rem',
        iconSize: 32,
        minHeight: 270,
        badgeSize: 22,
        compactText: true,
        centerSizeClass: 'size-[33%] min-w-[5.75rem] min-h-[5.75rem]',
      }
    }
    if (playerCount <= 12) {
      return {
        radius: 39.5,
        tokenWidth: '3.75rem',
        iconSize: 29,
        minHeight: 280,
        badgeSize: 20,
        compactText: true,
        centerSizeClass: 'size-[31%] min-w-[5.5rem] min-h-[5.5rem]',
      }
    }
    return {
      radius: 41,
      tokenWidth: '3.35rem',
      iconSize: 26,
      minHeight: 290,
      badgeSize: 19,
      compactText: true,
      centerSizeClass: 'size-[29%] min-w-[5rem] min-h-[5rem]',
    }
  }

  if (mode === 'embedded') {
    if (playerCount <= 6) {
      return {
        radius: 37,
        tokenWidth: '4.5rem',
        iconSize: 38,
        minHeight: 300,
        badgeSize: 25,
        compactText: false,
        centerSizeClass: 'size-[34%] min-w-[6.75rem] min-h-[6.75rem]',
      }
    }
    if (playerCount <= 12) {
      return {
        radius: 40.5,
        tokenWidth: '4.05rem',
        iconSize: 34,
        minHeight: 310,
        badgeSize: 24,
        compactText: true,
        centerSizeClass: 'size-[32%] min-w-[6.25rem] min-h-[6.25rem]',
      }
    }
    if (playerCount <= 15) {
      return {
        radius: 41,
        tokenWidth: '3.8rem',
        iconSize: 31,
        minHeight: 320,
        badgeSize: 22,
        compactText: true,
        centerSizeClass: 'size-[31%] min-w-[6rem] min-h-[6rem]',
      }
    }
    return {
      radius: 41.8,
      tokenWidth: '3.5rem',
      iconSize: 28,
      minHeight: 320,
      badgeSize: 20,
      compactText: true,
      centerSizeClass: 'size-[29%] min-w-[5.5rem] min-h-[5.5rem]',
    }
  }

  if (playerCount <= 6) {
    return {
      radius: 37.5,
      tokenWidth: '4.9rem',
      iconSize: 42,
      minHeight: 320,
      badgeSize: 26,
      compactText: false,
      centerSizeClass: 'size-[37%] min-w-[10rem] min-h-[10rem]',
    }
  }
  if (playerCount <= 12) {
    return {
      radius: 39.5,
      tokenWidth: '4.9rem',
      iconSize: 42,
      minHeight: 320,
      badgeSize: 26,
      compactText: false,
      centerSizeClass: 'size-[37%] min-w-[10rem] min-h-[10rem]',
    }
  }
  return {
    radius: 41.5,
    tokenWidth: '4.1rem',
    iconSize: 38,
    minHeight: 320,
    badgeSize: 24,
    compactText: true,
    centerSizeClass: 'size-[35%] min-w-[9rem] min-h-[9rem]',
  }
}
