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
import {
  resolveReplayBubbleLayout,
  type ReplayBubbleLayout,
} from '@/ui/lib/replayBubbleLayout'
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

export function easeInCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t))
  return clamped * clamped * clamped
}

export function easeInOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t))
  return clamped < 0.5
    ? 4 * clamped * clamped * clamped
    : 1 - Math.pow(-2 * clamped + 2, 3) / 2
}

/**
 * Clockwise staggered opening seat reveal proportionally scaled to `openingDurationMs`.
 * Returns `{ opacity: 1, scale: 1 }` once outside the opening choreography.
 */
export function computeReplaySeatReveal(
  seatIndex: number,
  totalSeats: number,
  openingTimeMs: number,
  openingDurationMs = 850,
): { opacity: number; scale: number } {
  if (openingTimeMs < 0) return { opacity: 1, scale: 1 }
  const safeTotal = Math.max(200, openingDurationMs)
  const startLead = safeTotal * 0.1
  const staggerSpan = safeTotal * 0.42
  const perSeatDelay = totalSeats > 1 ? staggerSpan / (totalSeats - 1) : 0
  const seatDur = Math.max(90, safeTotal * 0.46)
  const delay = startLead + Math.max(0, seatIndex) * perSeatDelay
  const t = Math.max(0, Math.min(1, (openingTimeMs - delay) / seatDur))
  const eased = easeOutCubic(t)
  return {
    opacity: eased,
    scale: 0.88 + 0.12 * eased,
  }
}

export interface ArcCometProgress {
  drawProgress: number
  cometProgress: number
  cometOpacity: number
  targetRingPulse: number
  fadeOutAlpha: number
}

/**
 * Compute continuous arc draw + travelling mineral diamond comet + target arrival ring pulse
 * with calm ease-in-out glide across any active step duration (`1x` through `4x`).
 */
export function computeArcCometProgress(
  localTimeMs: number,
  segmentDurationMs = 900,
): ArcCometProgress {
  const safeDuration = Math.max(200, segmentDurationMs)
  const p = Math.max(0, Math.min(1, localTimeMs / safeDuration))
  const drawProgress = easeOutCubic(Math.min(1, p / 0.4))
  const cometRaw = Math.max(0, Math.min(1, (p - 0.16) / 0.68))
  const cometProgress = easeInOutCubic(cometRaw)

  let cometOpacity = 0
  if (p >= 0.14 && p <= 0.86) {
    const fadeIn = Math.min(1, (p - 0.14) / 0.12)
    const fadeOut = Math.min(1, (0.86 - p) / 0.12)
    cometOpacity = Math.max(0, Math.min(1, fadeIn * fadeOut))
  }

  let targetRingPulse = 0
  if (p >= 0.66 && p <= 0.96) {
    targetRingPulse = Math.max(0, Math.min(1, (p - 0.66) / 0.3))
  }

  const fadeOutAlpha =
    p > 0.84 ? Math.max(0.4, 1 - 0.6 * easeInCubic((p - 0.84) / 0.16)) : 1

  return {
    drawProgress,
    cometProgress,
    cometOpacity,
    targetRingPulse,
    fadeOutAlpha,
  }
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
      : segment.kind === 'ending'
        ? locale === 'en'
          ? 'Ending'
          : '终局'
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

function drawPhaseCutOverlay(
  ctx: CanvasRenderingContext2D,
  cursor: ResolvedVideoFrameCursor,
  tablePanel: ReplayVideoRect,
  centerY: number,
  locale: AppLocale,
) {
  const { segment, frame, localTimeMs } = cursor
  const isTopNonBlocking =
    segment.kind === 'step' && frame.isPhaseTransition && Boolean(frame.phase)
  if (segment.kind !== 'phase-cut' && !isTopNonBlocking) return

  const dur = isTopNonBlocking
    ? Math.min(580, Math.max(200, segment.durationMs * 0.82))
    : Math.max(140, segment.durationMs)
  if (localTimeMs > dur) return

  const enterEnd = isTopNonBlocking ? dur * 0.26 : Math.min(200, dur * 0.36)
  const exitStart = isTopNonBlocking
    ? dur * 0.7
    : Math.max(enterEnd + 40, dur - 140)

  let progress = 1
  if (localTimeMs < enterEnd) {
    progress = easeOutCubic(localTimeMs / Math.max(1, enterEnd))
  } else if (localTimeMs > exitStart) {
    progress =
      1 -
      easeInOutCubic(
        (localTimeMs - exitStart) / Math.max(1, dur - exitStart),
      )
  }
  if (progress <= 0.01) return

  const palette = REPLAY_VELLUM_PALETTE
  const isNight = frame.phase?.kind === 'night'
  const accentColor = isNight ? palette.crystal : palette.accent
  const cx = tablePanel.x + tablePanel.w / 2
  const slideY =
    (1 - progress) *
    (isTopNonBlocking ? -5 : localTimeMs < enterEnd ? 8 : -6)

  ctx.save()
  ctx.globalAlpha = progress

  if (!isTopNonBlocking) {
    const ruleHalfW = tablePanel.w * 0.42 * progress
    ctx.fillStyle = 'rgba(246, 241, 229, 0.82)'
    ctx.fillRect(
      tablePanel.x + 16,
      centerY - 28 + slideY,
      tablePanel.w - 32,
      56,
    )

    // Center-outward 1px brass drafting rule (legacy centered phase-cut only)
    ctx.strokeStyle = palette.brass
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(cx - ruleHalfW, centerY + slideY)
    ctx.lineTo(cx + ruleHalfW, centerY + slideY)
    ctx.stroke()
  }

  const bannerText =
    locale === 'en'
      ? `${frame.phaseCode} · ${frame.phaseEnLabel || frame.phaseLabel}`
      : `${frame.phaseCode} · ${frame.phaseLabel}`
  ctx.font = isTopNonBlocking ? `600 12px ${FONT_SERIF}` : `600 15px ${FONT_SERIF}`
  const cardW = Math.max(
    isTopNonBlocking ? 108 : 150,
    ctx.measureText(bannerText).width + (isTopNonBlocking ? 26 : 44),
  )
  const cardH = isTopNonBlocking ? 26 : 38
  const cardX = isTopNonBlocking ? tablePanel.x + 14 : cx - cardW / 2
  const cardY = isTopNonBlocking ? tablePanel.y + 14 + slideY : centerY - cardH / 2 + slideY
  const badgeCenterX = cardX + cardW / 2

  drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, 3)
  ctx.fillStyle = palette.elevated
  ctx.fill()
  ctx.strokeStyle = accentColor
  ctx.lineWidth = 1.25
  ctx.stroke()

  // Left & right mineral diamonds on card edge
  for (const dx of [cardX, cardX + cardW]) {
    ctx.beginPath()
    ctx.moveTo(dx, cardY + cardH / 2 - 4)
    ctx.lineTo(dx + 4, cardY + cardH / 2)
    ctx.lineTo(dx, cardY + cardH / 2 + 4)
    ctx.lineTo(dx - 4, cardY + cardH / 2)
    ctx.closePath()
    ctx.fillStyle = palette.brass
    ctx.fill()
  }

  ctx.fillStyle = palette.ink
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(bannerText, badgeCenterX, cardY + cardH / 2 + 0.5)

  ctx.restore()
}

function drawTableSpeechBubble(
  ctx: CanvasRenderingContext2D,
  match: Match,
  timeline: ReplayTimeline,
  cursor: ResolvedVideoFrameCursor,
  layout: ReplayBubbleLayout,
  perspective: ReplayPerspective,
  tableCenterX: number,
  tableCenterY: number,
  tableDiameter: number,
  locale: AppLocale,
) {
  if (layout.mode === 'none') return
  const palette = REPLAY_VELLUM_PALETTE
  const { frame, segment, localTimeMs } = cursor
  const enterDur = Math.min(220, Math.max(90, segment.durationMs * 0.3))
  const enterT = easeOutCubic(Math.min(1, localTimeMs / enterDur))
  if (enterT <= 0.01) return

  const cx = tableCenterX + layout.offsetXRatio * tableDiameter
  const cy = tableCenterY + layout.offsetYRatio * tableDiameter
  const scale = 0.95 + 0.05 * enterT

  if (layout.kind === 'ending') {
    const outcome = timeline.outcome
    let stampText = locale === 'en' ? 'Replay Complete' : '复盘完结'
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
    const cardW = Math.min(tableDiameter * 0.56, 224)
    const cardH = 84
    ctx.save()
    ctx.translate(cx, cy)
    ctx.scale(scale, scale)
    ctx.globalAlpha = enterT
    drawRoundedRectPath(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 2)
    ctx.fillStyle = 'rgba(251, 248, 240, 0.96)'
    ctx.fill()
    ctx.strokeStyle = stampColor
    ctx.lineWidth = 1.5
    ctx.stroke()
    drawRoundedRectPath(ctx, -cardW / 2 + 4, -cardH / 2 + 4, cardW - 8, cardH - 8, 2)
    ctx.lineWidth = 0.8
    ctx.stroke()
    ctx.fillStyle = stampColor
    ctx.font = `600 18px ${FONT_SERIF}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(stampText, 0, -9, cardW - 20)
    ctx.fillStyle = palette.inkMuted
    ctx.font = `500 10px ${FONT_SANS}`
    const sub =
      locale === 'en'
        ? `${match.players.length} players · ${timeline.totalSteps} entries`
        : `${match.players.length} 位玩家 · 共 ${timeline.totalSteps} 条记录`
    ctx.fillText(sub, 0, 18, cardW - 20)
    ctx.restore()
    return
  }

  if (!frame.event) return
  const plain = formatReplayEventPlainText(
    frame.event,
    frame.playersBefore,
    match.script.roles,
    perspective,
    locale,
  )
  const maxCardW = Math.max(128, Math.round(layout.maxWidthRatio * tableDiameter))
  const padX = 11
  const padY = 8
  const fontPx = 11.5
  const lineH = 16
  ctx.save()
  ctx.font = `500 ${fontPx}px ${FONT_SANS}`
  const maxLines = layout.mode === 'centered' ? 5 : 4
  const lines = wrapCanvasTextLines(
    plain || '—',
    maxCardW - padX * 2,
    (s) => ctx.measureText(s).width,
    maxLines,
  )
  const maxMeasured = lines.reduce(
    (acc, line) => Math.max(acc, ctx.measureText(line).width),
    92,
  )
  const cardW = Math.min(maxCardW, Math.max(118, Math.ceil(maxMeasured + padX * 2 + 2)))
  const cardH = padY * 2 + 17 + Math.max(1, lines.length) * lineH
  const phaseColor =
    frame.phase?.kind === 'night'
      ? palette.crystal
      : frame.phase?.kind === 'day'
        ? palette.brass
        : palette.accent

  ctx.translate(cx, cy)
  ctx.scale(scale, scale)
  ctx.globalAlpha = enterT

  const x0 = -cardW / 2
  const y0 = -cardH / 2
  drawRoundedRectPath(ctx, x0, y0, cardW, cardH, 2)
  ctx.fillStyle = 'rgba(251, 248, 240, 0.96)'
  ctx.fill()
  ctx.strokeStyle = palette.line
  ctx.lineWidth = 1
  ctx.stroke()

  // Phase-colored 3px left copperplate bar
  ctx.fillStyle = phaseColor
  ctx.fillRect(x0, y0, 3, cardH)

  // Directional copperplate diamond beak pointing toward anchor seat
  if (layout.pointerSide) {
    const frac = layout.pointerOffsetPct / 100
    let px = 0
    let py = 0
    let strokeColor = palette.line
    if (layout.pointerSide === 'top') {
      px = x0 + cardW * frac
      py = y0
    } else if (layout.pointerSide === 'bottom') {
      px = x0 + cardW * frac
      py = y0 + cardH
    } else if (layout.pointerSide === 'left') {
      px = x0
      py = y0 + cardH * frac
      strokeColor = phaseColor
    } else {
      px = x0 + cardW
      py = y0 + cardH * frac
    }
    const r = 4.6
    ctx.beginPath()
    ctx.moveTo(px, py - r)
    ctx.lineTo(px + r, py)
    ctx.lineTo(px, py + r)
    ctx.lineTo(px - r, py)
    ctx.closePath()
    ctx.fillStyle = palette.elevated
    ctx.fill()
    ctx.strokeStyle = strokeColor
    ctx.lineWidth = 1
    ctx.stroke()
  }

  // Header metadata row
  ctx.fillStyle = palette.inkMuted
  ctx.font = `600 9.5px ${FONT_SANS}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  ctx.fillText(`${frame.phaseCode} · ${frame.phaseLabel}`, x0 + padX, y0 + padY)
  ctx.textAlign = 'right'
  ctx.fillText(`#${frame.stepIndex}`, x0 + cardW - padX + 2, y0 + padY)

  // Body lines
  ctx.fillStyle = palette.ink
  ctx.font = `500 ${fontPx}px ${FONT_SANS}`
  ctx.textAlign = 'left'
  lines.forEach((line, idx) => {
    ctx.fillText(line, x0 + padX, y0 + padY + 17 + idx * lineH)
  })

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
  const { frame, segment, localTimeMs, totalTimeMs } = cursor
  const perspective = config.perspective
  const isOpening = segment.kind === 'opening'
  const isPhaseCut = segment.kind === 'phase-cut'

  ctx.save()
  drawRoundedRectPath(ctx, tablePanel.x, tablePanel.y, tablePanel.w, tablePanel.h, 4)
  ctx.fillStyle = palette.elevated
  ctx.fill()
  ctx.strokeStyle = palette.line
  ctx.lineWidth = 1
  ctx.stroke()
  drawCornerTicks(ctx, tablePanel, palette.brass, 9)

  // Continuous slow rotating outer astrolabe ring & 12 cardinal ticks (~3 deg/s)
  const sweepProgress = isOpening
    ? easeOutCubic(
        Math.min(1, localTimeMs / Math.max(150, segment.durationMs * 0.52)),
      )
    : 1
  const rotAngle = (totalTimeMs / 1000) * (Math.PI / 60)

  ctx.save()
  ctx.translate(tableCenterX, tableCenterY)
  ctx.rotate(rotAngle)
  ctx.strokeStyle = palette.lineSoft
  ctx.lineWidth = 1
  ctx.setLineDash([4, 5])
  ctx.beginPath()
  ctx.arc(
    0,
    0,
    tableRadius,
    -Math.PI / 2,
    -Math.PI / 2 + Math.PI * 2 * sweepProgress,
  )
  ctx.stroke()
  ctx.setLineDash([])

  if (sweepProgress > 0.25) {
    ctx.globalAlpha = Math.min(1, (sweepProgress - 0.25) / 0.75) * 0.55
    ctx.strokeStyle = palette.brass
    ctx.lineWidth = 1
    for (let t = 0; t < 12; t += 1) {
      const a = (t * Math.PI) / 6
      const rIn = tableRadius - 4
      const rOut = tableRadius + (t % 3 === 0 ? 5 : 2.5)
      ctx.beginPath()
      ctx.moveTo(Math.cos(a) * rIn, Math.sin(a) * rIn)
      ctx.lineTo(Math.cos(a) * rOut, Math.sin(a) * rOut)
      ctx.stroke()
    }
  }
  ctx.restore()

  // Inner concentric astrolabe guide ring
  ctx.save()
  ctx.strokeStyle = palette.lineSoft
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.arc(
    tableCenterX,
    tableCenterY,
    crystalRadius + 14,
    -Math.PI / 2,
    -Math.PI / 2 + Math.PI * 2 * sweepProgress,
  )
  ctx.stroke()
  ctx.restore()

  const displayPlayers =
    perspective === 'blind'
      ? maskPlayersForBlindReplay(frame.playersAfter)
      : frame.playersAfter
  const sorted = displayPlayers.slice().sort((a, b) => a.seatIndex - b.seatIndex)
  const tableDiameter = tableRadius * 2
  const innerSafePx = Math.max(64, tableRadius - seatDiscRadius - 26)
  const bubbleLayout = resolveReplayBubbleLayout({
    frame,
    segmentKind: segment.kind,
    players: sorted,
    roles: match.script.roles,
    options: {
      innerSafeRatio: innerSafePx / tableDiameter,
      maxWidthRatio: 0.48,
      centeredMaxWidthRatio: 0.58,
      estHalfHeightRatio: 0.13,
    },
  })

  // Center frosted crystal ball (full opacity at opening; dims to watermark when bubble shows)
  const crystalT = isOpening
    ? easeOutCubic(
        Math.max(
          0,
          Math.min(
            1,
            (localTimeMs - segment.durationMs * 0.1) /
              Math.max(150, segment.durationMs * 0.5),
          ),
        ),
      )
    : 1
  const bubbleFadeDur = Math.min(220, Math.max(90, segment.durationMs * 0.3))
  const crystalDimAlpha =
    bubbleLayout.mode === 'none'
      ? 1
      : segment.kind === 'step' && frame.stepIndex === 1
        ? 1 - 0.84 * easeOutCubic(Math.min(1, localTimeMs / bubbleFadeDur))
        : 0.16
  const crystalScale = 0.9 + 0.1 * crystalT
  ctx.save()
  ctx.translate(tableCenterX, tableCenterY)
  ctx.scale(crystalScale, crystalScale)
  ctx.globalAlpha = crystalT * crystalDimAlpha
  ctx.beginPath()
  ctx.arc(0, 0, crystalRadius, 0, Math.PI * 2)
  ctx.fillStyle = palette.panel
  ctx.fill()
  ctx.strokeStyle = palette.brass
  ctx.lineWidth = 1.5
  ctx.stroke()

  if (assets.logoImg) {
    drawCircularClippedImage(
      ctx,
      assets.logoImg,
      0,
      0,
      crystalRadius - 3,
      'contain',
      6,
    )
  } else {
    ctx.strokeStyle = palette.line
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.arc(0, 0, crystalRadius - 8, 0, Math.PI * 2)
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
    const startY = -((emblemLines.length - 1) * 16) / 2
    emblemLines.forEach((line, idx) => {
      ctx.fillText(line, 0, startY + idx * 16)
    })
  }
  ctx.restore()

  // Astrolabe arcs (mapped from 800x800 geometry space using exact tableRadius)
  const radiusPct = 36
  const scaleFactor = tableRadius / (radiusPct * 8)

  const stepLocalMs = segment.kind === 'step' ? localTimeMs : segment.kind === 'ending' ? 9999 : 0
  const cometTiming = computeArcCometProgress(stepLocalMs, segment.durationMs)
  const targetArrivedIds = new Map<string, string>()

  if (
    !isPhaseCut &&
    frame.narrativeArcs &&
    frame.narrativeArcs.arcs.length > 0 &&
    sorted.length >= 2
  ) {
    const geoms = buildAstrolabeArcGeometries(
      frame.narrativeArcs.arcs,
      sorted,
      radiusPct,
      frame.narrativeArcs.activeEventId,
    )

    for (const arc of geoms) {
      const color = ASTROLABE_ARC_HEX[arc.tone]
      const toScreen = (vx: number, vy: number): Point2D => ({
        x: tableCenterX + (vx - 400) * scaleFactor,
        y: tableCenterY + (vy - 400) * scaleFactor,
      })
      const p0 = toScreen(arc.startX, arc.startY)
      const p1 = toScreen(arc.cpX, arc.cpY)
      const p2 = toScreen(arc.endX, arc.endY)

      const tArc = arc.emphasized
        ? segment.kind === 'step'
          ? cometTiming.drawProgress
          : 1
        : 1
      const sub = computeBezierArcSubpath(p0, p1, p2, tArc)

      if (arc.emphasized && segment.kind === 'step' && cometTiming.targetRingPulse > 0) {
        targetArrivedIds.set(arc.toPlayerId, color)
      }

      ctx.save()
      ctx.strokeStyle = color
      ctx.lineWidth = arc.emphasized ? 1.85 : 1.1
      ctx.globalAlpha = arc.emphasized
        ? 0.92 * (segment.kind === 'step' ? cometTiming.fadeOutAlpha : 0.72)
        : 0.38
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

      // Travelling solid copperplate mineral diamond along active Bezier arc
      if (
        arc.emphasized &&
        segment.kind === 'step' &&
        cometTiming.cometOpacity > 0.02
      ) {
        const cometPt = computeBezierArcSubpath(
          p0,
          p1,
          p2,
          cometTiming.cometProgress,
        ).end
        const dSize = 4.6
        ctx.setLineDash([])
        ctx.globalAlpha = cometTiming.cometOpacity
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.moveTo(cometPt.x, cometPt.y - dSize)
        ctx.lineTo(cometPt.x + dSize, cometPt.y)
        ctx.lineTo(cometPt.x, cometPt.y + dSize)
        ctx.lineTo(cometPt.x - dSize, cometPt.y)
        ctx.closePath()
        ctx.fill()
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
  const statusChangedSet = new Set(frame.diff.statusChangedIds)

  const n = Math.max(sorted.length, 1)
  sorted.forEach((player, i) => {
    const reveal = isOpening
      ? computeReplaySeatReveal(i, n, localTimeMs, segment.durationMs)
      : { opacity: 1, scale: 1 }
    if (reveal.opacity <= 0.01) return

    const angle = (Math.PI * 2 * i) / n - Math.PI / 2
    const cx = tableCenterX + tableRadius * Math.cos(angle)
    const cy = tableCenterY + tableRadius * Math.sin(angle)

    const { mainRole: perceivedRole, overrideRole, trueRole } = resolveSeatRoles(
      player,
      roleById,
    )
    const status = frame.statusesAfter.get(player.id)
    const isDead = Boolean(status?.dead)
    const isInvolved =
      !isOpening && !isPhaseCut && Boolean(involvedSet?.has(player.id))
    const roleChanged =
      segment.kind === 'step' &&
      perspective === 'omniscient' &&
      roleChangedSet.has(player.id)
    const statusChanged =
      segment.kind === 'step' && statusChangedSet.has(player.id)

    ctx.save()
    ctx.translate(cx, cy)
    ctx.scale(reveal.scale, reveal.scale)
    ctx.globalAlpha = reveal.opacity

    // Smooth outer highlight ring (ease-in & arrival ripple)
    const ringEnterDur = Math.max(60, segment.durationMs * 0.22)
    const rolePulseDur = Math.min(240, Math.max(100, segment.durationMs * 0.42))
    const flipDur = Math.min(220, Math.max(90, segment.durationMs * 0.38))

    if (isInvolved) {
      const ringAlpha =
        segment.kind === 'step'
          ? easeOutCubic(Math.min(1, localTimeMs / ringEnterDur)) *
            cometTiming.fadeOutAlpha
          : 0.72
      ctx.save()
      ctx.globalAlpha *= ringAlpha
      ctx.beginPath()
      ctx.arc(0, 0, seatDiscRadius + 5, 0, Math.PI * 2)
      ctx.strokeStyle = activeArcHex
      ctx.lineWidth = 1.75
      ctx.stroke()

      const arrivalColor = targetArrivedIds.get(player.id)
      if (arrivalColor && cometTiming.targetRingPulse > 0) {
        const pulse = cometTiming.targetRingPulse
        ctx.globalAlpha *= (1 - pulse) * 0.85
        ctx.beginPath()
        ctx.arc(0, 0, seatDiscRadius + 5 + pulse * 8, 0, Math.PI * 2)
        ctx.strokeStyle = arrivalColor
        ctx.lineWidth = 1.25
        ctx.stroke()
      }
      ctx.restore()
    } else if (roleChanged && localTimeMs < rolePulseDur) {
      const pulseAlpha = 1 - localTimeMs / rolePulseDur
      ctx.save()
      ctx.globalAlpha *= pulseAlpha
      ctx.beginPath()
      ctx.arc(0, 0, seatDiscRadius + 5 + (1 - pulseAlpha) * 4, 0, Math.PI * 2)
      ctx.strokeStyle = palette.brass
      ctx.lineWidth = 1.5
      ctx.stroke()
      ctx.restore()
    }

    // Subtle scaleX horizontal flip when role changes during omniscient step
    const discScaleX =
      roleChanged && localTimeMs < flipDur
        ? Math.max(0.18, Math.abs(Math.cos((localTimeMs / flipDur) * Math.PI)))
        : 1

    ctx.save()
    ctx.scale(discScaleX, 1)

    // Untouched parchment circular disc
    if (assets.roleDiscBg) {
      drawCircularClippedImage(
        ctx,
        assets.roleDiscBg,
        0,
        0,
        seatDiscRadius,
        'cover',
      )
    } else {
      ctx.beginPath()
      ctx.arc(0, 0, seatDiscRadius, 0, Math.PI * 2)
      ctx.fillStyle = palette.panel
      ctx.fill()
    }
    ctx.beginPath()
    ctx.arc(0, 0, seatDiscRadius, 0, Math.PI * 2)
    ctx.strokeStyle = palette.line
    ctx.lineWidth = 1
    ctx.stroke()

    if (isDead) {
      ctx.globalAlpha *= 0.62
    }

    if (perspective === 'blind') {
      ctx.fillStyle = palette.ink
      ctx.font = `600 ${Math.round(seatDiscRadius * 0.62)}px ${FONT_SERIF}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(String(player.seatIndex + 1), 0, 1)
    } else if (perceivedRole) {
      const iconImg = assets.roleIcons.get(perceivedRole.id)
      if (iconImg) {
        drawCircularClippedImage(
          ctx,
          iconImg,
          0,
          0,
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
        ctx.fillText(roleLabel.slice(0, 2), 0, 0)
      }

      if (overrideRole) {
        const medR = Math.round(seatDiscRadius * 0.44)
        const mx = seatDiscRadius * 0.68
        const my = seatDiscRadius * 0.68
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
      ctx.fillText(String(player.seatIndex + 1), 0, 0)
    }

    ctx.restore()

    // Top-left compact seat badge (in omniscient mode)
    if (perspective === 'omniscient') {
      const badgeR = 8
      const bx = -seatDiscRadius * 0.72
      const by = -seatDiscRadius * 0.72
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
      const shroudDur = Math.min(340, Math.max(130, segment.durationMs * 0.48))
      const isFreshDeath =
        segment.kind === 'step' &&
        diedSet.has(player.id) &&
        localTimeMs < shroudDur
      const shroudT = isFreshDeath ? easeOutCubic(localTimeMs / shroudDur) : 1
      drawShroudMarker(
        ctx,
        0,
        -seatDiscRadius - 4,
        shroudT * reveal.opacity,
        (1 - shroudT) * -16,
      )
    }

    // Player name + omniscient role caption below disc
    const inkColor = resolveSeatInk(player, trueRole, perspective)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    ctx.fillStyle = isDead ? palette.inkMuted : palette.ink
    ctx.font = `600 11px ${FONT_SANS}`
    const nameY = seatDiscRadius + 4
    ctx.fillText(player.name, 0, nameY, 94)

    let nextCaptionY = nameY + 13
    if (perspective === 'omniscient' && perceivedRole) {
      const roleText = overrideRole
        ? `${localizeRoleName(perceivedRole, locale)}(${localizeRoleName(overrideRole, locale)})`
        : localizeRoleName(perceivedRole, locale)
      ctx.fillStyle = inkColor
      ctx.font = `500 10px ${FONT_SANS}`
      ctx.fillText(roleText, 0, nextCaptionY, 96)
      nextCaptionY += 12
    }

    // Status pills (poisoned / drunk / mad / custom) with pop entrance
    const statusTags = formatPlayerStatusTags(
      status,
      timeline.customStatusColors,
      locale,
    )
    if (statusTags.length > 0) {
      const pillDur = Math.min(240, Math.max(100, segment.durationMs * 0.38))
      const pillT =
        statusChanged && localTimeMs < pillDur
          ? easeOutCubic(localTimeMs / pillDur)
          : 1
      const pillScale = 0.78 + 0.22 * pillT
      const pillLabel = statusTags.map((s) => s.label).slice(0, 2).join('·')
      ctx.font = `500 9px ${FONT_SANS}`
      const pillW = Math.min(86, ctx.measureText(pillLabel).width + 10)
      ctx.save()
      ctx.translate(0, nextCaptionY + 7.5)
      ctx.scale(pillScale, pillScale)
      ctx.globalAlpha *= pillT
      drawRoundedRectPath(ctx, -pillW / 2, -6.5, pillW, 13, 2)
      ctx.fillStyle = statusTags[0]!.color.bg
      ctx.fill()
      ctx.strokeStyle = statusTags[0]!.color.border
      ctx.lineWidth = 0.8
      ctx.stroke()
      ctx.fillStyle = statusTags[0]!.color.text
      ctx.textBaseline = 'middle'
      ctx.fillText(pillLabel, 0, 0, pillW - 6)
      ctx.restore()
    }

    ctx.restore()
  })

  // Omniscient Demon Bluffs compact footer strip inside table panel
  if (
    perspective === 'omniscient' &&
    config.showDemonBluffs !== false &&
    timeline.demonBluffRoleIds.length > 0
  ) {
    const stripFade = isOpening
      ? easeOutCubic(
          Math.max(
            0,
            Math.min(
              1,
              (localTimeMs - segment.durationMs * 0.28) /
                Math.max(120, segment.durationMs * 0.44),
            ),
          ),
        )
      : 1
    if (stripFade > 0.01) {
      const stripH = 30
      const stripY = tablePanel.y + tablePanel.h - stripH - 8
      const stripW = Math.min(tablePanel.w - 32, 420)
      const stripX = tablePanel.x + (tablePanel.w - stripW) / 2
      ctx.save()
      ctx.globalAlpha = stripFade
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
  }

  // In-table directional speech bubble / ending outcome seal (mirrors web stage)
  drawTableSpeechBubble(
    ctx,
    match,
    timeline,
    cursor,
    bubbleLayout,
    perspective,
    tableCenterX,
    tableCenterY,
    tableDiameter,
    locale,
  )

  // Copperplate chapter transition banner overlay during phase-cut segments
  drawPhaseCutOverlay(ctx, cursor, tablePanel, tableCenterY, locale)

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
  const delayMs = cursor.segment.durationMs * 0.16
  const stampDur = Math.max(160, cursor.segment.durationMs * 0.42)
  const rawT = Math.max(0, Math.min(1, (cursor.localTimeMs - delayMs) / stampDur))
  const t = easeOutCubic(rawT)
  if (t <= 0.01) return
  const scale = 1.12 - 0.12 * t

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
  const cardW = Math.min(box.w - 40, 320)
  const cardH = 112

  // Subtle single ripple border ring as stamp lands
  if (rawT > 0.15 && rawT < 1) {
    const rippleT = (rawT - 0.15) / 0.85
    const rScale = 1 + 0.07 * rippleT
    ctx.save()
    ctx.translate(cx, cy)
    ctx.scale(rScale, rScale)
    ctx.globalAlpha = (1 - rippleT) * 0.45
    drawRoundedRectPath(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 4)
    ctx.strokeStyle = stampColor
    ctx.lineWidth = 1.25
    ctx.stroke()
    ctx.restore()
  }

  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(scale, scale)
  ctx.globalAlpha = t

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
  ctx.font = `600 24px ${FONT_SERIF}`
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

interface FeedLayoutCard {
  frame: ReplayFrame
  lines: string[]
  y: number
  height: number
}

function drawContinuousScrollingFeed(
  ctx: CanvasRenderingContext2D,
  match: Match,
  timeline: ReplayTimeline,
  cursor: ResolvedVideoFrameCursor,
  config: ReplayVideoExportConfig,
  viewport: ReplayVideoRect,
  metrics: ReplayVideoMetrics,
  locale: AppLocale,
  alphaScale = 1,
) {
  if (timeline.totalSteps === 0 || alphaScale <= 0.01) return
  const palette = REPLAY_VELLUM_PALETTE
  const isPortrait = metrics.aspectRatio === '9:16'
  const fontPx = isPortrait ? 18 : 15
  const lineH = isPortrait ? 26 : 22
  const innerX = viewport.x + 14
  const innerW = viewport.w - 28
  const cardGap = 12

  const cards: FeedLayoutCard[] = []
  let yCursor = 0
  ctx.font = `500 ${fontPx}px ${FONT_SANS}`

  for (let idx = 1; idx < timeline.frames.length; idx += 1) {
    const f = timeline.frames[idx]!
    const plain = f.event
      ? formatReplayEventPlainText(
          f.event,
          f.playersBefore,
          match.script.roles,
          config.perspective,
          locale,
        )
      : ''
    const lines = wrapCanvasTextLines(
      plain || '—',
      innerW - 26,
      (s) => ctx.measureText(s).width,
      isPortrait ? 4 : 3,
    )
    const height = Math.max(66, 36 + lines.length * lineH)
    cards.push({ frame: f, lines, y: yCursor, height })
    yCursor += height + cardGap
  }

  if (cards.length === 0) return

  // Compute interpolated target camera offset so the active card glides upward smoothly
  const floatStep = Math.max(1, Math.min(cards.length, cursor.scrollFloatIndex || 1))
  const lowerIdx = Math.max(0, Math.floor(floatStep) - 1)
  const upperIdx = Math.min(cards.length - 1, lowerIdx + 1)
  const frac = Math.max(0, Math.min(1, floatStep - (lowerIdx + 1)))

  const lowerCard = cards[lowerIdx]!
  const upperCard = cards[upperIdx]!
  const lowerFocusOffset =
    lowerCard.y + lowerCard.height - viewport.h * (isPortrait ? 0.72 : 0.78)
  const upperFocusOffset =
    upperCard.y + upperCard.height - viewport.h * (isPortrait ? 0.72 : 0.78)
  const rawCameraY = lowerFocusOffset + (upperFocusOffset - lowerFocusOffset) * frac
  const cameraY = Math.max(-16, rawCameraY)

  ctx.save()
  ctx.beginPath()
  ctx.rect(viewport.x, viewport.y, viewport.w, viewport.h)
  ctx.clip()

  const activeFloatIdx = Math.max(0, floatStep - 1)
  for (let i = 0; i < cards.length; i += 1) {
    const card = cards[i]!
    const drawY = viewport.y + card.y - cameraY
    if (drawY + card.height < viewport.y - 20 || drawY > viewport.y + viewport.h + 20) {
      continue
    }

    const dist = Math.abs(i - activeFloatIdx)
    const isFuture = i > activeFloatIdx + 0.05
    const activeWeight = Math.max(0, 1 - dist)
    const cardAlpha =
      alphaScale *
      (isFuture
        ? Math.max(0, 0.25 + 0.75 * Math.max(0, 1 - dist))
        : 0.52 + 0.48 * activeWeight)

    if (cardAlpha <= 0.02) continue

    ctx.save()
    ctx.globalAlpha = cardAlpha
    drawRoundedRectPath(ctx, innerX, drawY, innerW, card.height, 3)
    ctx.fillStyle = activeWeight > 0.35 ? palette.panel : palette.deep
    ctx.fill()
    ctx.strokeStyle = activeWeight > 0.45 ? palette.brass : palette.lineSoft
    ctx.lineWidth = activeWeight > 0.45 ? 1.2 : 0.9
    ctx.stroke()

    if (activeWeight > 0.08) {
      ctx.save()
      ctx.globalAlpha *= activeWeight
      ctx.fillStyle = palette.accent
      ctx.fillRect(innerX, drawY, 3.5, card.height)
      ctx.restore()
    }

    ctx.fillStyle = activeWeight > 0.45 ? palette.brass : palette.inkMuted
    ctx.font = `600 11px ${FONT_SANS}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    ctx.fillText(
      `${card.frame.phaseCode} · ${card.frame.phaseLabel} · #${card.frame.stepIndex}`,
      innerX + 12,
      drawY + 10,
    )

    ctx.fillStyle = palette.ink
    ctx.font = `500 ${fontPx}px ${FONT_SANS}`
    card.lines.forEach((line, lIdx) => {
      ctx.fillText(line, innerX + 12, drawY + 28 + lIdx * lineH)
    })
    ctx.restore()
  }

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

  // Panel top bar: step counter & sentence-case header (unslop)
  ctx.fillStyle = palette.inkMuted
  ctx.font = `600 12px ${FONT_SANS}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  const headerLabel = locale === 'en' ? 'Timeline' : '时间线实录'
  ctx.fillText(headerLabel, feedPanel.x + 18, feedPanel.y + 22)

  ctx.textAlign = 'right'
  const stepCounter =
    segment.kind === 'phase-cut'
      ? `${Math.max(0, frame.stepIndex - 1)} / ${timeline.totalSteps}`
      : `${frame.stepIndex} / ${timeline.totalSteps}`
  ctx.fillText(stepCounter, feedPanel.x + feedPanel.w - 18, feedPanel.y + 22)

  ctx.strokeStyle = palette.lineSoft
  ctx.beginPath()
  ctx.moveTo(feedPanel.x + 16, feedPanel.y + 38)
  ctx.lineTo(feedPanel.x + feedPanel.w - 16, feedPanel.y + 38)
  ctx.stroke()

  const feedViewport: ReplayVideoRect = {
    x: feedPanel.x + 4,
    y: feedPanel.y + 46,
    w: feedPanel.w - 8,
    h: feedPanel.h - 56,
  }

  if (segment.kind === 'opening') {
    const openFadeDur = Math.min(300, Math.max(120, segment.durationMs * 0.42))
    const fade = easeOutCubic(Math.min(1, localTimeMs / openFadeDur))
    const shiftY = (1 - fade) * 10
    ctx.globalAlpha = fade
    ctx.fillStyle = palette.ink
    ctx.font = `600 22px ${FONT_SERIF}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const openTitle = locale === 'en' ? 'Grimoire Opening' : '魔典开局布置'
    ctx.fillText(
      openTitle,
      feedPanel.x + feedPanel.w / 2,
      feedPanel.y + feedPanel.h / 2 - 14 + shiftY,
    )

    ctx.fillStyle = palette.inkMuted
    ctx.font = `400 14px ${FONT_SANS}`
    const openSub =
      locale === 'en'
        ? `${match.players.length} Seated · ${timeline.totalSteps} Log Entries`
        : `${match.players.length} 位入座 · 共 ${timeline.totalSteps} 条复盘记录`
    ctx.fillText(
      openSub,
      feedPanel.x + feedPanel.w / 2,
      feedPanel.y + feedPanel.h / 2 + 18 + shiftY,
    )
    ctx.restore()
    return
  }

  if (segment.kind === 'ending') {
    // Smooth proportional cross-fade from scrolling log feed into outcome seal
    const feedFadeDur = Math.min(240, Math.max(110, segment.durationMs * 0.32))
    if (localTimeMs < feedFadeDur) {
      const feedOut = 1 - easeInCubic(localTimeMs / feedFadeDur)
      drawContinuousScrollingFeed(
        ctx,
        match,
        timeline,
        cursor,
        config,
        feedViewport,
        metrics,
        locale,
        feedOut,
      )
    }
    drawOutcomeStampCard(ctx, match, timeline, cursor, feedViewport, locale)
    ctx.restore()
    return
  }

  if (segment.kind === 'phase-cut' && cursor.previousFrameIndex === 0) {
    // Smooth fade-out of opening caption before step 1 slides in
    const fadeOut = 1 - Math.min(1, localTimeMs / 240)
    if (fadeOut > 0.01) {
      ctx.globalAlpha = fadeOut
      ctx.fillStyle = palette.ink
      ctx.font = `600 22px ${FONT_SERIF}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(
        locale === 'en' ? 'Grimoire Opening' : '魔典开局布置',
        feedPanel.x + feedPanel.w / 2,
        feedPanel.y + feedPanel.h / 2 - 14,
      )
    }
    ctx.restore()
    return
  }

  // Continuous zero-teleport upward-scrolling log feed
  drawContinuousScrollingFeed(
    ctx,
    match,
    timeline,
    cursor,
    config,
    feedViewport,
    metrics,
    locale,
    1,
  )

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
