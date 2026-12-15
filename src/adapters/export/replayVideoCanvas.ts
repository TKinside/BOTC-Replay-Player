import {
  readMatchCustomScriptAuthor,
  type FactionId,
  type GameEvent,
  type Match,
  type RoleDef,
} from '@/domain'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import { resolveSeatRoles } from '@/lib/cognitiveOverride'
import {
  formatPlayerPlain,
  parseLogText,
  resolvePlayerMentionColor,
  stripTextColorMarkup,
} from '@/lib/customTextCompose'
import { resolveWatermarkText } from '@/lib/exportStyle'
import { formatPlayerStatusTags } from '@/lib/playerStatusSync'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import {
  buildReplayVideoSchedule,
  maskPlayersForBlindReplay,
  resolveFrameAtTimeMs,
  type ReplayAspectRatio,
  type ReplayFrame,
  type ReplayPerspective,
  type ReplayTimeline,
  type ReplayVideoExportConfig,
  type ReplayVideoFormat,
  type ReplayVideoSchedule,
  type ResolvedVideoFrameCursor,
} from '@/lib/replayPlayback'
import {
  localizeRoleName,
  localizeScriptAuthor,
  localizeScriptName,
} from '@/lib/roleLocalization'
import {
  ASTROLABE_ARC_HEX,
  buildAstrolabeArcGeometries,
} from '@/ui/lib/astrolabeArcs'
import { SIGNATURE_FONT_STACK } from './signatureFont'

export interface ReplayVideoColorPalette {
  desk: string
  panel: string
  elevated: string
  deep: string
  ink: string
  inkMuted: string
  line: string
  lineSoft: string
  accent: string
  crystal: string
  brass: string
  shroudFill: string
  factionInk: Record<FactionId, string>
}

export const REPLAY_VELLUM_PALETTE: ReplayVideoColorPalette = {
  desk: '#DFD6C3',
  panel: '#F6F1E5',
  elevated: '#FBF8F0',
  deep: '#EFE7D4',
  ink: '#2B241D',
  inkMuted: '#6E5E4B',
  line: '#C8B99D',
  lineSoft: 'rgba(148, 125, 88, 0.28)',
  accent: '#8E3B36',
  crystal: '#35536B',
  brass: '#9C7A3C',
  shroudFill: '#2B241D',
  factionInk: {
    townsfolk: '#28598A',
    outsider: '#2E6A75',
    minion: '#8E3B36',
    demon: '#8E3B36',
    traveler: '#6E4B7A',
    fabled: '#9C7A3C',
    loric: '#9C7A3C',
    unknown: '#5A4D3F',
  },
}

export interface ReplayVideoRect {
  x: number
  y: number
  w: number
  h: number
}

export interface ReplayVideoMetrics {
  aspectRatio: ReplayAspectRatio
  width: number
  height: number
  sheet: ReplayVideoRect
  header: ReplayVideoRect
  tablePanel: ReplayVideoRect
  tableCenterX: number
  tableCenterY: number
  tableRadius: number
  crystalRadius: number
  seatDiscRadius: number
  feedPanel: ReplayVideoRect
  footer: ReplayVideoRect
}

export function getReplayVideoMetrics(
  aspectRatio: ReplayAspectRatio,
): ReplayVideoMetrics {
  if (aspectRatio === '9:16') {
    return {
      aspectRatio: '9:16',
      width: 720,
      height: 1280,
      sheet: { x: 18, y: 18, w: 684, h: 1244 },
      header: { x: 34, y: 26, w: 652, h: 70 },
      tablePanel: { x: 34, y: 104, w: 652, h: 652 },
      tableCenterX: 360,
      tableCenterY: 416,
      tableRadius: 218,
      crystalRadius: 68,
      seatDiscRadius: 30,
      feedPanel: { x: 34, y: 772, w: 652, h: 412 },
      footer: { x: 34, y: 1196, w: 652, h: 52 },
    }
  }
  return {
    aspectRatio: '16:9',
    width: 1280,
    height: 720,
    sheet: { x: 20, y: 18, w: 1240, h: 684 },
    header: { x: 38, y: 26, w: 1204, h: 62 },
    tablePanel: { x: 38, y: 96, w: 610, h: 544 },
    tableCenterX: 343,
    tableCenterY: 350,
    tableRadius: 192,
    crystalRadius: 62,
    seatDiscRadius: 28,
    feedPanel: { x: 668, y: 96, w: 574, h: 544 },
    footer: { x: 38, y: 650, w: 1204, h: 42 },
  }
}

export function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t))
  const inv = 1 - clamped
  return 1 - inv * inv * inv
}

export interface Point2D {
  x: number
  y: number
}

export interface BezierSubpathResult {
  start: Point2D
  cp: Point2D
  end: Point2D
  tangentX: number
  tangentY: number
}

/**
 * Split a quadratic Bezier `(p0, p1, p2)` at `progress in [0..1]` via De Casteljau's algorithm,
 * returning the active prefix curve and normalized tip tangent for progressive astrolabe arc drawing.
 */
export function computeBezierArcSubpath(
  p0: Point2D,
  p1: Point2D,
  p2: Point2D,
  progress: number,
): BezierSubpathResult {
  const t = Math.max(0, Math.min(1, progress))
  const q0x = p0.x + (p1.x - p0.x) * t
  const q0y = p0.y + (p1.y - p0.y) * t
  const q1x = p1.x + (p2.x - p1.x) * t
  const q1y = p1.y + (p2.y - p1.y) * t
  const rx = q0x + (q1x - q0x) * t
  const ry = q0y + (q1y - q0y) * t

  let dx = rx - q0x
  let dy = ry - q0y
  let len = Math.hypot(dx, dy)
  if (len < 1e-4) {
    dx = p1.x - p0.x
    dy = p1.y - p0.y
    len = Math.hypot(dx, dy) || 1
  }
  return {
    start: { x: p0.x, y: p0.y },
    cp: { x: q0x, y: q0y },
    end: { x: rx, y: ry },
    tangentX: dx / len,
    tangentY: dy / len,
  }
}

/**
 * Format event log text cleanly for video subtitles/feed:
 * - In `'omniscient'` mode, player tokens expand as `name(role)`.
 * - In `'blind'` mode, player tokens render `name` only (zero role spoilers).
 */
export function formatReplayEventPlainText(
  event: GameEvent,
  players: readonly EffectivePlayer[],
  roles: readonly RoleDef[],
  perspective: ReplayPerspective,
  locale: AppLocale = getCurrentLocale(),
): string {
  const rawText = stripTextColorMarkup(event.text ?? '').trim()
  if (!rawText) return ''
  const segments = parseLogText(rawText, { roles, players })
  let out = ''
  for (const seg of segments) {
    if (seg.kind === 'text') {
      out += seg.value
    } else if (seg.kind === 'role') {
      out += localizeRoleName(seg.role, locale)
    } else if (perspective === 'blind') {
      out += seg.player.name
    } else {
      out += formatPlayerPlain(seg.player, seg.role, seg.overrideRole, locale)
    }
  }
  return out
}

/**
 * Wrap mixed CJK/Latin text into lines within `maxWidth` using a caller-supplied width callback.
 * Keeps zero Canvas DOM coupling so wrapping can be tested directly in Node.
 */
export function wrapCanvasTextLines(
  text: string,
  maxWidth: number,
  measureWidth: (s: string) => number,
  maxLines = 4,
): string[] {
  const clean = text.replace(/\r\n?/g, '\n').trim()
  if (!clean) return []
  const paragraphs = clean.split('\n')
  const lines: string[] = []
  let truncated = false

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx += 1) {
    const para = paragraphs[pIdx]!.trim()
    if (!para) continue
    let current = ''
    for (const ch of para) {
      const candidate = current + ch
      if (current && measureWidth(candidate) > maxWidth) {
        if (lines.length + 1 >= maxLines) {
          truncated = true
          break
        }
        lines.push(current)
        current = ch === ' ' ? '' : ch
      } else {
        current = candidate
      }
    }
    if (truncated) {
      let last = current.trimEnd()
      while (last && measureWidth(`${last}…`) > maxWidth) {
        last = last.slice(0, -1)
      }
      lines.push(`${last}…`)
      break
    }
    if (current) {
      if (lines.length + 1 >= maxLines && pIdx < paragraphs.length - 1) {
        let last = current.trimEnd()
        while (last && measureWidth(`${last}…`) > maxWidth) {
          last = last.slice(0, -1)
        }
        lines.push(`${last}…`)
        break
      }
      lines.push(current)
    }
  }

  return lines.slice(0, maxLines)
}

export function buildReplayVideoFilename(
  match: Match,
  config: Pick<ReplayVideoExportConfig, 'aspectRatio' | 'perspective' | 'locale'>,
  format: ReplayVideoFormat,
  locale: AppLocale = config.locale ?? getCurrentLocale(),
): string {
  const title =
    (match.title ?? '').trim() ||
    localizeScriptName(match.script, locale) ||
    'BOTC-Replay'
  const safeBase = [...title]
    .map((ch) => ((ch.codePointAt(0) ?? 0) < 0x20 ? '-' : ch))
    .join('')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48)
  const suffixLocale = locale === 'en' ? 'replay' : '回放'
  const aspectTag = config.aspectRatio === '9:16' ? '9x16' : '16x9'
  const perspectiveTag =
    config.perspective === 'blind'
      ? locale === 'en'
        ? '-blind'
        : '-隐藏身份'
      : ''
  return `${safeBase || 'botc'}-${suffixLocale}-${aspectTag}${perspectiveTag}.${format}`
}

export interface ReplayVideoAssets {
  roleDiscBg: CanvasImageSource | null
  overrideDiscBg: CanvasImageSource | null
  logoImg: CanvasImageSource | null
  roleIcons: Map<string, CanvasImageSource>
}

export interface RenderReplayVideoFrameInput {
  match: Match
  timeline: ReplayTimeline
  schedule?: ReplayVideoSchedule
  timeMs: number
  config: ReplayVideoExportConfig
  assets: ReplayVideoAssets
  metrics?: ReplayVideoMetrics
}

const FONT_SERIF =
  '"EB Garamond", "Noto Serif SC", "Source Han Serif SC", "Songti SC", Georgia, serif'
const FONT_SANS =
  '"Inter", "PingFang SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif'

function drawCornerTicks(
  ctx: CanvasRenderingContext2D,
  rect: ReplayVideoRect,
  color: string,
  size = 10,
) {
  const { x, y, w, h } = rect
  ctx.save()
  ctx.strokeStyle = color
  ctx.lineWidth = 1.25
  ctx.beginPath()
  // Top-left
  ctx.moveTo(x, y + size)
  ctx.lineTo(x, y)
  ctx.lineTo(x + size, y)
  // Top-right
  ctx.moveTo(x + w - size, y)
  ctx.lineTo(x + w, y)
  ctx.lineTo(x + w, y + size)
  // Bottom-left
  ctx.moveTo(x, y + h - size)
  ctx.lineTo(x, y + h)
  ctx.lineTo(x + size, y + h)
  // Bottom-right
  ctx.moveTo(x + w - size, y + h)
  ctx.lineTo(x + w, y + h)
  ctx.lineTo(x + w, y + h - size)
  ctx.stroke()
  ctx.restore()
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + w - radius, y)
  ctx.arcTo(x + w, y, x + w, y + radius, radius)
  ctx.lineTo(x + w, y + h - radius)
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius)
  ctx.lineTo(x + radius, y + h)
  ctx.arcTo(x, y + h, x, y + h - radius, radius)
  ctx.lineTo(x, y + radius)
  ctx.arcTo(x, y, x + radius, y, radius)
  ctx.closePath()
}

function getSourceDimensions(img: CanvasImageSource): { w: number; h: number } {
  const anyImg = img as { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number }
  return {
    w: anyImg.naturalWidth || Number(anyImg.width) || 1,
    h: anyImg.naturalHeight || Number(anyImg.height) || 1,
  }
}

function drawCircularClippedImage(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  cx: number,
  cy: number,
  radius: number,
  mode: 'cover' | 'contain',
  padding = 0,
) {
  const { w, h } = getSourceDimensions(img)
  const targetDiameter = Math.max(2, (radius - padding) * 2)
  const ratio =
    mode === 'contain'
      ? Math.min(targetDiameter / w, targetDiameter / h)
      : Math.max(targetDiameter / w, targetDiameter / h)
  const drawW = w * ratio
  const drawH = h * ratio
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, radius, 0, Math.PI * 2)
  ctx.clip()
  ctx.drawImage(img, cx - drawW / 2, cy - drawH / 2, drawW, drawH)
  ctx.restore()
}

function drawShroudMarker(
  ctx: CanvasRenderingContext2D,
  cx: number,
  topY: number,
  alpha: number,
  dropOffsetY: number,
) {
  ctx.save()
  ctx.globalAlpha = alpha
  const y = topY + dropOffsetY
  ctx.translate(cx, y)
  // Swallowtail gothic shroud banner matching ShroudBadge geometry
  ctx.beginPath()
  ctx.moveTo(-7, -2)
  ctx.lineTo(7, -2)
  ctx.lineTo(7, 13)
  ctx.lineTo(0, 8.5)
  ctx.lineTo(-7, 13)
  ctx.closePath()
  ctx.fillStyle = REPLAY_VELLUM_PALETTE.shroudFill
  ctx.fill()
  ctx.strokeStyle = REPLAY_VELLUM_PALETTE.brass
  ctx.lineWidth = 1
  ctx.stroke()

  ctx.beginPath()
  ctx.moveTo(-3.5, 2)
  ctx.lineTo(3.5, 2)
  ctx.strokeStyle = REPLAY_VELLUM_PALETTE.accent
  ctx.lineWidth = 1.2
  ctx.stroke()
  ctx.restore()
}

function resolveSeatInk(
  player: EffectivePlayer,
  trueRole: RoleDef | undefined,
  perspective: ReplayPerspective,
): string {
  if (perspective === 'blind') return REPLAY_VELLUM_PALETTE.ink
  const raw = resolvePlayerMentionColor(
    trueRole,
    player.alignment,
    player.alignmentColor,
  )
  if (!raw || raw.startsWith('var(')) {
    const faction: FactionId = trueRole?.faction ?? 'unknown'
    return REPLAY_VELLUM_PALETTE.factionInk[faction] ?? REPLAY_VELLUM_PALETTE.ink
  }
  return raw
}

function drawHeader(
  ctx: CanvasRenderingContext2D,
  match: Match,
  cursor: ResolvedVideoFrameCursor,
  config: ReplayVideoExportConfig,
  metrics: ReplayVideoMetrics,
  locale: AppLocale,
) {
  const { header } = metrics
  const palette = REPLAY_VELLUM_PALETTE
  const scriptName = localizeScriptName(match.script, locale)
  const rawAuthor = readMatchCustomScriptAuthor(match)
  const scriptAuthor =
    rawAuthor || localizeScriptAuthor(match.script, locale) || ''
  const titleText =
    (match.title ?? '').trim() && (match.title ?? '').trim() !== scriptName
      ? `${match.title!.trim()} · ${scriptName}`
      : scriptName

  ctx.save()
  // Bottom hairline under header
  ctx.strokeStyle = palette.line
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(header.x, header.y + header.h - 4)
  ctx.lineTo(header.x + header.w, header.y + header.h - 4)
  ctx.stroke()

  // Title on left
  ctx.fillStyle = palette.ink
  ctx.font = `600 ${metrics.aspectRatio === '9:16' ? 21 : 22}px ${FONT_SERIF}`
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  const showAuthor = config.showScriptAuthor !== false && Boolean(scriptAuthor)
  const titleY = showAuthor ? header.y + 20 : header.y + 28
  ctx.fillText(titleText, header.x + 4, titleY, header.w - 290)

  if (showAuthor) {
    ctx.fillStyle = palette.inkMuted
    ctx.font = `400 12px ${FONT_SANS}`
    ctx.fillText(`by ${scriptAuthor}`, header.x + 4, header.y + 42, header.w - 290)
  }

  // Right perspective badge + phase copperplate stamp
  const isPhasePop = cursor.segment.isPhaseTransition && cursor.localTimeMs < 320
  const stampSlideY = isPhasePop ? (1 - easeOutCubic(cursor.localTimeMs / 320)) * 5 : 0
  const stampAlpha = isPhasePop ? 0.35 + 0.65 * easeOutCubic(cursor.localTimeMs / 320) : 1

  const perspectiveLabel =
    config.perspective === 'blind'
      ? locale === 'en'
        ? 'Blind'
        : '隐藏身份'
      : locale === 'en'
        ? 'Omniscient'
        : '全知视角'
  ctx.font = `500 11px ${FONT_SANS}`
  const pTagW = ctx.measureText(perspectiveLabel).width + 18

  const { frame, segment } = cursor
  const phaseLabel =
    segment.kind === 'opening'
      ? locale === 'en'
        ? 'Opening'
        : '开局布置'
      : `${frame.phaseCode} · ${frame.phaseLabel}`
  ctx.font = `600 13px ${FONT_SERIF}`
  const phTagW = Math.max(88, ctx.measureText(phaseLabel).width + 24)

  const phX = header.x + header.w - phTagW
  const phY = header.y + 12 + stampSlideY
  const tagH = 30

  // Perspective chip
  const pX = phX - pTagW - 8
  drawRoundedRectPath(ctx, pX, header.y + 12, pTagW, tagH, 3)
  ctx.fillStyle = palette.deep
  ctx.fill()
  ctx.strokeStyle = palette.line
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.fillStyle = palette.inkMuted
  ctx.font = `500 11px ${FONT_SANS}`
  ctx.textAlign = 'center'
  ctx.fillText(perspectiveLabel, pX + pTagW / 2, header.y + 12 + tagH / 2)

  // Phase copperplate chip
  ctx.globalAlpha = stampAlpha
  drawRoundedRectPath(ctx, phX, phY, phTagW, tagH, 3)
  ctx.fillStyle = palette.elevated
  ctx.fill()
  ctx.strokeStyle =
    frame.phase?.kind === 'night'
      ? palette.crystal
      : frame.phase?.kind === 'day'
        ? palette.accent
        : palette.brass
  ctx.lineWidth = 1.25
  ctx.stroke()
  ctx.fillStyle = palette.ink
  ctx.font = `600 13px ${FONT_SERIF}`
  ctx.fillText(phaseLabel, phX + phTagW / 2, phY + tagH / 2)

  ctx.restore()
}

function drawTableStage(
  ctx: CanvasRenderingContext2D,
  match: Match,
  timeline: ReplayTimeline,
  cursor: ResolvedVideoFrameCursor,
  config: ReplayVideoExportConfig,
  assets: ReplayVideoAssets,
  metrics: ReplayVideoMetrics,
  locale: AppLocale,
) {
  const {
    tablePanel,
    tableCenterX,
    tableCenterY,
    tableRadius,
    crystalRadius,
    seatDiscRadius,
  } = metrics
  const palette = REPLAY_VELLUM_PALETTE
  const { frame, localTimeMs } = cursor
  const perspective = config.perspective

  ctx.save()
  drawRoundedRectPath(ctx, tablePanel.x, tablePanel.y, tablePanel.w, tablePanel.h, 4)
  ctx.fillStyle = palette.elevated
  ctx.fill()
  ctx.strokeStyle = palette.line
  ctx.lineWidth = 1
  ctx.stroke()
  drawCornerTicks(ctx, tablePanel, palette.brass, 9)

  // Concentric astrolabe drafting guide rings
  ctx.strokeStyle = palette.lineSoft
  ctx.lineWidth = 1
  ctx.setLineDash([4, 5])
  ctx.beginPath()
  ctx.arc(tableCenterX, tableCenterY, tableRadius, 0, Math.PI * 2)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.beginPath()
  ctx.arc(tableCenterX, tableCenterY, crystalRadius + 14, 0, Math.PI * 2)
  ctx.stroke()

  // Center frosted crystal ball
  ctx.save()
  ctx.beginPath()
  ctx.arc(tableCenterX, tableCenterY, crystalRadius, 0, Math.PI * 2)
  ctx.fillStyle = palette.panel
  ctx.fill()
  ctx.strokeStyle = palette.brass
  ctx.lineWidth = 1.5
  ctx.stroke()

  if (assets.logoImg) {
    drawCircularClippedImage(
      ctx,
      assets.logoImg,
      tableCenterX,
      tableCenterY,
      crystalRadius - 3,
      'contain',
      6,
    )
  } else {
    ctx.strokeStyle = palette.line
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.arc(tableCenterX, tableCenterY, crystalRadius - 8, 0, Math.PI * 2)
    ctx.stroke()
    const scriptName = localizeScriptName(match.script, locale)
    ctx.fillStyle = palette.ink
    ctx.font = `600 13px ${FONT_SERIF}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const emblemLines = wrapCanvasTextLines(
      scriptName,
      (crystalRadius - 10) * 1.8,
      (s) => ctx.measureText(s).width,
      2,
    )
    const startY =
      tableCenterY - ((emblemLines.length - 1) * 16) / 2
    emblemLines.forEach((line, idx) => {
      ctx.fillText(line, tableCenterX, startY + idx * 16)
    })
  }
  ctx.restore()

  // Astrolabe arcs (mapped from 800x800 geometry space using exact tableRadius)
  const displayPlayers =
    perspective === 'blind'
      ? maskPlayersForBlindReplay(frame.playersAfter)
      : frame.playersAfter
  const sorted = displayPlayers.slice().sort((a, b) => a.seatIndex - b.seatIndex)
  const radiusPct = 36
  const scaleFactor = tableRadius / (radiusPct * 8)

  if (frame.narrativeArcs && frame.narrativeArcs.arcs.length > 0 && sorted.length >= 2) {
    const geoms = buildAstrolabeArcGeometries(
      frame.narrativeArcs.arcs,
      sorted,
      radiusPct,
      frame.narrativeArcs.activeEventId,
    )
    const drawProgress = easeOutCubic(Math.min(1, localTimeMs / 480))

    for (const arc of geoms) {
      const color = ASTROLABE_ARC_HEX[arc.tone]
      const toScreen = (vx: number, vy: number): Point2D => ({
        x: tableCenterX + (vx - 400) * scaleFactor,
        y: tableCenterY + (vy - 400) * scaleFactor,
      })
      const p0 = toScreen(arc.startX, arc.startY)
      const p1 = toScreen(arc.cpX, arc.cpY)
      const p2 = toScreen(arc.endX, arc.endY)

      const tArc = arc.emphasized ? drawProgress : 1
      const sub = computeBezierArcSubpath(p0, p1, p2, tArc)

      ctx.save()
      ctx.strokeStyle = color
      ctx.lineWidth = arc.emphasized ? 1.75 : 1.1
      ctx.globalAlpha = arc.emphasized ? 0.92 : 0.42
      if (!arc.emphasized) ctx.setLineDash([4, 4])

      ctx.beginPath()
      ctx.moveTo(sub.start.x, sub.start.y)
      ctx.quadraticCurveTo(sub.cp.x, sub.cp.y, sub.end.x, sub.end.y)
      ctx.stroke()

      if (tArc > 0.15) {
        const wingLen = arc.emphasized ? 9 : 7
        const wingAngle = (26 * Math.PI) / 180
        const cosA = Math.cos(wingAngle)
        const sinA = Math.sin(wingAngle)
        const ux = sub.tangentX
        const uy = sub.tangentY
        ctx.setLineDash([])
        ctx.beginPath()
        ctx.moveTo(
          sub.end.x - wingLen * (ux * cosA - uy * sinA),
          sub.end.y - wingLen * (ux * sinA + uy * cosA),
        )
        ctx.lineTo(sub.end.x, sub.end.y)
        ctx.lineTo(
          sub.end.x - wingLen * (ux * cosA + uy * sinA),
          sub.end.y - wingLen * (-ux * sinA + uy * cosA),
        )
        ctx.stroke()
      }
      ctx.restore()
    }
  }

  // Render seats clockwise
  const roleById = new Map(match.script.roles.map((r) => [r.id, r]))
  const involvedSet = frame.narrativeArcs?.involvedPlayerIds
  const activeArcHex = frame.narrativeArcs?.activeTone
    ? ASTROLABE_ARC_HEX[frame.narrativeArcs.activeTone]
    : palette.brass
  const roleChangedSet = new Set(frame.diff.roleChangedIds)
  const diedSet = new Set(frame.diff.diedIds)

  const n = Math.max(sorted.length, 1)
  sorted.forEach((player, i) => {
    const angle = (Math.PI * 2 * i) / n - Math.PI / 2
    const cx = tableCenterX + tableRadius * Math.cos(angle)
    const cy = tableCenterY + tableRadius * Math.sin(angle)

    const { mainRole: perceivedRole, overrideRole, trueRole } = resolveSeatRoles(
      player,
      roleById,
    )
    const status = frame.statusesAfter.get(player.id)
    const isDead = Boolean(status?.dead)
    const isInvolved = Boolean(involvedSet?.has(player.id))
    const roleChanged = perspective === 'omniscient' && roleChangedSet.has(player.id)

    ctx.save()
    // Outer highlight ring (selection / arc focus / role change pulse)
    if (isInvolved) {
      ctx.beginPath()
      ctx.arc(cx, cy, seatDiscRadius + 5, 0, Math.PI * 2)
      ctx.strokeStyle = activeArcHex
      ctx.lineWidth = 1.75
      ctx.stroke()
    } else if (roleChanged && localTimeMs < 550) {
      const pulseAlpha = 1 - localTimeMs / 550
      ctx.beginPath()
      ctx.arc(cx, cy, seatDiscRadius + 5 + (1 - pulseAlpha) * 3, 0, Math.PI * 2)
      ctx.strokeStyle = palette.brass
      ctx.globalAlpha = pulseAlpha
      ctx.lineWidth = 1.5
      ctx.stroke()
      ctx.globalAlpha = 1
    }

    // Untouched parchment circular disc
    if (assets.roleDiscBg) {
      drawCircularClippedImage(
        ctx,
        assets.roleDiscBg,
        cx,
        cy,
        seatDiscRadius,
        'cover',
      )
    } else {
      ctx.beginPath()
      ctx.arc(cx, cy, seatDiscRadius, 0, Math.PI * 2)
      ctx.fillStyle = palette.panel
      ctx.fill()
    }
    ctx.beginPath()
    ctx.arc(cx, cy, seatDiscRadius, 0, Math.PI * 2)
    ctx.strokeStyle = palette.line
    ctx.lineWidth = 1
    ctx.stroke()

    if (isDead) {
      ctx.globalAlpha = 0.62
    }

    if (perspective === 'blind') {
      // Spoiler-free blind mode: clean seat number inside parchment disc
      ctx.fillStyle = palette.ink
      ctx.font = `600 ${Math.round(seatDiscRadius * 0.62)}px ${FONT_SERIF}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(String(player.seatIndex + 1), cx, cy + 1)
    } else if (perceivedRole) {
      const iconImg = assets.roleIcons.get(perceivedRole.id)
      if (iconImg) {
        drawCircularClippedImage(
          ctx,
          iconImg,
          cx,
          cy,
          seatDiscRadius - 2,
          'contain',
          2,
        )
      } else {
        const roleLabel = localizeRoleName(perceivedRole, locale)
        const factionKey: FactionId = perceivedRole.faction ?? 'unknown'
        ctx.fillStyle = palette.factionInk[factionKey] ?? palette.ink
        ctx.font = `600 13px ${FONT_SERIF}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(roleLabel.slice(0, 2), cx, cy)
      }

      // Cognitive override bottom-right corner medallion
      if (overrideRole) {
        const medR = Math.round(seatDiscRadius * 0.44)
        const mx = cx + seatDiscRadius * 0.68
        const my = cy + seatDiscRadius * 0.68
        if (assets.overrideDiscBg) {
          drawCircularClippedImage(ctx, assets.overrideDiscBg, mx, my, medR, 'cover')
        } else {
          ctx.beginPath()
          ctx.arc(mx, my, medR, 0, Math.PI * 2)
          ctx.fillStyle = palette.elevated
          ctx.fill()
        }
        ctx.beginPath()
        ctx.arc(mx, my, medR, 0, Math.PI * 2)
        ctx.strokeStyle = palette.brass
        ctx.lineWidth = 1
        ctx.stroke()
        const ovIcon = assets.roleIcons.get(overrideRole.id)
        if (ovIcon) {
          drawCircularClippedImage(ctx, ovIcon, mx, my, medR - 1, 'contain', 1)
        } else {
          ctx.fillStyle = palette.factionInk[overrideRole.faction] ?? palette.ink
          ctx.font = `600 9px ${FONT_SANS}`
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.fillText(localizeRoleName(overrideRole, locale).slice(0, 1), mx, my)
        }
      }
    } else {
      ctx.fillStyle = palette.inkMuted
      ctx.font = `500 12px ${FONT_SANS}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(String(player.seatIndex + 1), cx, cy)
    }

    ctx.globalAlpha = 1

    // Top-left compact seat badge (in omniscient mode)
    if (perspective === 'omniscient') {
      const badgeR = 8
      const bx = cx - seatDiscRadius * 0.72
      const by = cy - seatDiscRadius * 0.72
      ctx.beginPath()
      ctx.arc(bx, by, badgeR, 0, Math.PI * 2)
      ctx.fillStyle = palette.elevated
      ctx.fill()
      ctx.strokeStyle = palette.line
      ctx.lineWidth = 1
      ctx.stroke()
      ctx.fillStyle = palette.inkMuted
      ctx.font = `600 9px ${FONT_SANS}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(String(player.seatIndex + 1), bx, by + 0.5)
    }

    // Animated gothic death shroud
    if (isDead) {
      const isFreshDeath = diedSet.has(player.id) && localTimeMs < 380
      const shroudT = isFreshDeath ? easeOutCubic(localTimeMs / 380) : 1
      drawShroudMarker(
        ctx,
        cx,
        cy - seatDiscRadius - 4,
        shroudT,
        (1 - shroudT) * -14,
      )
    }

    // Player name + omniscient role caption below disc
    const inkColor = resolveSeatInk(player, trueRole, perspective)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    ctx.fillStyle = isDead ? palette.inkMuted : palette.ink
    ctx.font = `600 11px ${FONT_SANS}`
    const nameY = cy + seatDiscRadius + 4
    ctx.fillText(player.name, cx, nameY, 94)

    let nextCaptionY = nameY + 13
    if (perspective === 'omniscient' && perceivedRole) {
      const roleText = overrideRole
        ? `${localizeRoleName(perceivedRole, locale)}(${localizeRoleName(overrideRole, locale)})`
        : localizeRoleName(perceivedRole, locale)
      ctx.fillStyle = inkColor
      ctx.font = `500 10px ${FONT_SANS}`
      ctx.fillText(roleText, cx, nextCaptionY, 96)
      nextCaptionY += 12
    }

    // Status pills (poisoned / drunk / mad / custom)
    const statusTags = formatPlayerStatusTags(
      status,
      timeline.customStatusColors,
      locale,
    )
    if (statusTags.length > 0) {
      const pillLabel = statusTags.map((s) => s.label).slice(0, 2).join('·')
      ctx.font = `500 9px ${FONT_SANS}`
      const pillW = Math.min(86, ctx.measureText(pillLabel).width + 10)
      drawRoundedRectPath(ctx, cx - pillW / 2, nextCaptionY + 1, pillW, 13, 2)
      ctx.fillStyle = statusTags[0]!.color.bg
      ctx.fill()
      ctx.strokeStyle = statusTags[0]!.color.border
      ctx.lineWidth = 0.8
      ctx.stroke()
      ctx.fillStyle = statusTags[0]!.color.text
      ctx.textBaseline = 'middle'
      ctx.fillText(pillLabel, cx, nextCaptionY + 7.5, pillW - 6)
    }

    ctx.restore()
  })

  // Omniscient Demon Bluffs compact footer strip inside table panel
  if (
    perspective === 'omniscient' &&
    config.showDemonBluffs !== false &&
    timeline.demonBluffRoleIds.length > 0
  ) {
    const stripH = 30
    const stripY = tablePanel.y + tablePanel.h - stripH - 8
    const stripW = Math.min(tablePanel.w - 32, 420)
    const stripX = tablePanel.x + (tablePanel.w - stripW) / 2
    ctx.save()
    drawRoundedRectPath(ctx, stripX, stripY, stripW, stripH, 3)
    ctx.fillStyle = palette.panel
    ctx.fill()
    ctx.strokeStyle = palette.line
    ctx.lineWidth = 1
    ctx.stroke()

    const labelText = locale === 'en' ? 'Bluffs' : '恶魔伪装'
    ctx.fillStyle = palette.inkMuted
    ctx.font = `600 11px ${FONT_SANS}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(labelText, stripX + 10, stripY + stripH / 2)

    let itemX = stripX + 68
    for (const rid of timeline.demonBluffRoleIds.slice(0, 3)) {
      const role = roleById.get(rid)
      if (!role) continue
      const rIcon = assets.roleIcons.get(rid)
      const discR = 9
      const cy = stripY + stripH / 2
      if (assets.roleDiscBg) {
        drawCircularClippedImage(ctx, assets.roleDiscBg, itemX + discR, cy, discR, 'cover')
      }
      if (rIcon) {
        drawCircularClippedImage(ctx, rIcon, itemX + discR, cy, discR - 1, 'contain', 1)
      }
      ctx.fillStyle = palette.factionInk[role.faction] ?? palette.ink
      ctx.font = `500 11px ${FONT_SANS}`
      const rName = localizeRoleName(role, locale)
      ctx.fillText(rName, itemX + discR * 2 + 5, cy)
      itemX += discR * 2 + 16 + Math.min(82, ctx.measureText(rName).width)
    }
    ctx.restore()
  }

  ctx.restore()
}

function drawOutcomeStampCard(
  ctx: CanvasRenderingContext2D,
  match: Match,
  timeline: ReplayTimeline,
  cursor: ResolvedVideoFrameCursor,
  box: ReplayVideoRect,
  locale: AppLocale,
) {
  const outcome = timeline.outcome
  const palette = REPLAY_VELLUM_PALETTE
  const t = easeOutCubic(Math.min(1, cursor.localTimeMs / 320))
  const scale = 1.1 - 0.1 * t

  let stampText = locale === 'en' ? 'Replay Complete' : '复盘结束'
  let stampColor = palette.brass
  if (outcome?.winner === 'good') {
    stampText = locale === 'en' ? 'Good Wins' : '善良阵营胜'
    stampColor = palette.crystal
  } else if (outcome?.winner === 'evil') {
    stampText = locale === 'en' ? 'Evil Wins' : '邪恶阵营胜'
    stampColor = palette.accent
  } else if (outcome?.winner === 'other') {
    stampText =
      outcome.note?.trim() || (locale === 'en' ? 'Draw / Ended' : '平局 · 已结束')
    stampColor = palette.brass
  }

  const cx = box.x + box.w / 2
  const cy = box.y + box.h / 2

  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(scale, scale)
  ctx.globalAlpha = t

  const cardW = Math.min(box.w - 40, 320)
  const cardH = 112
  drawRoundedRectPath(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 4)
  ctx.fillStyle = palette.panel
  ctx.fill()
  ctx.strokeStyle = stampColor
  ctx.lineWidth = 2
  ctx.stroke()

  drawRoundedRectPath(ctx, -cardW / 2 + 5, -cardH / 2 + 5, cardW - 10, cardH - 10, 2)
  ctx.strokeStyle = stampColor
  ctx.lineWidth = 0.8
  ctx.stroke()

  ctx.fillStyle = stampColor
  ctx.font = `700 24px ${FONT_SERIF}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(stampText, 0, -10)

  ctx.fillStyle = palette.inkMuted
  ctx.font = `500 12px ${FONT_SANS}`
  const summaryLine =
    locale === 'en'
      ? `${match.players.length} Players · ${timeline.totalSteps} Entries`
      : `${match.players.length} 位玩家 · 共 ${timeline.totalSteps} 条记录`
  ctx.fillText(summaryLine, 0, 22)

  ctx.restore()
}

function drawFeedPanel(
  ctx: CanvasRenderingContext2D,
  match: Match,
  timeline: ReplayTimeline,
  cursor: ResolvedVideoFrameCursor,
  config: ReplayVideoExportConfig,
  metrics: ReplayVideoMetrics,
  locale: AppLocale,
) {
  const { feedPanel } = metrics
  const palette = REPLAY_VELLUM_PALETTE
  const { frame, segment, localTimeMs } = cursor

  ctx.save()
  drawRoundedRectPath(ctx, feedPanel.x, feedPanel.y, feedPanel.w, feedPanel.h, 4)
  ctx.fillStyle = palette.elevated
  ctx.fill()
  ctx.strokeStyle = palette.line
  ctx.lineWidth = 1
  ctx.stroke()
  drawCornerTicks(ctx, feedPanel, palette.brass, 9)

  // Panel top bar: step counter & subtitle header
  ctx.fillStyle = palette.inkMuted
  ctx.font = `600 12px ${FONT_SANS}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  const headerLabel =
    locale === 'en' ? 'CHRONOLOGICAL LOG' : '时间线实录'
  ctx.fillText(headerLabel, feedPanel.x + 18, feedPanel.y + 22)

  ctx.textAlign = 'right'
  ctx.fillText(
    `${frame.stepIndex} / ${timeline.totalSteps}`,
    feedPanel.x + feedPanel.w - 18,
    feedPanel.y + 22,
  )

  ctx.strokeStyle = palette.lineSoft
  ctx.beginPath()
  ctx.moveTo(feedPanel.x + 16, feedPanel.y + 38)
  ctx.lineTo(feedPanel.x + feedPanel.w - 16, feedPanel.y + 38)
  ctx.stroke()

  if (segment.kind === 'ending') {
    drawOutcomeStampCard(
      ctx,
      match,
      timeline,
      cursor,
      {
        x: feedPanel.x,
        y: feedPanel.y + 40,
        w: feedPanel.w,
        h: feedPanel.h - 44,
      },
      locale,
    )
    ctx.restore()
    return
  }

  if (segment.kind === 'opening' || !frame.event) {
    const fade = easeOutCubic(Math.min(1, localTimeMs / 300))
    ctx.globalAlpha = fade
    ctx.fillStyle = palette.ink
    ctx.font = `600 22px ${FONT_SERIF}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const openTitle =
      locale === 'en' ? 'Grimoire Opening' : '魔典开局布置'
    ctx.fillText(openTitle, feedPanel.x + feedPanel.w / 2, feedPanel.y + feedPanel.h / 2 - 14)

    ctx.fillStyle = palette.inkMuted
    ctx.font = `400 14px ${FONT_SANS}`
    const openSub =
      locale === 'en'
        ? `${match.players.length} Seated · ${timeline.totalSteps} Log Entries`
        : `${match.players.length} 位入座 · 共 ${timeline.totalSteps} 条复盘记录`
    ctx.fillText(openSub, feedPanel.x + feedPanel.w / 2, feedPanel.y + feedPanel.h / 2 + 18)
    ctx.restore()
    return
  }

  // Render active subtitle card + muted prior entries (responsive for 16:9 & 9:16)
  const enterT = easeOutCubic(Math.min(1, localTimeMs / 240))
  const innerX = feedPanel.x + 18
  const innerW = feedPanel.w - 36
  const isPortrait = metrics.aspectRatio === '9:16'
  const activeFontPx = isPortrait ? 19 : 17
  const activeLineH = isPortrait ? 28 : 25

  const activePlain = formatReplayEventPlainText(
    frame.event,
    frame.playersBefore,
    match.script.roles,
    config.perspective,
    locale,
  )
  ctx.font = `500 ${activeFontPx}px ${FONT_SANS}`
  const activeLines = wrapCanvasTextLines(
    activePlain || '—',
    innerW - 28,
    (s) => ctx.measureText(s).width,
    isPortrait ? 5 : 4,
  )

  const recentBeforeCount = isPortrait ? 2 : 3
  const recentSteps: ReplayFrame[] = []
  for (
    let i = Math.max(1, frame.stepIndex - recentBeforeCount);
    i < frame.stepIndex;
    i += 1
  ) {
    recentSteps.push(timeline.frames[i]!)
  }

  // Draw prior dimmed steps at the top of feed area
  let cursorY = feedPanel.y + 56
  for (const prev of recentSteps) {
    if (!prev.event) continue
    const prevPlain = formatReplayEventPlainText(
      prev.event,
      prev.playersBefore,
      match.script.roles,
      config.perspective,
      locale,
    )
    ctx.fillStyle = palette.inkMuted
    ctx.globalAlpha = 0.72
    ctx.font = `600 11px ${FONT_SANS}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    ctx.fillText(`${prev.phaseCode} · #${prev.stepIndex}`, innerX, cursorY)
    cursorY += 16

    ctx.font = `400 13px ${FONT_SANS}`
    const prevLines = wrapCanvasTextLines(
      prevPlain,
      innerW - 8,
      (s) => ctx.measureText(s).width,
      2,
    )
    for (const line of prevLines) {
      ctx.fillText(line, innerX, cursorY)
      cursorY += 18
    }
    cursorY += 10
  }

  // Draw highlighted active card with subtle GPU-style Y slide + fade-in
  const cardH = Math.max(88, 42 + activeLines.length * activeLineH)
  const cardY = Math.min(
    feedPanel.y + feedPanel.h - cardH - 18,
    Math.max(cursorY + 6, feedPanel.y + (isPortrait ? 185 : 230)),
  ) + (1 - enterT) * 8

  ctx.save()
  ctx.globalAlpha = 0.25 + 0.75 * enterT
  drawRoundedRectPath(ctx, innerX, cardY, innerW, cardH, 3)
  ctx.fillStyle = palette.panel
  ctx.fill()
  ctx.strokeStyle = palette.brass
  ctx.lineWidth = 1.25
  ctx.stroke()

  // Left mineral brass accent bar
  ctx.fillStyle = palette.accent
  ctx.fillRect(innerX, cardY, 3.5, cardH)

  ctx.fillStyle = palette.brass
  ctx.font = `600 12px ${FONT_SANS}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  ctx.fillText(
    `${frame.phaseCode} · ${frame.phaseLabel} · #${frame.stepIndex}`,
    innerX + 14,
    cardY + 12,
  )

  ctx.fillStyle = palette.ink
  ctx.font = `500 ${activeFontPx}px ${FONT_SANS}`
  activeLines.forEach((line, idx) => {
    ctx.fillText(line, innerX + 14, cardY + 34 + idx * activeLineH)
  })
  ctx.restore()

  ctx.restore()
}

function drawFooter(
  ctx: CanvasRenderingContext2D,
  timeline: ReplayTimeline,
  schedule: ReplayVideoSchedule,
  cursor: ResolvedVideoFrameCursor,
  config: ReplayVideoExportConfig,
  metrics: ReplayVideoMetrics,
  locale: AppLocale,
) {
  const { footer } = metrics
  const palette = REPLAY_VELLUM_PALETTE

  ctx.save()
  // Progress track
  const trackY = footer.y + 8
  const trackH = 3
  drawRoundedRectPath(ctx, footer.x, trackY, footer.w, trackH, 1.5)
  ctx.fillStyle = palette.deep
  ctx.fill()
  ctx.strokeStyle = palette.line
  ctx.lineWidth = 0.75
  ctx.stroke()

  const fillW = Math.max(0, footer.w * cursor.globalProgress)
  if (fillW > 0) {
    drawRoundedRectPath(ctx, footer.x, trackY, fillW, trackH, 1.5)
    ctx.fillStyle = palette.brass
    ctx.fill()
  }

  // Phase tick markers on track
  if (schedule.totalDurationMs > 0) {
    const seenPhases = new Set<string>()
    for (const seg of schedule.segments) {
      if (seg.kind !== 'step') continue
      const segFrame = timeline.frames[seg.frameIndex]
      const pid = segFrame?.phase?.id
      if (!pid || seenPhases.has(pid)) continue
      seenPhases.add(pid)
      const x = footer.x + (seg.startMs / schedule.totalDurationMs) * footer.w
      ctx.fillStyle = palette.accent
      ctx.fillRect(x - 1, trackY - 2, 2, trackH + 4)
    }
  }

  // Watermark left & storyteller signature right
  const watermark = resolveWatermarkText(config.watermarkText ?? '', locale)
  const labelY = footer.y + 26
  ctx.fillStyle = palette.inkMuted
  ctx.font = `400 11px ${FONT_SANS}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(watermark, footer.x + 2, labelY)

  const signature = (config.storytellerSignature ?? '').trim()
  if (signature) {
    ctx.fillStyle = palette.ink
    ctx.font = `400 18px ${SIGNATURE_FONT_STACK}`
    ctx.textAlign = 'right'
    ctx.fillText(signature, footer.x + footer.w - 4, labelY)
  }

  ctx.restore()
}

/**
 * Render a single deterministic frame at `timeMs` onto a Canvas 2D context using the
 * locked Vellum Grimoire parchment aesthetic (no CSS `var()`, zero shadows/glows).
 */
export function renderReplayVideoFrame(
  ctx: CanvasRenderingContext2D,
  input: RenderReplayVideoFrameInput,
): ResolvedVideoFrameCursor {
  const locale = input.config.locale ?? getCurrentLocale()
  const metrics =
    input.metrics ?? getReplayVideoMetrics(input.config.aspectRatio)
  const schedule =
    input.schedule ?? buildReplayVideoSchedule(input.timeline, input.config)
  const cursor = resolveFrameAtTimeMs(input.timeline, schedule, input.timeMs)
  const palette = REPLAY_VELLUM_PALETTE

  // Desk & sheet background
  ctx.save()
  ctx.fillStyle = palette.desk
  ctx.fillRect(0, 0, metrics.width, metrics.height)

  drawRoundedRectPath(
    ctx,
    metrics.sheet.x,
    metrics.sheet.y,
    metrics.sheet.w,
    metrics.sheet.h,
    4,
  )
  ctx.fillStyle = palette.panel
  ctx.fill()
  ctx.strokeStyle = palette.line
  ctx.lineWidth = 1.25
  ctx.stroke()

  drawCornerTicks(ctx, metrics.sheet, palette.brass, 12)

  drawHeader(ctx, input.match, cursor, input.config, metrics, locale)
  drawTableStage(
    ctx,
    input.match,
    input.timeline,
    cursor,
    input.config,
    input.assets,
    metrics,
    locale,
  )
  drawFeedPanel(
    ctx,
    input.match,
    input.timeline,
    cursor,
    input.config,
    metrics,
    locale,
  )
  drawFooter(
    ctx,
    input.timeline,
    schedule,
    cursor,
    input.config,
    metrics,
    locale,
  )

  ctx.restore()
  return cursor
}
