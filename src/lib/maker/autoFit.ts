import { getMakerTheme, scaleInsetForDimensions, type MakerThemeInset } from './themes'
import {
  DEFAULT_MAKER_DESIGN,
  hydrateMakerDesign,
  resolveCanvasDimensions,
  type ColumnBalanceMode,
  type MakerDesignConfig,
  type MakerRoleItem,
} from './types'

export interface AutoFitMetrics {
  nameFontSize: number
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
  nameFontSize: number,
  fontSize: number,
  lineHeight: number,
  iconSize: number,
  iconGap: number,
  colWidth: number,
  rowGap: number,
  cardPadY: number,
): number {
  const iconSpace = iconSize > 0 ? iconSize + iconGap + 7 : 7
  const textWidth = Math.max(120, colWidth - iconSpace)
  const charsPerLine = Math.max(10, Math.floor(textWidth / (fontSize * 0.96)))
  const abilityLines = Math.max(1, Math.ceil((role.ability?.length || 12) / charsPerLine))
  const jinxLines = (role.jinxes ?? []).reduce(
    (sum, j) => sum + Math.max(1, Math.ceil((j.reason.length + j.targetName.length + 5) / charsPerLine)),
    0,
  )
  const nameLine = nameFontSize * 1.24
  const bodyHeight = abilityLines * fontSize * lineHeight + jinxLines * fontSize * 1.2
  return Math.max(iconSize + cardPadY * 2, nameLine + bodyHeight + cardPadY * 2 + 2) + rowGap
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
  rawDesign: MakerDesignConfig,
): AutoFitMetrics {
  const design = rawDesign.roleStyle && rawDesign.elements ? rawDesign : hydrateMakerDesign(rawDesign)
  const dims = resolveCanvasDimensions(design.layout)
  const theme = getMakerTheme(design.themeId)
  const baseInset = scaleInsetForDimensions(theme.frontContentInset, dims.widthPx, dims.heightPx)
  const marginScale = Math.max(0.6, Math.min(1.3, design.veilMarginScale ?? 1))
  const contentInset: MakerThemeInset = {
    top: Math.max(18, Math.round(baseInset.top * marginScale)),
    right: Math.max(20, Math.round(baseInset.right * marginScale)),
    bottom: Math.max(16, Math.round(baseInset.bottom * marginScale)),
    left: Math.max(20, Math.round(baseInset.left * marginScale)),
  }
  const singleColumn = dims.singleColumn
  const visibleRoles = roles.filter((r) => {
    if (r.movedToTopNotice) return false
    if (r.team === 'traveler' && !design.layout.showTravelersOnFront) return false
    return true
  })

  const roleStyle = design.roleStyle ?? DEFAULT_MAKER_DESIGN.roleStyle
  const elements = design.elements ?? DEFAULT_MAKER_DESIGN.elements
  const cardPadY = Math.max(1, Math.min(8, roleStyle.cardPadY))
  const nameDelta = Math.max(-1, Math.min(5, roleStyle.nameSizeDelta))
  const abilityDelta = Math.max(-2.5, Math.min(4.5, roleStyle.abilitySizeDelta))
  const showIcons = roleStyle.showIcons !== false
  const iconGap = Math.max(2, Math.min(18, roleStyle.iconGap ?? 7))
  const secGapDelta = Math.max(-6, Math.min(16, roleStyle.sectionGapDelta ?? 0))
  const divBottomExtra = Math.max(0, Math.min(16, roleStyle.dividerBottomGap ?? 5))

  const stripW = Math.max(36, Math.min(72, design.nightOrder.stripWidth ?? 50))
  const leftStripW = design.components.showNightStrips && design.nightOrder.showFirstNightStrip !== false ? stripW : 0
  const rightStripW = design.components.showNightStrips && design.nightOrder.showOtherNightStrip !== false ? stripW : 0
  const sideStripWidth = leftStripW + rightStripW
  const contentWidth = Math.max(260, dims.widthPx - sideStripWidth - contentInset.left - contentInset.right)
  const colGap = singleColumn ? 0 : Math.max(10, Math.min(32, design.layout.colGap))
  const colWidth = singleColumn ? contentWidth : (contentWidth - colGap) / 2

  const logoTopExtra = elements.logo.position === 'top' ? Math.min(64, Math.round(elements.logo.size * 0.65)) : 0
  const noticeReserve =
    design.components.showTopNotice && elements.topNotice.position !== 'top-right' ? 66 : 0
  const mechanicsReserve = design.components.showBottomHints
    ? elements.mechanics.mode === 'card'
      ? Math.max(84, Math.ceil(Math.max(1, design.components.bottomHintTags.length) / 2) * 32 + 30)
      : 42
    : 0
  const headerReserve = contentInset.top + 106 + logoTopExtra + noticeReserve
  const footerReserve = contentInset.bottom + mechanicsReserve + (design.components.showFooterCredit ? 24 : 0) + 18
  const availHeight = Math.max(240, dims.heightPx - headerReserve - footerReserve)

  const teamSet = new Set(visibleRoles.map((r) => r.team))
  const dividerExtra = Math.max(0, divBottomExtra - 5)
  const sectionOverhead = Math.max(1, teamSet.size) * ((singleColumn ? 30 : 28) + dividerExtra + Math.max(0, secGapDelta))
  const cardExtraPad = roleStyle.cardStyle === 'framed-card' || roleStyle.cardStyle === 'ribbon' ? cardPadY + 2 : cardPadY

  const measureTotalHeight = (
    nameFs: number,
    bodyFs: number,
    lh: number,
    icSize: number,
    rGap: number,
  ): number => {
    const effIc = showIcons ? icSize : 0
    let total = 0
    for (const team of ['townsfolk', 'outsider', 'minion', 'demon', 'traveler', 'fabled', 'loric'] as const) {
      const group = visibleRoles.filter((r) => r.team === team)
      if (group.length === 0) continue
      const [left, right] = splitRolesIntoColumns(group, design.layout.columnBalance, singleColumn)
      const leftH = left.reduce((s, r) => s + estimateRoleHeight(r, nameFs, bodyFs, lh, effIc, iconGap, colWidth, rGap, cardExtraPad), 0)
      const rightH = right.reduce((s, r) => s + estimateRoleHeight(r, nameFs, bodyFs, lh, effIc, iconGap, colWidth, rGap, cardExtraPad), 0)
      total += Math.max(leftH, rightH)
    }
    return total + sectionOverhead
  }

  if (!design.layout.autoFit) {
    const fs = Math.max(7.5, Math.min(18, design.layout.fontSize))
    const nameFs = Math.max(8.5, Math.min(22, Math.round((fs + nameDelta) * 10) / 10))
    const icSize = showIcons
      ? Math.round(fs * 2.85 * Math.max(0.6, Math.min(1.5, design.layout.iconScale)))
      : 0
    const lh = design.layout.lineHeight
    const rGap = design.layout.rowGap
    const estH = measureTotalHeight(nameFs, fs, lh, icSize, rGap)
    return {
      nameFontSize: nameFs,
      fontSize: fs,
      iconSize: icSize,
      lineHeight: lh,
      rowGap: rGap,
      colGap,
      headerPadTop: contentInset.top,
      contentInset,
      sectionGap: Math.max(2, 10 + secGapDelta),
      singleColumn,
      estimatedOverflow: estH > availHeight,
    }
  }

  const candidates = [14.5, 13.8, 13.2, 12.6, 12.0, 11.4, 10.8, 10.2, 9.6, 9.1, 8.6, 8.2]
  let chosenBase = 8.2
  let chosenLh = 1.22
  let chosenGap = 2
  let foundFit = false

  for (const fs of candidates) {
    const lineHeight = fs >= 12 ? 1.38 : fs >= 10.5 ? 1.32 : 1.26
    const rowGap = fs >= 12 ? 6 : fs >= 10 ? 4 : 2.5
    const iconSize = showIcons
      ? Math.round(fs * 2.8 * Math.max(0.7, Math.min(1.4, design.layout.iconScale)))
      : 0
    const nameFs = Math.max(8.5, Math.min(22, Math.round((fs + nameDelta) * 10) / 10))
    if (measureTotalHeight(nameFs, fs, lineHeight, iconSize, rowGap) <= availHeight) {
      chosenBase = fs
      chosenLh = lineHeight
      chosenGap = rowGap
      foundFit = true
      break
    }
  }

  const effectiveFs = Math.max(7.5, Math.min(18, Math.round((chosenBase + abilityDelta) * 10) / 10))
  const effectiveNameFs = Math.max(8.5, Math.min(22, Math.round((effectiveFs + nameDelta) * 10) / 10))
  const effectiveIconSize = showIcons
    ? Math.round(effectiveFs * 2.8 * Math.max(0.65, Math.min(1.45, design.layout.iconScale)))
    : 0
  const finalEstimatedHeight = measureTotalHeight(
    effectiveNameFs,
    effectiveFs,
    chosenLh,
    effectiveIconSize,
    chosenGap,
  )

  return {
    nameFontSize: effectiveNameFs,
    fontSize: effectiveFs,
    iconSize: effectiveIconSize,
    lineHeight: chosenLh,
    rowGap: chosenGap,
    colGap,
    headerPadTop: contentInset.top,
    contentInset,
    sectionGap: Math.max(2, (foundFit && effectiveFs >= 11 ? 9 : 6) + secGapDelta),
    singleColumn,
    estimatedOverflow: finalEstimatedHeight > availHeight,
  }
}
