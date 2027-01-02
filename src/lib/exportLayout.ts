import type {
  CustomAwardDef,
  EventImageAttachment,
  FactionId,
  Match,
  PhaseKind,
  RoleDef,
} from '@/domain'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import {
  formatPhaseEnLabel,
  formatPhaseLabel,
  readMatchCustomScriptAuthor,
  readMatchDemonBluffs,
} from '@/domain'
import {
  expandLogTextPlain,
  formatPlayerPlain,
  logMentionColor,
  parseLogText,
  resolveOfficialSpecialRoleName,
  resolvePlayerMentionColor,
  stripTextColorMarkup,
  type PlayerWithAlignment,
} from './customTextCompose'
import {
  deriveLivePlayerStatuses,
  formatPlayerStatusTags,
  type PlayerLiveStatus,
} from './playerStatusSync'
import type { StatusColorSpec } from './statusColors'
import {
  derivePlayerTimeline,
  resolveGainedAbilityTags,
} from './playerTimeline'
import { readEventImages } from './imageAttachments'
import { groupMatchAwards, type GroupedMatchAward } from './customAwards'
import { GROUP_EXPORT_HIGHLIGHT_KEYWORDS } from './groupHighlight'
import {
  localizeRoleDef,
  localizeScriptAuthor,
  localizeScriptLogoUrl,
  localizeScriptName,
  localizeScriptRoles,
} from './roleLocalization'
import {
  CLASSIC_EXPORT_PALETTE,
  getExportPalette,
  normalizeLogDisplayStyle,
  normalizeLongImageStyle,
  type ExportPalette,
  type ExportTheme,
  type LogDisplayStyleConfig,
  type LongImageStyleConfig,
} from './exportStyle'
import {
  parseStructuredList,
  type StructuredListKind,
} from './structuredListFormat'

/** Reference palette faithfully matching the exported replay long image. */
export const EXPORT_PALETTE = CLASSIC_EXPORT_PALETTE

export type ExportDeathState = 'dead' | 'fake-dead' | 'living-corpse'

export type ExportInlineRun =
  | {
      kind: 'text'
      text: string
      color: string
      bold?: boolean
      badgeKind?: 'claim' | 'proxy'
    }
  | {
      kind: 'role'
      role: RoleDef
      label: string
      color: string
      hideIcon?: boolean
    }
  | {
      kind: 'player'
      player: PlayerWithAlignment
      role?: RoleDef
      label: string
      color: string
      dead?: boolean
      deathState?: ExportDeathState
      showShroud?: boolean
      hideIcon?: boolean
      gainedAbilityTags?: Array<{ label: string; color: string }>
      statusLabels?: string[]
      statusTags?: Array<{ label: string; color: string }>
    }

export interface ExportStructuredRow {
  leftRuns: ExportInlineRun[]
  connectorRuns: ExportInlineRun[]
  rightRuns: ExportInlineRun[]
}

export interface ExportStructuredList {
  kind: StructuredListKind
  headerRuns?: ExportInlineRun[]
  rows: ExportStructuredRow[]
  footerRuns?: ExportInlineRun[]
}

export interface ExportRoundTableSeat {
  playerId: string
  seatIndex: number
  name: string
  role?: RoleDef
  /** Cognitive-override actual role rendered as the bottom-right corner badge. */
  overrideRole?: RoleDef
  /** Angle in radians starting at 12 o'clock (-π/2) going clockwise. */
  angle: number
}

export interface ExportEventItem {
  id: string
  text: string
  plainText: string
  runs: ExportInlineRun[]
  structuredList?: ExportStructuredList
  images: EventImageAttachment[]
  mutedBase: boolean
}

export interface ExportPhaseSection {
  id: string
  kind: PhaseKind
  zhLabel: string
  enLabel: string
  background: string
  events: ExportEventItem[]
}

export interface ExportDocument {
  locale: AppLocale
  scriptName: string
  scriptAuthor?: string
  logoUrl?: string
  seats: ExportRoundTableSeat[]
  demonBluffs?: RoleDef[]
  awards?: GroupedMatchAward[]
  phases: ExportPhaseSection[]
  theme: ExportTheme
  palette: ExportPalette
  style: LongImageStyleConfig
}

const CUSTOM_ALIGNMENT_EXPORT_HEX: Record<string, string> = {
  'var(--align-custom-1)': '#15803d',
  'var(--align-custom-2)': '#b45309',
  'var(--align-custom-3)': '#7c3aed',
  'var(--align-custom-4)': '#0f766e',
  'var(--align-custom-5)': '#be185d',
  'var(--align-custom-6)': '#4d7c0f',
  'var(--align-custom-7)': '#c2410c',
  'var(--align-custom-8)': '#4338ca',
}

/** Resolve CSS custom properties or faction colors into concrete hex/hsl colors for Canvas 2D. */
export function resolveExportColor(
  color: string | undefined,
  fallback: string = EXPORT_PALETTE.bodyText,
  palette: ExportPalette = EXPORT_PALETTE,
): string {
  if (!color) return fallback
  const trimmed = color.trim()
  if (!trimmed) return fallback
  if (trimmed === 'var(--good)') return palette.goodBlue
  if (trimmed === 'var(--evil)') return palette.evilRed
  const mapped = CUSTOM_ALIGNMENT_EXPORT_HEX[trimmed]
  if (mapped) return mapped
  // Never pass an unresolved CSS custom property to Canvas 2D (Canvas ignores it and keeps prior fillStyle).
  if (trimmed.startsWith('var(')) {
    return fallback
  }
  return trimmed
}

/** Concrete hex color for a role faction on the light-background export bands. */
export function exportFactionColor(
  faction?: FactionId,
  palette: ExportPalette = EXPORT_PALETTE,
): string {
  if (!faction || faction === 'unknown') return palette.bodyText
  if (faction === 'townsfolk' || faction === 'outsider') {
    return palette.goodBlue
  }
  if (faction === 'minion' || faction === 'demon') {
    return palette.evilRed
  }
  if (faction === 'traveler') return palette.travelerPurple
  if (faction === 'fabled') return palette.fabledGold
  if (faction === 'loric') return palette.loricTeal
  return palette.bodyText
}

/** Detect summary/report lines rendered in softer gray text like the reference image. */
export function isMutedReportLine(text: string): boolean {
  const trimmed = stripTextColorMarkup(text).trim()
  if (!trimmed) return false
  return (
    trimmed.startsWith('昨晚') ||
    trimmed.startsWith('昨天夜里') ||
    trimmed.startsWith('当前场上共有') ||
    trimmed.startsWith('当前场上存活玩家') ||
    trimmed.startsWith('当前场上已无存活玩家') ||
    trimmed.startsWith('尚未经历夜晚阶段') ||
    trimmed.startsWith('场上 ') ||
    trimmed.startsWith('Last night') ||
    trimmed.startsWith('Currently ') ||
    trimmed.startsWith('Alive players') ||
    trimmed.startsWith('No players are currently alive') ||
    trimmed.startsWith('No night phase') ||
    trimmed.startsWith('On table:') ||
    trimmed.startsWith('Today’s voters') ||
    trimmed.startsWith("Today's voters") ||
    trimmed.startsWith("Today's votes") ||
    trimmed.startsWith('No nominations')
  )
}

const EXPORT_BADGE_TAG_RE = /(【声称】|\[Claimed\])|(【代报】|\[Proxy\])/gi
const EXPORT_CLAIM_BADGE_COLOR = '#35536B'
const EXPORT_PROXY_BADGE_COLOR = '#8B5E1A'
const EXPORT_FAKE_DEAD_TAG_COLOR = '#7c5a2a'
const EXPORT_LIVING_CORPSE_TAG_COLOR = '#7c2d52'

type LiveStatusWithDeathVariants = PlayerLiveStatus & {
  fakeDead?: boolean
  livingCorpse?: boolean
}

function resolveExportDeathState(
  status?: PlayerLiveStatus,
): ExportDeathState | undefined {
  const s = status as LiveStatusWithDeathVariants | undefined
  if (!s) return undefined
  if (s.dead) return 'dead'
  if (s.fakeDead) return 'fake-dead'
  if (s.livingCorpse) return 'living-corpse'
  return undefined
}

function splitHighlightedPlainText(
  text: string,
  baseColor: string,
  customAlignmentColors: ReadonlyMap<string, string>,
  palette: ExportPalette = EXPORT_PALETTE,
): ExportInlineRun[] {
  if (!text) return []

  // First peel `【声称】`/`[Claimed]` and `【代报】`/`[Proxy]` into explicit badge runs.
  EXPORT_BADGE_TAG_RE.lastIndex = 0
  if (EXPORT_BADGE_TAG_RE.test(text)) {
    EXPORT_BADGE_TAG_RE.lastIndex = 0
    const badgeSplit: ExportInlineRun[] = []
    let last = 0
    let match: RegExpExecArray | null
    while ((match = EXPORT_BADGE_TAG_RE.exec(text)) !== null) {
      if (match.index > last) {
        badgeSplit.push(
          ...splitHighlightedPlainText(
            text.slice(last, match.index),
            baseColor,
            customAlignmentColors,
            palette,
          ),
        )
      }
      if (match[1]) {
        badgeSplit.push({
          kind: 'text',
          text: match[1],
          color: EXPORT_CLAIM_BADGE_COLOR,
          bold: true,
          badgeKind: 'claim',
        })
      } else if (match[2]) {
        badgeSplit.push({
          kind: 'text',
          text: match[2],
          color: EXPORT_PROXY_BADGE_COLOR,
          bold: true,
          badgeKind: 'proxy',
        })
      }
      last = match.index + match[0].length
    }
    if (last < text.length) {
      badgeSplit.push(
        ...splitHighlightedPlainText(
          text.slice(last),
          baseColor,
          customAlignmentColors,
          palette,
        ),
      )
    }
    return badgeSplit
  }

  const keywords: Array<{ word: string; color: string; asciiWord?: boolean }> = [
    ...GROUP_EXPORT_HIGHLIGHT_KEYWORDS.map((k) => ({
      word: k.word,
      color:
        k.kind === 'all'
          ? palette.allPlayersGreen
          : k.kind === 'evil'
            ? palette.evilRed
            : k.kind === 'good'
              ? palette.goodBlue
              : palette.fabledGold,
      asciiWord: k.asciiWord,
    })),
    { word: '善良阵营', color: palette.goodBlue },
    { word: '邪恶阵营', color: palette.evilRed },
    { word: 'Good team', color: palette.goodBlue, asciiWord: true },
    { word: 'Evil team', color: palette.evilRed, asciiWord: true },
    { word: 'Good alignment', color: palette.goodBlue, asciiWord: true },
    { word: 'Evil alignment', color: palette.evilRed, asciiWord: true },
  ]
  for (const [label, color] of customAlignmentColors.entries()) {
    if (label.trim().length > 0) {
      keywords.push({
        word: label,
        color: resolveExportColor(color, baseColor, palette),
      })
    }
  }
  keywords.sort((a, b) => b.word.length - a.word.length)

  const lowerText = text.toLowerCase()
  const compiled = keywords.map((k) => ({
    ...k,
    lower: k.word.toLowerCase(),
    ascii: Boolean(k.asciiWord),
  }))
  const asciiLetter = /[A-Za-z]/
  const matchAt = (pos: number, k: (typeof compiled)[number]) => {
    if (k.ascii) {
      if (!lowerText.startsWith(k.lower, pos)) return false
      const prev = pos > 0 ? text[pos - 1]! : ''
      const next = pos + k.word.length < text.length ? text[pos + k.word.length]! : ''
      if (prev && asciiLetter.test(prev)) return false
      if (next && asciiLetter.test(next)) return false
      return true
    }
    return text.startsWith(k.word, pos)
  }

  const runs: ExportInlineRun[] = []
  let plainStart = 0
  let i = 0
  while (i < text.length) {
    const hit = compiled.find((k) => matchAt(i, k))
    if (hit) {
      if (i > plainStart) {
        runs.push({ kind: 'text', text: text.slice(plainStart, i), color: baseColor })
      }
      runs.push({
        kind: 'text',
        text: text.slice(i, i + hit.word.length),
        color: hit.color,
      })
      i += hit.word.length
      plainStart = i
      continue
    }
    i += 1
  }
  if (plainStart < text.length) {
    runs.push({ kind: 'text', text: text.slice(plainStart), color: baseColor })
  }
  return runs
}

/**
 * Parse a single event's text into colored inline runs (players, roles, keywords,
 * and plain runs) matching the reference long-image styling.
 */
export function buildEventRichRuns(
  text: string,
  ctx: {
    roles: readonly RoleDef[]
    players: readonly PlayerWithAlignment[]
  },
  customAlignmentColors: ReadonlyMap<string, string> = new Map(),
  playerStatuses?: ReadonlyMap<string, PlayerLiveStatus>,
  customStatusColors?: ReadonlyMap<string, StatusColorSpec>,
  options?: {
    palette?: ExportPalette
    displayStyle?: Partial<LogDisplayStyleConfig>
    locale?: AppLocale
  },
): ExportInlineRun[] {
  if (!text) return []
  const locale = options?.locale ?? getCurrentLocale()
  const palette = options?.palette ?? EXPORT_PALETTE
  const displayStyle = normalizeLogDisplayStyle(options?.displayStyle)
  const mutedBase = isMutedReportLine(text)
  const baseColor = mutedBase ? palette.mutedText : palette.bodyText
  const segments = parseLogText(text, ctx)
  const runs: ExportInlineRun[] = []

  for (const seg of segments) {
    if (seg.kind === 'text') {
      if (seg.color) {
        runs.push({
          kind: 'text',
          text: seg.value,
          color: resolveExportColor(seg.color, baseColor, palette),
          bold: true,
        })
        continue
      }
      runs.push(
        ...splitHighlightedPlainText(
          seg.value,
          baseColor,
          customAlignmentColors,
          palette,
        ),
      )
      continue
    }
    if (seg.kind === 'role') {
      const color = resolveExportColor(
        logMentionColor(seg.role.faction),
        exportFactionColor(seg.role.faction, palette),
        palette,
      )
      const locRoleBase = localizeRoleDef(seg.role, locale)
      const specialName =
        seg.role.source === 'official' &&
        (seg.role.faction === 'fabled' || seg.role.faction === 'loric')
          ? resolveOfficialSpecialRoleName(seg.role.id, locale)
          : undefined
      const locRole = specialName ? { ...locRoleBase, name: specialName } : locRoleBase
      runs.push({
        kind: 'role',
        role: locRole,
        label: locRole.name,
        color,
        ...(!displayStyle.showInlineRoleIcons ? { hideIcon: true } : {}),
      })
      continue
    }
    // player mention
    const displayRoleRaw = seg.role ?? seg.overrideRole
    const displayRole = displayRoleRaw
      ? localizeRoleDef(displayRoleRaw, locale)
      : undefined
    const trueRole = seg.overrideRole ?? seg.role
    const resolved = resolvePlayerMentionColor(
      trueRole,
      seg.player.alignment,
      seg.player.alignmentColor,
    )
    const color = resolveExportColor(resolved, baseColor, palette)
    const liveStatus = playerStatuses?.get(seg.player.id)
    const rawDeathState = resolveExportDeathState(liveStatus)
    const effectiveDeathState =
      displayStyle.deathMarkerStyle === 'none' ? undefined : rawDeathState
    const effectiveDead = effectiveDeathState === 'dead'
    const hideShroud =
      Boolean(effectiveDeathState) &&
      displayStyle.deathMarkerStyle === 'strike-only'
    const gainedAbilityTags = displayStyle.showPlayerStatusTags
      ? resolveGainedAbilityTags(seg.player.gainedAbilities, ctx.roles, locale).map(
          (tag) => ({
            label: tag.label,
            color: tag.role
              ? resolveExportColor(
                  logMentionColor(tag.role.faction),
                  exportFactionColor(tag.role.faction, palette),
                  palette,
                )
              : palette.customAbilityInk,
          }),
        )
      : []
    const coloredTags = displayStyle.showPlayerStatusTags
      ? formatPlayerStatusTags(liveStatus, customStatusColors, locale)
      : []
    const statusLabels = coloredTags.map((t) => t.label)
    const statusTags = coloredTags.map((t) => ({
      label: t.label,
      color: t.color.text,
    }))
    if (
      effectiveDeathState === 'fake-dead' &&
      !statusLabels.includes('假死') &&
      !statusLabels.includes('Fake Dead')
    ) {
      const label = locale === 'en' ? 'Fake Dead' : '假死'
      statusLabels.unshift(label)
      statusTags.unshift({ label, color: EXPORT_FAKE_DEAD_TAG_COLOR })
    } else if (
      effectiveDeathState === 'living-corpse' &&
      !statusLabels.includes('活尸') &&
      !statusLabels.includes('Living Corpse')
    ) {
      const label = locale === 'en' ? 'Living Corpse' : '活尸'
      statusLabels.unshift(label)
      statusTags.unshift({ label, color: EXPORT_LIVING_CORPSE_TAG_COLOR })
    }
    runs.push({
      kind: 'player',
      player: seg.player,
      role: displayRole,
      label: formatPlayerPlain(seg.player, seg.role, seg.overrideRole, locale),
      color,
      ...(effectiveDead ? { dead: true } : {}),
      ...(effectiveDeathState ? { deathState: effectiveDeathState } : {}),
      ...(hideShroud ? { showShroud: false } : {}),
      ...(!displayStyle.showInlineRoleIcons ? { hideIcon: true } : {}),
      ...(gainedAbilityTags.length > 0 ? { gainedAbilityTags } : {}),
      ...(statusLabels.length > 0 ? { statusLabels, statusTags } : {}),
    })
  }

  return runs
}

/** Build the complete pure view model for both ExportPanel preview and Canvas PNG export. */
export function buildExportDocument(
  match: Match,
  styleOverride?: Partial<LongImageStyleConfig>,
  locale: AppLocale = getCurrentLocale(),
  customAwards?: readonly CustomAwardDef[],
): ExportDocument {
  const style = normalizeLongImageStyle(styleOverride)
  const palette = getExportPalette(style.exportTheme)
  const timeline = derivePlayerTimeline(match)
  const statusSync = deriveLivePlayerStatuses(match, timeline)
  const localizedRoles = localizeScriptRoles(match.script.roles, locale)
  const localizedRoleById = new Map(localizedRoles.map((r) => [r.id, r]))
  const sortedInitial = timeline.initialPlayers
    .slice()
    .sort((a, b) => a.seatIndex - b.seatIndex)
  const seatCount = Math.max(sortedInitial.length, 1)

  const seats: ExportRoundTableSeat[] = sortedInitial.map((player, i) => ({
    playerId: player.id,
    seatIndex: player.seatIndex,
    name: player.name,
    role: player.roleId ? localizedRoleById.get(player.roleId) : undefined,
    overrideRole: player.cognitiveOverrideRoleId
      ? localizedRoleById.get(player.cognitiveOverrideRoleId)
      : undefined,
    angle: (Math.PI * 2 * i) / seatCount - Math.PI / 2,
  }))

  const phases: ExportPhaseSection[] = []
  for (const phase of match.phases) {
    const rawEvents = match.events.filter((e) => e.phaseId === phase.id)
    if (rawEvents.length === 0 && phase.kind === 'setup' && match.phases.length > 1) {
      continue
    }

    const items: ExportEventItem[] = rawEvents.map((event) => {
      const eventPlayers =
        timeline.playersBeforeEvent.get(event.id) ?? timeline.initialPlayers
      const rawText = event.text ?? ''
      const images = readEventImages(event)
      const displayText =
        rawText.trim().length > 0
          ? rawText
          : images.length > 0
            ? ''
            : event.typeId
      const ctx = { roles: match.script.roles, players: eventPlayers }
      const eventStatuses = statusSync.statusBeforeEvent.get(event.id)
      const richOpts = { palette, displayStyle: style, locale }
      const parsedStructured = parseStructuredList(displayText)
      const structuredList: ExportStructuredList | undefined = parsedStructured
        ? {
            kind: parsedStructured.kind,
            ...(parsedStructured.headerText
              ? {
                  headerRuns: buildEventRichRuns(
                    parsedStructured.headerText,
                    ctx,
                    timeline.customAlignmentColors,
                    eventStatuses,
                    statusSync.customStatusColors,
                    richOpts,
                  ),
                }
              : {}),
            rows: parsedStructured.rows.map((row) => ({
              leftRuns: buildEventRichRuns(
                row.leftText,
                ctx,
                timeline.customAlignmentColors,
                eventStatuses,
                statusSync.customStatusColors,
                richOpts,
              ),
              connectorRuns: buildEventRichRuns(
                row.connectorText,
                ctx,
                timeline.customAlignmentColors,
                eventStatuses,
                statusSync.customStatusColors,
                {
                  ...richOpts,
                  palette: { ...palette, bodyText: palette.mutedText },
                },
              ),
              rightRuns: buildEventRichRuns(
                row.rightText,
                ctx,
                timeline.customAlignmentColors,
                eventStatuses,
                statusSync.customStatusColors,
                richOpts,
              ),
            })),
            ...(parsedStructured.footerText
              ? {
                  footerRuns: buildEventRichRuns(
                    parsedStructured.footerText,
                    ctx,
                    timeline.customAlignmentColors,
                    eventStatuses,
                    statusSync.customStatusColors,
                    richOpts,
                  ),
                }
              : {}),
          }
        : undefined
      return {
        id: event.id,
        text: displayText,
        plainText: expandLogTextPlain(displayText, ctx, locale),
        runs: buildEventRichRuns(
          displayText,
          ctx,
          timeline.customAlignmentColors,
          eventStatuses,
          statusSync.customStatusColors,
          richOpts,
        ),
        ...(structuredList ? { structuredList } : {}),
        images,
        mutedBase: isMutedReportLine(displayText),
      }
    })

    phases.push({
      id: phase.id,
      kind: phase.kind,
      zhLabel: formatPhaseLabel(phase.kind, phase.index, locale),
      enLabel: formatPhaseEnLabel(phase.kind, phase.index),
      background:
        phase.kind === 'night'
          ? palette.phaseNightGray
          : palette.phaseWhite,
      events: items,
    })
  }

  const customAuthor = readMatchCustomScriptAuthor(match)
  const resolvedAuthor = customAuthor || localizeScriptAuthor(match.script, locale)
  const demonBluffs = style.showDemonBluffs
    ? readMatchDemonBluffs(match)
        .map((roleId) => localizedRoleById.get(roleId))
        .filter((r): r is RoleDef => Boolean(r))
    : []
  const awards = style.showMatchAwards
    ? groupMatchAwards(match, customAwards ?? [], locale)
    : []

  return {
    locale,
    scriptName: localizeScriptName(match.script, locale),
    scriptAuthor: resolvedAuthor?.trim() || undefined,
    logoUrl: localizeScriptLogoUrl(match.script, locale),
    seats,
    ...(demonBluffs.length > 0 ? { demonBluffs } : {}),
    ...(awards.length > 0 ? { awards } : {}),
    phases,
    theme: style.exportTheme,
    palette,
    style,
  }
}
