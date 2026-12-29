import { getMakerTheme, scaleInsetForDimensions, type MakerThemeInset } from './themes'
import {
  resolveCanvasDimensions,
  type ColumnBalanceMode,
  type MakerDesignConfig,
  type MakerRoleItem,
} from './types'

export interface AutoFitMetrics {
  fontSize: number
  iconSize: number
  lineHeight: number
  rowGap: number
  colGap: number
  headerPadTop: number
  contentInset: MakerThemeInset
  sectionGap: number
  singleColumn: boolean
  estimatedOverflow: boolean
}

function estimateRoleHeight(
  role: MakerRoleItem,
  fontSize: number,
  lineHeight: number,
  iconSize: number,
  colWidth: number,
  rowGap: number,
): number {
  const textWidth = Math.max(120, colWidth - iconSize - 10)
  const charsPerLine = Math.max(10, Math.floor(textWidth / (fontSize * 0.96)))
  const abilityLines = Math.max(1, Math.ceil((role.ability?.length || 12) / charsPerLine))
  const jinxLines = (role.jinxes ?? []).reduce(
    (sum, j) => sum + Math.max(1, Math.ceil((j.reason.length + j.targetName.length + 5) / charsPerLine)),
    0,
  )
  const nameLine = fontSize * 1.32
  const bodyHeight = abilityLines * fontSize * lineHeight + jinxLines * fontSize * 1.2
  return Math.max(iconSize + 4, nameLine + bodyHeight + 4) + rowGap
}

export function splitRolesIntoColumns(
  roles: readonly MakerRoleItem[],
  mode: ColumnBalanceMode,
  singleColumn: boolean,
): [MakerRoleItem[], MakerRoleItem[]] {
  if (singleColumn || roles.length === 0) {
    return [[...roles], []]
  }
  if (roles.length === 1) {
    return [[roles[0]!], []]
  }
  if (mode === 'height_balanced') {
    const weights = roles.map((r) => 22 + (r.ability?.length || 10) * 0.9 + (r.jinxes?.length ?? 0) * 28)
    const total = weights.reduce((a, b) => a + b, 0)
    let acc = 0
    let splitIdx = Math.ceil(roles.length / 2)
    for (let i = 0; i < roles.length; i += 1) {
      acc += weights[i]!
      if (acc >= total * 0.5) {
        splitIdx = Math.max(1, i + 1)
        break
      }
    }
    return [roles.slice(0, splitIdx), roles.slice(splitIdx)]
  }
  // `left_first` and `strict_left` both place extra odd role on the left column
  const splitIdx = mode === 'strict_left'
    ? Math.min(roles.length, Math.ceil(roles.length / 2) + (roles.length >= 6 ? 1 : 0))
    : Math.ceil(roles.length / 2)
  return [roles.slice(0, splitIdx), roles.slice(splitIdx)]
}

/**
 * Compute crisp font-size, icon-size, and spacing metrics so the active role list
 * fits cleanly inside the chosen canvas format without overflowing vertically.
 */
export function computeAutoFitMetrics(
  roles: readonly MakerRoleItem[],
  design: MakerDesignConfig,
): AutoFitMetrics {
  const dims = resolveCanvasDimensions(design.layout)
  const theme = getMakerTheme(design.themeId)
  const contentInset = scaleInsetForDimensions(theme.frontContentInset, dims.widthPx, dims.heightPx)
  const singleColumn = dims.singleColumn
  const visibleRoles = roles.filter((r) => {
    if (r.movedToTopNotice) return false
    if (r.team === 'traveler' && !design.layout.showTravelersOnFront) return false
    return true
  })

  if (!design.layout.autoFit) {
    const fs = Math.max(8, Math.min(18, design.layout.fontSize))
    return {
      fontSize: fs,
      iconSize: Math.round(fs * 2.9 * Math.max(0.6, Math.min(1.5, design.layout.iconScale))),
      lineHeight: design.layout.lineHeight,
      rowGap: design.layout.rowGap,
      colGap: design.layout.colGap,
      headerPadTop: contentInset.top,
      contentInset,
      sectionGap: 10,
      singleColumn,
      estimatedOverflow: false,
    }
  }

  const sideStripWidth = design.components.showNightStrips ? 50 * 2 : 0
  const contentWidth = Math.max(260, dims.widthPx - sideStripWidth - contentInset.left - contentInset.right)
  const colGap = singleColumn ? 0 : Math.max(12, Math.min(26, design.layout.colGap))
  const colWidth = singleColumn ? contentWidth : (contentWidth - colGap) / 2

  const headerReserve = contentInset.top + 96 + (design.components.showTopNotice ? 64 : 0)
  const footerReserve = contentInset.bottom + (design.components.showBottomHints ? 40 : 0) + (design.components.showFooterCredit ? 24 : 0) + 12
  const availHeight = Math.max(260, dims.heightPx - headerReserve - footerReserve)

  // Group count adds small faction header spacing
  const teamSet = new Set(visibleRoles.map((r) => r.team))
  const sectionOverhead = Math.max(1, teamSet.size) * (singleColumn ? 28 : 24)

  const candidates = [14.5, 13.8, 13.2, 12.6, 12.0, 11.4, 10.8, 10.2, 9.6, 9.1, 8.6, 8.2]
  for (const fs of candidates) {
    const lineHeight = fs >= 12 ? 1.38 : fs >= 10.5 ? 1.32 : 1.26
    const rowGap = fs >= 12 ? 6 : fs >= 10 ? 4 : 2.5
    const iconSize = Math.round(fs * 2.85 * Math.max(0.7, Math.min(1.4, design.layout.iconScale)))

    let totalHeight = 0
    for (const team of ['townsfolk', 'outsider', 'minion', 'demon', 'traveler', 'fabled', 'loric'] as const) {
      const group = visibleRoles.filter((r) => r.team === team)
      if (group.length === 0) continue
      const [left, right] = splitRolesIntoColumns(group, design.layout.columnBalance, singleColumn)
      const leftH = left.reduce((s, r) => s + estimateRoleHeight(r, fs, lineHeight, iconSize, colWidth, rowGap), 0)
      const rightH = right.reduce((s, r) => s + estimateRoleHeight(r, fs, lineHeight, iconSize, colWidth, rowGap), 0)
      totalHeight += Math.max(leftH, rightH)
    }

    const withHeaders = totalHeight + sectionOverhead
    if (withHeaders <= availHeight) {
      return {
        fontSize: fs,
        iconSize,
        lineHeight,
        rowGap,
        colGap,
        headerPadTop: contentInset.top,
        contentInset,
        sectionGap: fs >= 11 ? 9 : 6,
        singleColumn,
        estimatedOverflow: false,
      }
    }
  }

  return {
    fontSize: 8.2,
    iconSize: Math.round(23 * Math.max(0.7, Math.min(1.3, design.layout.iconScale))),
    lineHeight: 1.22,
    rowGap: 2,
    colGap,
    headerPadTop: contentInset.top,
    contentInset,
    sectionGap: 5,
    singleColumn,
    estimatedOverflow: true,
  }
}
