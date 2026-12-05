import type {
  EventImageAttachment,
  FactionId,
  Match,
  PhaseKind,
  RoleDef,
} from '@/domain'
import {
  formatPhaseEnLabel,
  formatPhaseLabel,
} from '@/domain'
import { resolveScriptLogoUrl } from '@/adapters/script/townsquareJson'
import {
  expandLogTextPlain,
  formatPlayerPlain,
  logMentionColor,
  parseLogText,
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

/** Reference palette faithfully matching the exported replay long image. */
export const EXPORT_PALETTE = {
  tableBg: '#2b2d30',
  tableBgInner: '#36383d',
  tableBgOuter: '#242629',
  tableNameText: '#ffffff',
  tableLogoFallback: '#f5efe6',
  phaseWhite: '#ffffff',
  phaseNightGray: '#f2f2f2',
  phaseTitle: '#1f2328',
  phaseSubtitle: '#aeb4bc',
  bodyText: '#222529',
  mutedText: '#7d838c',
  goodBlue: '#2b6fd6',
  evilRed: '#c93b3b',
  travelerPurple: '#9333ea',
  fabledGold: '#d99b00',
  loricTeal: '#0d9488',
  statusBracket: '#525866',
  gainedAbilityBracket: '#525866',
  customAbilityInk: '#92400e',
  imageBorder: '#dfe3e8',
} as const

export type ExportInlineRun =
  | { kind: 'text'; text: string; color: string; bold?: boolean }
  | {
      kind: 'role'
      role: RoleDef
      label: string
      color: string
    }
  | {
      kind: 'player'
      player: PlayerWithAlignment
      role?: RoleDef
      label: string
      color: string
      dead?: boolean
      gainedAbilityTags?: Array<{ label: string; color: string }>
      statusLabels?: string[]
      statusTags?: Array<{ label: string; color: string }>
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
  scriptName: string
  scriptAuthor?: string
  logoUrl?: string
  seats: ExportRoundTableSeat[]
  phases: ExportPhaseSection[]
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
): string {
  if (!color) return fallback
  const trimmed = color.trim()
  if (!trimmed) return fallback
  if (trimmed === 'var(--good)') return EXPORT_PALETTE.goodBlue
  if (trimmed === 'var(--evil)') return EXPORT_PALETTE.evilRed
  const mapped = CUSTOM_ALIGNMENT_EXPORT_HEX[trimmed]
  if (mapped) return mapped
  // Never pass an unresolved CSS custom property to Canvas 2D (Canvas ignores it and keeps prior fillStyle).
  if (trimmed.startsWith('var(')) {
    return fallback
  }
  return trimmed
}

/** Concrete hex color for a role faction on the light-background export bands. */
export function exportFactionColor(faction?: FactionId): string {
  if (!faction || faction === 'unknown') return EXPORT_PALETTE.bodyText
  if (faction === 'townsfolk' || faction === 'outsider') {
    return EXPORT_PALETTE.goodBlue
  }
  if (faction === 'minion' || faction === 'demon') {
    return EXPORT_PALETTE.evilRed
  }
  if (faction === 'traveler') return EXPORT_PALETTE.travelerPurple
  if (faction === 'fabled') return EXPORT_PALETTE.fabledGold
  if (faction === 'loric') return EXPORT_PALETTE.loricTeal
  return EXPORT_PALETTE.bodyText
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
    trimmed.startsWith('场上 ')
  )
}

function splitHighlightedPlainText(
  text: string,
  baseColor: string,
  customAlignmentColors: ReadonlyMap<string, string>,
): ExportInlineRun[] {
  if (!text) return []

  const keywords: Array<{ word: string; color: string }> = [
    { word: '说书人', color: EXPORT_PALETTE.goodBlue },
    { word: '善良阵营', color: EXPORT_PALETTE.goodBlue },
    { word: '邪恶阵营', color: EXPORT_PALETTE.evilRed },
  ]
  for (const [label, color] of customAlignmentColors.entries()) {
    if (label.trim().length > 0) {
      keywords.push({
        word: label,
        color: resolveExportColor(color, baseColor),
      })
    }
  }
  keywords.sort((a, b) => b.word.length - a.word.length)

  const runs: ExportInlineRun[] = []
  let i = 0
  while (i < text.length) {
    const rest = text.slice(i)
    const hit = keywords.find((k) => rest.startsWith(k.word))
    if (hit) {
      runs.push({ kind: 'text', text: hit.word, color: hit.color })
      i += hit.word.length
      continue
    }
    let next = text.length
    for (const k of keywords) {
      const at = text.indexOf(k.word, i + 1)
      if (at !== -1 && at < next) next = at
    }
    runs.push({ kind: 'text', text: text.slice(i, next), color: baseColor })
    i = next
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
): ExportInlineRun[] {
  if (!text) return []
  const mutedBase = isMutedReportLine(text)
  const baseColor = mutedBase
    ? EXPORT_PALETTE.mutedText
    : EXPORT_PALETTE.bodyText
  const segments = parseLogText(text, ctx)
  const runs: ExportInlineRun[] = []

  for (const seg of segments) {
    if (seg.kind === 'text') {
      if (seg.color) {
        runs.push({
          kind: 'text',
          text: seg.value,
          color: resolveExportColor(seg.color, baseColor),
          bold: true,
        })
        continue
      }
      runs.push(
        ...splitHighlightedPlainText(
          seg.value,
          baseColor,
          customAlignmentColors,
        ),
      )
      continue
    }
    if (seg.kind === 'role') {
      const color = resolveExportColor(
        logMentionColor(seg.role.faction),
        exportFactionColor(seg.role.faction),
      )
      runs.push({
        kind: 'role',
        role: seg.role,
        label: seg.role.name,
        color,
      })
      continue
    }
    // player mention
    const displayRole = seg.role ?? seg.overrideRole
    const trueRole = seg.overrideRole ?? seg.role
    const resolved = resolvePlayerMentionColor(
      trueRole,
      seg.player.alignment,
      seg.player.alignmentColor,
    )
    const color = resolveExportColor(resolved, baseColor)
    const liveStatus = playerStatuses?.get(seg.player.id)
    const dead = Boolean(liveStatus?.dead)
    const gainedAbilityTags = resolveGainedAbilityTags(
      seg.player.gainedAbilities,
      ctx.roles,
    ).map((tag) => ({
      label: tag.label,
      color: tag.role
        ? resolveExportColor(
            logMentionColor(tag.role.faction),
            exportFactionColor(tag.role.faction),
          )
        : EXPORT_PALETTE.customAbilityInk,
    }))
    const coloredTags = formatPlayerStatusTags(liveStatus, customStatusColors)
    const statusLabels = coloredTags.map((t) => t.label)
    const statusTags = coloredTags.map((t) => ({
      label: t.label,
      color: t.color.text,
    }))
    runs.push({
      kind: 'player',
      player: seg.player,
      role: displayRole,
      label: formatPlayerPlain(seg.player, seg.role, seg.overrideRole),
      color,
      ...(dead ? { dead: true } : {}),
      ...(gainedAbilityTags.length > 0 ? { gainedAbilityTags } : {}),
      ...(statusLabels.length > 0 ? { statusLabels, statusTags } : {}),
    })
  }

  return runs
}

/** Build the complete pure view model for both ExportPanel preview and Canvas PNG export. */
export function buildExportDocument(match: Match): ExportDocument {
  const timeline = derivePlayerTimeline(match)
  const statusSync = deriveLivePlayerStatuses(match, timeline)
  const sortedInitial = timeline.initialPlayers
    .slice()
    .sort((a, b) => a.seatIndex - b.seatIndex)
  const seatCount = Math.max(sortedInitial.length, 1)

  const seats: ExportRoundTableSeat[] = sortedInitial.map((player, i) => ({
    playerId: player.id,
    seatIndex: player.seatIndex,
    name: player.name,
    role: player.roleId
      ? match.script.roles.find((r) => r.id === player.roleId)
      : undefined,
    overrideRole: player.cognitiveOverrideRoleId
      ? match.script.roles.find((r) => r.id === player.cognitiveOverrideRoleId)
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
      return {
        id: event.id,
        text: displayText,
        plainText: expandLogTextPlain(displayText, ctx),
        runs: buildEventRichRuns(
          displayText,
          ctx,
          timeline.customAlignmentColors,
          statusSync.statusBeforeEvent.get(event.id),
          statusSync.customStatusColors,
        ),
        images,
        mutedBase: isMutedReportLine(displayText),
      }
    })

    phases.push({
      id: phase.id,
      kind: phase.kind,
      zhLabel: formatPhaseLabel(phase.kind, phase.index),
      enLabel: formatPhaseEnLabel(phase.kind, phase.index),
      background:
        phase.kind === 'night'
          ? EXPORT_PALETTE.phaseNightGray
          : EXPORT_PALETTE.phaseWhite,
      events: items,
    })
  }

  return {
    scriptName: match.script.name,
    scriptAuthor: match.script.author,
    logoUrl: resolveScriptLogoUrl(match.script),
    seats,
    phases,
  }
}
