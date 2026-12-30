import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { tokenizeAbilityText, type AbilityTextTone } from '@/lib/maker/abilityMarkup'
import { computeAutoFitMetrics, splitRolesIntoColumns } from '@/lib/maker/autoFit'
import { resolveSheetFrameLayout } from '@/lib/maker/frameLayout'
import { computeNightOrderStrips, type NightOrderEntry } from '@/lib/maker/nightOrder'
import {
  buildProceduralPatternCss,
  getMakerTheme,
  hexToRgba,
  isIllustratedCornerOrnament,
  resolveEffectiveFrontVeilOpacity,
  resolveThemeDefaultOrnament,
  resolveThemeImageUrl,
  scaleInsetForDimensions,
  type MakerThemeSpec,
} from '@/lib/maker/themes'
import {
  MECHANICS_GLOSSARY_ENTRIES,
  hydrateMakerDesign,
  resolveCanvasDimensions,
  type MakerCustomFontAsset,
  type MakerDividerAlign,
  type MakerDividerLineStyle,
  type MakerDividerStyle,
  type MakerDraft,
  type MakerLogoFrame,
  type MakerMetaBadgeStyle,
  type MakerNightIconShape,
  type MakerNightStripStyle,
  type MakerNoticeStyle,
  type MakerRoleCardStyle,
  type MakerRoleIconFilter,
  type MakerRoleIconFrame,
  type MakerRoleItem,
  type MakerRoleTeam,
  type MakerSelection,
} from '@/lib/maker/types'
import {
  IconArrowDown,
  IconArrowUp,
  IconClose,
  IconDemonSeal,
  IconMinionSeal,
  IconMoonDusk,
  IconPinTop,
  IconSunDawn,
} from '../MakerIcons'
import { SheetFrameOverlay } from './SheetFrameOverlay'
import { SheetFullFrameLayer } from './SheetFullFrameLayer'
import { TitleWordArtSvg } from './TitleWordArtSvg'

const TEAM_LABELS_ZH: Readonly<Record<MakerRoleTeam, string>> = {
  townsfolk: '善良阵营 · 镇民',
  outsider: '善良阵营 · 外来者',
  minion: '邪恶阵营 · 爪牙',
  demon: '邪恶阵营 · 恶魔',
  traveler: '旅行者',
  fabled: '传奇角色',
  loric: '奇遇角色',
}

const TEAM_LABELS_EN: Readonly<Record<MakerRoleTeam, string>> = {
  townsfolk: 'TOWNSFOLK',
  outsider: 'OUTSIDERS',
  minion: 'MINIONS',
  demon: 'DEMONS',
  traveler: 'TRAVELLERS',
  fabled: 'FABLED',
  loric: 'LORIC',
}

function getToneColor(tone: AbilityTextTone, theme: MakerThemeSpec): string | null {
  switch (tone) {
    case 'setup':
      return theme.accentColor
    case 'good':
      return theme.factionColors.townsfolk
    case 'evil':
      return theme.factionColors.demon
    case 'night':
      return theme.isDark ? '#D9C287' : '#735325'
    case 'status':
      return theme.isDark ? '#E3A47B' : '#8A4824'
    default:
      return null
  }
}

function renderAbilityText(text: string, theme: MakerThemeSpec, semanticHighlight: boolean) {
  if (!text) return null
  if (!semanticHighlight) {
    const parts = text.split(/(\[[^\]]+\])/g)
    return parts.map((part, idx) =>
      part.startsWith('[') && part.endsWith(']') ? (
        <span key={idx} style={{ color: theme.accentColor, fontWeight: 600 }}>
          {part}
        </span>
      ) : (
        <span key={idx}>{part}</span>
      ),
    )
  }
  return tokenizeAbilityText(text).map((tok, idx) => {
    const toneColor = getToneColor(tok.tone, theme)
    if (!toneColor) return <span key={idx}>{tok.text}</span>
    return (
      <span
        key={idx}
        style={{
          color: toneColor,
          fontWeight: tok.tone === 'setup' ? 700 : 600,
        }}
      >
        {tok.text}
      </span>
    )
  })
}

function SelectionHalo({ active, radius = 4 }: { active: boolean; radius?: number }) {
  if (!active) return null
  return (
    <div
      data-maker-export-ignore="true"
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: '-2px',
        borderRadius: `${radius}px`,
        border: '1.5px solid #C9A24E',
        boxShadow: '0 0 0 1px rgba(251,248,240,0.65)',
        pointerEvents: 'none',
        zIndex: 6,
      }}
    />
  )
}

const TEAM_LABELS_SHORT_ZH: Readonly<Record<MakerRoleTeam, string>> = {
  townsfolk: '镇民',
  outsider: '外来者',
  minion: '爪牙',
  demon: '恶魔',
  traveler: '旅行者',
  fabled: '传奇',
  loric: '奇遇',
}

function resolveIconFilterCss(filter: MakerRoleIconFilter): string | undefined {
  if (filter === 'sepia') return 'sepia(0.55) contrast(1.06)'
  if (filter === 'ink') return 'grayscale(1) contrast(1.18)'
  return undefined
}

function getRoleIconFrameStyle(
  frame: MakerRoleIconFrame,
  color: string,
  bgColor: string,
  borderColor: string,
  shadow: boolean,
  isDark: boolean,
): { box: React.CSSProperties; imgScale: number } {
  const effBorder = borderColor || hexToRgba(color, isDark ? 0.65 : 0.48)
  const effBg = bgColor || (isDark ? 'rgba(20,18,16,0.52)' : 'rgba(251,248,240,0.86)')
  const dropShadow = shadow ? '0 2px 6px rgba(24,18,12,0.22)' : undefined

  switch (frame) {
    case 'circle-disc':
      return {
        box: {
          borderRadius: '9999px',
          backgroundColor: effBg,
          border: `1.2px solid ${effBorder}`,
          boxShadow: dropShadow,
        },
        imgScale: 0.88,
      }
    case 'ring':
      return {
        box: {
          borderRadius: '9999px',
          border: `1.5px solid ${effBorder}`,
          boxShadow: dropShadow,
        },
        imgScale: 0.88,
      }
    case 'diamond':
      return {
        box: {
          borderRadius: '3px',
          backgroundColor: effBg,
          border: `1.2px solid ${effBorder}`,
          boxShadow: dropShadow,
          transform: 'rotate(45deg) scale(0.76)',
        },
        imgScale: 1.04,
      }
    case 'square':
      return {
        box: {
          borderRadius: '5px',
          backgroundColor: effBg,
          border: `1.2px solid ${effBorder}`,
          boxShadow: dropShadow,
        },
        imgScale: 0.88,
      }
    case 'none':
    default:
      return {
        box: { boxShadow: undefined },
        imgScale: 1,
      }
  }
}

function RoleMiniAvatar({
  role,
  size,
  color,
  blendWhite,
  iconFrame,
  iconBgColor,
  iconBorderColor,
  iconShadow,
  iconFilter,
  isDark,
}: {
  role: Pick<MakerRoleItem, 'name' | 'imageUrl' | 'imageDataUrl' | 'iconScale' | 'iconOffsetX' | 'iconOffsetY'>
  size: number
  color: string
  blendWhite: boolean
  iconFrame: MakerRoleIconFrame
  iconBgColor: string
  iconBorderColor: string
  iconShadow: boolean
  iconFilter: MakerRoleIconFilter
  isDark: boolean
}) {
  const src = role.imageDataUrl || role.imageUrl
  const { box, imgScale } = getRoleIconFrameStyle(
    iconFrame,
    color,
    iconBgColor,
    iconBorderColor,
    iconShadow,
    isDark,
  )
  const roleScale = Math.max(0.7, Math.min(1.4, role.iconScale ?? 1))
  const offX = role.iconOffsetX ?? 0
  const offY = role.iconOffsetY ?? 0
  const filterCss = resolveIconFilterCss(iconFilter)
  const isDiamond = iconFrame === 'diamond'

  if (src) {
    return (
      <div
        style={{
          width: `${size}px`,
          height: `${size}px`,
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          position: 'relative',
          overflow: iconFrame === 'none' ? 'visible' : 'hidden',
          ...box,
        }}
      >
        <img
          src={src}
          alt={role.name}
          style={{
            width: `${Math.round(imgScale * 100)}%`,
            height: `${Math.round(imgScale * 100)}%`,
            objectFit: 'contain',
            mixBlendMode: blendWhite && iconFrame === 'none' ? 'multiply' : 'normal',
            filter:
              iconShadow && iconFrame === 'none'
                ? `${filterCss ? `${filterCss} ` : ''}drop-shadow(0 1px 2px rgba(24,18,12,0.28))`
                : filterCss,
            transform: `translate(${offX}px, ${offY}px) ${isDiamond ? 'rotate(-45deg) ' : ''}scale(${roleScale})`,
          }}
        />
      </div>
    )
  }
  return (
    <div
      style={{
        width: `${size}px`,
        height: `${size}px`,
        flexShrink: 0,
        borderRadius: iconFrame === 'square' ? '5px' : iconFrame === 'diamond' ? '3px' : '9999px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: iconBgColor || `${color}14`,
        border: `1px solid ${iconBorderColor || `${color}55`}`,
        boxShadow: iconShadow ? '0 2px 6px rgba(24,18,12,0.18)' : undefined,
        color,
        fontSize: `${Math.max(10, Math.round(size * 0.4))}px`,
        fontWeight: 700,
        transform: `translate(${offX}px, ${offY}px) ${isDiamond ? 'rotate(45deg) scale(0.76)' : ''} scale(${roleScale})`,
      }}
    >
      <span style={isDiamond ? { transform: 'rotate(-45deg)' } : undefined}>{role.name.slice(0, 1)}</span>
    </div>
  )
}

function NightStripColumn({
  side,
  title,
  showHeader,
  entries,
  bgColor,
  textColor,
  stripStyle,
  stripWidth,
  stripOpacity,
  iconSize,
  iconGap,
  iconShape,
  showOrderNumbers,
  isDarkStrip,
  topClearancePx = 16,
  bottomClearancePx = 16,
  selected,
  onSelect,
}: {
  side: 'left' | 'right'
  title: string
  showHeader: boolean
  entries: NightOrderEntry[]
  bgColor: string
  textColor: string
  stripStyle: MakerNightStripStyle
  stripWidth: number
  stripOpacity: number
  iconSize: number
  iconGap: number
  iconShape: MakerNightIconShape
  showOrderNumbers: boolean
  isDarkStrip: boolean
  topClearancePx?: number
  bottomClearancePx?: number
  selected: boolean
  onSelect?: () => void
}) {
  const safeW = Math.max(36, Math.min(72, stripWidth))
  const safeIcon = Math.max(20, Math.min(40, iconSize))
  const baseGap = Math.max(2, Math.min(12, iconGap))
  const safeGap = entries.length > 12 ? Math.max(2, Math.min(baseGap, 3)) : baseGap
  const alpha = Math.max(0, Math.min(1, stripOpacity / 100))
  const sealBg = isDarkStrip ? 'rgba(246,241,229,0.92)' : '#F5EFE2'
  const dividerBg = isDarkStrip ? 'rgba(246,241,229,0.14)' : 'rgba(40,32,24,0.08)'
  const radius = iconShape === 'rounded' ? '6px' : '9999px'

  const surfaceStyle: React.CSSProperties =
    stripStyle === 'minimal'
      ? {
          backgroundColor: 'transparent',
          borderLeft: side === 'right' ? `1px solid ${hexToRgba(textColor, 0.25)}` : 'none',
          borderRight: side === 'left' ? `1px solid ${hexToRgba(textColor, 0.25)}` : 'none',
        }
      : stripStyle === 'floating'
        ? {
            backgroundColor: hexToRgba(bgColor, alpha),
            border: `1px solid ${hexToRgba(textColor, 0.28)}`,
            borderRadius: '10px',
            boxShadow: '0 6px 18px rgba(24,18,12,0.18)',
          }
        : stripStyle === 'translucent'
          ? {
              backgroundColor: hexToRgba(bgColor, alpha),
              borderLeft: side === 'right' ? `1px solid ${hexToRgba(textColor, 0.18)}` : 'none',
              borderRight: side === 'left' ? `1px solid ${hexToRgba(textColor, 0.18)}` : 'none',
            }
          : {
              backgroundColor: hexToRgba(bgColor, alpha),
            }

  const roleOrderNumbers = new Map<string, number>()
  let seq = 0
  for (const entry of entries) {
    if (entry.kind === 'role') {
      seq += 1
      roleOrderNumbers.set(entry.id, seq)
    }
  }

  return (
    <button
      type="button"
      data-testid={`maker-night-strip-${side}`}
      onClick={onSelect ? (e) => { e.stopPropagation(); onSelect() } : undefined}
      style={{
        position: 'relative',
        width: `${safeW}px`,
        flexShrink: 0,
        color: textColor,
        border: 'none',
        paddingTop: `${topClearancePx}px`,
        paddingBottom: `${bottomClearancePx}px`,
        paddingLeft: '3px',
        paddingRight: '3px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '6px',
        cursor: onSelect ? 'pointer' : 'default',
        height: '100%',
        ...surfaceStyle,
      }}
    >
      <SelectionHalo active={selected} radius={stripStyle === 'floating' ? 10 : 2} />
      {showHeader && title ? (
        <>
          <div
            style={{
              writingMode: 'vertical-rl',
              fontSize: '9.5px',
              letterSpacing: '0.26em',
              fontWeight: 600,
              opacity: 0.9,
              marginBottom: '2px',
            }}
          >
            {title}
          </div>
          <div
            style={{
              width: '20px',
              height: '1px',
              backgroundColor: `${textColor}44`,
              marginBottom: '2px',
            }}
          />
        </>
      ) : null}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: `${safeGap}px`,
          flex: 1,
          width: '100%',
          overflow: 'hidden',
        }}
      >
        {entries.map((entry) => {
          if (entry.kind === 'dusk' || entry.kind === 'dawn') {
            return (
              <div
                key={entry.id}
                title={entry.label}
                style={{
                  width: `${Math.min(safeIcon, 26)}px`,
                  height: '20px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: 0.8,
                }}
              >
                {entry.kind === 'dusk' ? (
                  <IconMoonDusk size={13} color={textColor} />
                ) : (
                  <IconSunDawn size={13} color={textColor} />
                )}
              </div>
            )
          }
          if (entry.kind === 'minion-info' || entry.kind === 'demon-info') {
            const symSize = Math.max(20, safeIcon - 2)
            return (
              <div
                key={entry.id}
                title={entry.label}
                style={{
                  width: `${symSize}px`,
                  height: `${symSize}px`,
                  borderRadius: iconShape === 'bare' ? '0' : radius,
                  border: iconShape === 'bare' ? 'none' : `1px solid ${textColor}66`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor:
                    iconShape === 'bare'
                      ? 'transparent'
                      : entry.kind === 'demon-info'
                        ? 'rgba(142,59,54,0.42)'
                        : dividerBg,
                }}
              >
                {entry.kind === 'minion-info' ? (
                  <IconMinionSeal size={13} color={textColor} />
                ) : (
                  <IconDemonSeal size={13} color={textColor} />
                )}
              </div>
            )
          }
          const orderNum = roleOrderNumbers.get(entry.id) ?? 0
          const src = entry.imageDataUrl || entry.imageUrl
          return (
            <div
              key={entry.id}
              title={entry.label}
              style={{
                position: 'relative',
                width: `${safeIcon}px`,
                height: `${safeIcon}px`,
                borderRadius: iconShape === 'bare' ? '0' : radius,
                backgroundColor: iconShape === 'bare' ? 'transparent' : sealBg,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'visible',
                border:
                  iconShape === 'bare'
                    ? 'none'
                    : `1px solid ${isDarkStrip ? 'rgba(255,255,255,0.28)' : 'rgba(60,48,36,0.2)'}`,
              }}
            >
              {src ? (
                <img
                  src={src}
                  alt={entry.label}
                  style={{ width: '90%', height: '90%', objectFit: 'contain' }}
                />
              ) : (
                <span style={{ fontSize: '10px', color: iconShape === 'bare' ? textColor : '#282018', fontWeight: 700 }}>
                  {entry.label.slice(0, 1)}
                </span>
              )}
              {showOrderNumbers && orderNum > 0 ? (
                <span
                  style={{
                    position: 'absolute',
                    top: '-3px',
                    right: '-4px',
                    minWidth: '12px',
                    height: '12px',
                    padding: '0 2px',
                    borderRadius: '9999px',
                    backgroundColor: '#282018',
                    color: '#FBF8F0',
                    fontSize: '7.5px',
                    fontWeight: 700,
                    lineHeight: '12px',
                    textAlign: 'center',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {orderNum}
                </span>
              ) : null}
            </div>
          )
        })}
      </div>
    </button>
  )
}

function getLogoFrameStyle(frame: MakerLogoFrame, theme: MakerThemeSpec): React.CSSProperties {
  if (frame === 'circle') {
    return {
      borderRadius: '9999px',
      padding: '6px',
      border: `1.5px solid ${hexToRgba(theme.borderColor, 0.7)}`,
      boxShadow: `inset 0 0 0 1px ${hexToRgba(theme.borderColor, 0.28)}`,
      backgroundColor: hexToRgba(theme.paperBgColor, theme.isDark ? 0.52 : 0.74),
    }
  }
  if (frame === 'crest') {
    return {
      borderRadius: '6px',
      padding: '6px',
      border: `2px double ${hexToRgba(theme.accentColor, 0.75)}`,
      backgroundColor: hexToRgba(theme.paperBgColor, theme.isDark ? 0.62 : 0.8),
      boxShadow: `0 2px 10px ${hexToRgba(theme.inkColor, 0.12)}`,
    }
  }
  return {}
}

function getMetaBadgeStyle(style: MakerMetaBadgeStyle, theme: MakerThemeSpec): React.CSSProperties {
  if (style === 'pill') {
    return {
      border: `1px solid ${hexToRgba(theme.borderColor, 0.58)}`,
      borderRadius: '9999px',
      padding: '2px 9px',
      backgroundColor: hexToRgba(theme.paperBgColor, theme.isDark ? 0.58 : 0.82),
    }
  }
  if (style === 'seal') {
    return {
      border: `1.5px double ${hexToRgba(theme.accentColor, 0.78)}`,
      borderRadius: '3px',
      padding: '3px 9px',
      backgroundColor: hexToRgba(theme.paperBgColor, theme.isDark ? 0.76 : 0.9),
      color: theme.isDark ? theme.inkColor : theme.accentColor,
      boxShadow: `0 1px 4px ${hexToRgba(theme.inkColor, 0.1)}`,
    }
  }
  return {}
}

function getRoleCardSurface(
  cardStyle: MakerRoleCardStyle,
  teamColor: string,
  paperBg: string,
  isDark: boolean,
  padY: number,
): React.CSSProperties {
  switch (cardStyle) {
    case 'soft-tint':
      return {
        padding: `${padY}px 7px ${padY}px 8px`,
        borderRadius: '3px',
        borderLeft: `2px solid ${hexToRgba(teamColor, isDark ? 0.72 : 0.56)}`,
        backgroundImage: `linear-gradient(90deg, ${hexToRgba(teamColor, isDark ? 0.16 : 0.085)} 0%, ${hexToRgba(paperBg, isDark ? 0.28 : 0.28)} 82%, transparent 100%)`,
      }
    case 'framed-card':
      return {
        padding: `${padY + 1}px 7px`,
        borderRadius: '4px',
        border: `1px solid ${hexToRgba(teamColor, isDark ? 0.34 : 0.26)}`,
        backgroundColor: hexToRgba(paperBg, isDark ? 0.56 : 0.78),
        boxShadow: `inset 2px 0 0 ${hexToRgba(teamColor, isDark ? 0.65 : 0.5)}`,
      }
    case 'ribbon':
      return {
        padding: `${padY + 1}px 6px`,
        borderTop: `1px solid ${hexToRgba(teamColor, isDark ? 0.22 : 0.14)}`,
        borderBottom: `1px solid ${hexToRgba(teamColor, isDark ? 0.22 : 0.14)}`,
        backgroundColor: isDark ? 'rgba(255,255,255,0.045)' : 'rgba(156,122,60,0.055)',
      }
    case 'none':
    default:
      return {
        padding: `${Math.max(1, padY - 1)}px 4px`,
      }
  }
}

function getNoticeSurface(
  style: MakerNoticeStyle,
  theme: MakerThemeSpec,
  paperBg: string,
): React.CSSProperties {
  if (style === 'parchment') {
    return {
      border: `1px solid ${hexToRgba(theme.borderColor, 0.7)}`,
      borderRadius: '4px',
      backgroundColor: hexToRgba(paperBg, theme.isDark ? 0.76 : 0.88),
      boxShadow: `0 2px 8px ${hexToRgba(theme.inkColor, 0.08)}`,
    }
  }
  if (style === 'banner') {
    return {
      borderTop: `1.5px solid ${hexToRgba(theme.accentColor, 0.75)}`,
      borderBottom: `1.5px solid ${hexToRgba(theme.accentColor, 0.75)}`,
      backgroundColor: hexToRgba(theme.accentColor, theme.isDark ? 0.2 : 0.09),
    }
  }
  return {
    border: `1px solid ${hexToRgba(theme.accentColor, 0.55)}`,
    outline: `1px solid ${hexToRgba(theme.accentColor, 0.22)}`,
    outlineOffset: '-3px',
    borderRadius: '3px',
    backgroundColor: hexToRgba(paperBg, theme.isDark ? 0.65 : 0.78),
  }
}

function buildDividerLineStyle(
  lineStyle: MakerDividerLineStyle,
  color: string,
  thickness: number,
  side: 'left' | 'right' | 'full',
): React.CSSProperties {
  const th = Math.max(0.5, Math.min(3, thickness))
  if (lineStyle === 'none') return { flex: 1, height: '0px' }
  if (lineStyle === 'dashed') {
    return {
      flex: 1,
      height: '0px',
      borderTop: `${th}px dashed ${hexToRgba(color, 0.56)}`,
    }
  }
  if (lineStyle === 'gradient') {
    const dir = side === 'left' ? '90deg' : side === 'right' ? '270deg' : '90deg'
    const bg =
      side === 'full'
        ? `linear-gradient(90deg, ${hexToRgba(color, 0.58)}, ${hexToRgba(color, 0.08)})`
        : `linear-gradient(${dir}, transparent, ${hexToRgba(color, 0.58)})`
    return { flex: 1, height: `${th}px`, background: bg }
  }
  return {
    flex: 1,
    height: `${th}px`,
    backgroundColor: hexToRgba(color, 0.42),
  }
}

function FactionHeader({
  label,
  count,
  teamColor,
  fontSize,
  letterSpacing,
  dividerStyle,
  dividerAlign,
  lineStyle,
  thickness,
  showCount,
  bottomGap,
  selected,
  interactive,
  onSelect,
}: {
  label: string
  count: number
  teamColor: string
  fontSize: number
  letterSpacing: number
  dividerStyle: MakerDividerStyle
  dividerAlign: MakerDividerAlign
  lineStyle: MakerDividerLineStyle
  thickness: number
  showCount: boolean
  bottomGap: number
  selected: boolean
  interactive: boolean
  onSelect?: () => void
}) {
  const fs = Math.max(9.5, fontSize)
  const ls = `${Math.max(0, Math.min(8, letterSpacing))}px`
  const justify =
    dividerAlign === 'center' ? 'center' : dividerAlign === 'right' ? 'flex-end' : 'flex-start'
  const showLeftLine = dividerAlign === 'center' || dividerAlign === 'right'
  const showRightLine = dividerAlign === 'center' || dividerAlign === 'left'
  const countNode = showCount ? (
    <span style={{ fontSize: '9px', color: teamColor, opacity: 0.72, fontVariantNumeric: 'tabular-nums' }}>
      {count}
    </span>
  ) : null

  return (
    <div
      data-maker-divider="true"
      onClick={interactive ? (e) => { e.stopPropagation(); onSelect?.() } : undefined}
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        justifyContent: justify,
        gap: '7px',
        marginBottom: `${Math.max(2, Math.min(16, bottomGap))}px`,
        cursor: interactive ? 'pointer' : 'default',
      }}
    >
      <SelectionHalo active={selected} radius={3} />
      {dividerStyle === 'pill' ? (
        <>
          {showLeftLine && lineStyle !== 'none' ? <div style={buildDividerLineStyle(lineStyle, teamColor, thickness, 'left')} /> : null}
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '1.5px 10px',
              borderRadius: '9999px',
              backgroundColor: hexToRgba(teamColor, 0.14),
              border: `1px solid ${hexToRgba(teamColor, 0.42)}`,
              fontSize: `${fs - 0.3}px`,
              fontWeight: 700,
              letterSpacing: ls,
              color: teamColor,
              whiteSpace: 'nowrap',
            }}
          >
            {label}
          </span>
          {showRightLine && lineStyle !== 'none' ? <div style={buildDividerLineStyle(lineStyle, teamColor, thickness, 'right')} /> : null}
          {countNode}
        </>
      ) : dividerStyle === 'banner-ribbon' ? (
        <>
          {showLeftLine && lineStyle !== 'none' ? <div style={buildDividerLineStyle(lineStyle, teamColor, thickness, 'left')} /> : null}
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '2px 14px',
              backgroundColor: hexToRgba(teamColor, 0.16),
              borderTop: `1px solid ${hexToRgba(teamColor, 0.56)}`,
              borderBottom: `1px solid ${hexToRgba(teamColor, 0.56)}`,
              clipPath: 'polygon(7px 0, calc(100% - 7px) 0, 100% 50%, calc(100% - 7px) 100%, 7px 100%, 0 50%)',
              fontSize: `${fs - 0.2}px`,
              fontWeight: 700,
              letterSpacing: ls,
              color: teamColor,
              whiteSpace: 'nowrap',
            }}
          >
            {label}
            {showCount ? <span style={{ fontSize: '9px', opacity: 0.78, fontVariantNumeric: 'tabular-nums' }}>· {count}</span> : null}
          </span>
          {showRightLine && lineStyle !== 'none' ? <div style={buildDividerLineStyle(lineStyle, teamColor, thickness, 'right')} /> : null}
        </>
      ) : dividerStyle === 'bracket' ? (
        <>
          {showLeftLine && lineStyle !== 'none' ? <div style={buildDividerLineStyle(lineStyle, teamColor, thickness, 'left')} /> : null}
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '1px 9px',
              borderLeft: `2px solid ${hexToRgba(teamColor, 0.72)}`,
              borderRight: `2px solid ${hexToRgba(teamColor, 0.72)}`,
              fontSize: `${fs}px`,
              fontWeight: 700,
              letterSpacing: ls,
              color: teamColor,
              whiteSpace: 'nowrap',
            }}
          >
            {label}
          </span>
          {showRightLine && lineStyle !== 'none' ? <div style={buildDividerLineStyle(lineStyle, teamColor, thickness, 'right')} /> : null}
          {countNode}
        </>
      ) : dividerStyle === 'minimal' ? (
        <>
          {showLeftLine && lineStyle !== 'none' ? <div style={buildDividerLineStyle(lineStyle, teamColor, Math.min(1, thickness), 'left')} /> : null}
          <span
            style={{
              fontSize: `${fs}px`,
              fontWeight: 700,
              letterSpacing: ls,
              color: teamColor,
              whiteSpace: 'nowrap',
            }}
          >
            {label}
          </span>
          {countNode}
          {showRightLine && lineStyle !== 'none' ? <div style={buildDividerLineStyle(lineStyle, teamColor, Math.min(1, thickness), 'right')} /> : null}
        </>
      ) : dividerStyle === 'double-rule' ? (
        <>
          {showLeftLine && lineStyle !== 'none' ? (
            <div style={{ flex: 1, borderTop: `${thickness}px ${lineStyle === 'dashed' ? 'dashed' : 'solid'} ${hexToRgba(teamColor, 0.54)}`, borderBottom: `1px solid ${hexToRgba(teamColor, 0.24)}`, height: '3px' }} />
          ) : null}
          <span
            style={{
              fontSize: `${fs}px`,
              fontWeight: 700,
              letterSpacing: ls,
              color: teamColor,
              whiteSpace: 'nowrap',
            }}
          >
            {label}
          </span>
          {countNode}
          {showRightLine && lineStyle !== 'none' ? (
            <div style={{ flex: 1, borderTop: `${thickness}px ${lineStyle === 'dashed' ? 'dashed' : 'solid'} ${hexToRgba(teamColor, 0.54)}`, borderBottom: `1px solid ${hexToRgba(teamColor, 0.24)}`, height: '3px' }} />
          ) : null}
        </>
      ) : dividerStyle === 'crest' ? (
        <>
          {showLeftLine && lineStyle !== 'none' ? <div style={buildDividerLineStyle(lineStyle === 'solid' ? 'gradient' : lineStyle, teamColor, thickness, 'left')} /> : null}
          <svg width="7" height="7" viewBox="0 0 8 8" aria-hidden="true" style={{ flexShrink: 0 }}>
            <polygon points="4,0.5 7.5,4 4,7.5 0.5,4" fill="none" stroke={teamColor} strokeWidth="1" />
          </svg>
          <span
            style={{
              fontSize: `${fs}px`,
              fontWeight: 700,
              letterSpacing: ls,
              color: teamColor,
              whiteSpace: 'nowrap',
            }}
          >
            {label}
          </span>
          {countNode}
          <svg width="7" height="7" viewBox="0 0 8 8" aria-hidden="true" style={{ flexShrink: 0 }}>
            <polygon points="4,0.5 7.5,4 4,7.5 0.5,4" fill="none" stroke={teamColor} strokeWidth="1" />
          </svg>
          {showRightLine && lineStyle !== 'none' ? <div style={buildDividerLineStyle(lineStyle === 'solid' ? 'gradient' : lineStyle, teamColor, thickness, 'right')} /> : null}
        </>
      ) : (
        <>
          {showLeftLine && lineStyle !== 'none' ? <div style={buildDividerLineStyle(lineStyle, teamColor, thickness, 'left')} /> : null}
          <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true" style={{ flexShrink: 0 }}>
            <polygon points="4,0.5 7.5,4 4,7.5 0.5,4" fill={teamColor} fillOpacity="0.82" />
          </svg>
          <span
            style={{
              fontSize: `${fs}px`,
              fontWeight: 700,
              letterSpacing: ls,
              color: teamColor,
              whiteSpace: 'nowrap',
            }}
          >
            {label}
          </span>
          {showRightLine && lineStyle !== 'none' ? <div style={buildDividerLineStyle(lineStyle, teamColor, thickness, 'right')} /> : null}
          {countNode}
        </>
      )}
    </div>
  )
}

export interface ScriptSheetFrontPageProps {
  draft: MakerDraft
  customFonts?: readonly MakerCustomFontAsset[]
  selection?: MakerSelection | null
  locale?: 'zh-CN' | 'en'
  interactive?: boolean
  onSelect?: (sel: MakerSelection) => void
  onMoveRole?: (roleId: string, dir: -1 | 1) => void
  onPromoteToNotice?: (roleId: string) => void
  onRemoveRole?: (roleId: string) => void
  sheetRef?: React.Ref<HTMLDivElement>
}

export function ScriptSheetFrontPage({
  draft,
  customFonts = [],
  selection = null,
  locale = 'zh-CN',
  interactive = false,
  onSelect,
  onMoveRole,
  onPromoteToNotice,
  onRemoveRole,
  sheetRef,
}: ScriptSheetFrontPageProps) {
  const design = hydrateMakerDesign(draft.design)
  const theme = getMakerTheme(design.themeId)
  const dims = resolveCanvasDimensions(design.layout)
  const frameLayout = resolveSheetFrameLayout(design, dims)
  const metrics = computeAutoFitMetrics(draft.roles, design)
  const strips = computeNightOrderStrips(draft.roles, design.nightOrder)

  const { elements, roleStyle } = design
  const frontBgSrc = design.customImages.frontBgUrl || resolveThemeImageUrl(theme)
  const effectivePattern =
    design.patternId && design.patternId !== 'auto' ? design.patternId : theme.pattern
  const patternCss =
    effectivePattern === 'none'
      ? 'none'
      : buildProceduralPatternCss(effectivePattern, theme.accentColor, Boolean(theme.isDark))
  const paperBg = design.paperBgColor || theme.paperBgColor
  const stripBg = design.nightStripBgColor || theme.nightStripBgColor
  const stripText = design.nightStripTextColor || theme.nightStripTextColor
  const inset = metrics.contentInset
  const isCustomFrontBg = Boolean(design.customImages.frontBgUrl)

  const effectiveVeilOpacity =
    frontBgSrc && !isCustomFrontBg ? resolveEffectiveFrontVeilOpacity(theme, design.veilOpacity) : 0
  const veilTemplate = theme.frontVeil ?? {
    inset: theme.frontContentInset,
    opacity: effectiveVeilOpacity,
    feather: 26,
    radius: 12,
  }
  const baseVeilInset = scaleInsetForDimensions(veilTemplate.inset, dims.widthPx, dims.heightPx)
  const marginScale = Math.max(0.6, Math.min(1.3, design.veilMarginScale ?? 1))
  const scaledVeilInset = {
    top: Math.max(12, Math.round(baseVeilInset.top * marginScale)),
    right: Math.max(12, Math.round(baseVeilInset.right * marginScale)),
    bottom: Math.max(12, Math.round(baseVeilInset.bottom * marginScale)),
    left: Math.max(12, Math.round(baseVeilInset.left * marginScale)),
  }
  const veilColor = hexToRgba(paperBg, effectiveVeilOpacity)

  const qrTargetUrl = (() => {
    if (!elements.frontQr.enabled) return ''
    if (design.components.backQrMode === 'custom') {
      return design.components.backQrCustomUrl.trim()
    }
    if (draft.publishedSlug && typeof window !== 'undefined') {
      return `${window.location.origin}/maker/s/${draft.publishedSlug}`
    }
    return draft.almanacUrl.trim()
  })()

  const [frontQrSvg, setFrontQrSvg] = useState('')
  useEffect(() => {
    let cancelled = false
    if (!qrTargetUrl) {
      setFrontQrSvg('')
      return
    }
    void QRCode.toString(qrTargetUrl, {
      type: 'svg',
      margin: 1,
      width: Math.max(36, Math.min(120, elements.frontQr.size)),
      color: { dark: '#282018', light: '#FBF8F0' },
    })
      .then((svg) => {
        if (!cancelled) setFrontQrSvg(svg)
      })
      .catch(() => {
        if (!cancelled) setFrontQrSvg('')
      })
    return () => {
      cancelled = true
    }
  }, [elements.frontQr.size, qrTargetUrl])

  const teamLabels = locale === 'en' ? TEAM_LABELS_EN : TEAM_LABELS_ZH
  const promotedRoles = draft.roles.filter((r) => r.movedToTopNotice)

  const getEffectiveTeamColor = (team: MakerRoleTeam) =>
    roleStyle.factionColorOverrides?.[team] || theme.factionColors[team] || theme.inkColor

  const getEffectiveDividerColor = (team: MakerRoleTeam) => {
    if (roleStyle.dividerColorMode === 'accent') return theme.accentColor
    if (roleStyle.dividerColorMode === 'ink') return theme.inkColor
    if (roleStyle.dividerColorMode === 'custom') {
      return roleStyle.dividerCustomColor || theme.accentColor
    }
    return getEffectiveTeamColor(team)
  }

  const getEffectiveDividerLabel = (team: MakerRoleTeam) => {
    if (roleStyle.dividerLabelPreset === 'custom' && roleStyle.dividerCustomLabels?.[team]?.trim()) {
      return roleStyle.dividerCustomLabels[team]!.trim()
    }
    if (roleStyle.dividerLabelPreset === 'short') return TEAM_LABELS_SHORT_ZH[team]
    if (roleStyle.dividerLabelPreset === 'en') return TEAM_LABELS_EN[team]
    return teamLabels[team]
  }

  const nightCfg = design.nightOrder
  const showLeftStrip = design.components.showNightStrips && nightCfg.showFirstNightStrip !== false
  const showRightStrip = design.components.showNightStrips && nightCfg.showOtherNightStrip !== false
  const isSolidStrip = nightCfg.stripStyle === 'solid'
  const stripW = Math.max(36, Math.min(72, nightCfg.stripWidth ?? 50))
  const isDarkStripComputed =
    Boolean(theme.isDark) ||
    stripBg.toLowerCase().startsWith('#1') ||
    stripBg.toLowerCase().startsWith('#2') ||
    stripBg.toLowerCase().startsWith('#3') ||
    stripBg.toLowerCase().startsWith('#4') ||
    stripBg.toLowerCase().startsWith('#5') ||
    stripBg.toLowerCase().startsWith('#0')

  const defaultOrnament = resolveThemeDefaultOrnament(theme, Boolean(frontBgSrc))
  const resolvedCornerId =
    design.ornament.cornerId === 'auto' ? defaultOrnament.cornerId : design.ornament.cornerId
  const resolvedBorderLine =
    design.ornament.borderLine === 'auto' ? defaultOrnament.borderLine : design.ornament.borderLine
  const resolvedOrnOpacity =
    design.ornament.cornerId === 'auto' &&
    design.ornament.borderLine === 'auto' &&
    (design.ornament.opacity === 72 || design.ornament.opacity === 96)
      ? defaultOrnament.defaultOpacity / 100
      : design.ornament.opacity / 100

  const hasCustomOverlay = Boolean(design.ornament.customOverlayUrl?.trim())
  const hasCustomCorner = Boolean(design.ornament.customCornerUrl?.trim())
  const isFullFrameMode = !hasCustomOverlay && frameLayout.effective.kind === 'frame'
  const isLegacyCornersMode = !hasCustomOverlay && frameLayout.effective.kind === 'corners'
  const isIllustratedArt =
    hasCustomOverlay ||
    (isLegacyCornersMode && (hasCustomCorner || isIllustratedCornerOrnament(resolvedCornerId)))
  const bleedActive = design.ornament.bleedOverNightStrips !== false
  const artScaleFactor = Math.max(0.7, Math.min(1.3, dims.widthPx / 794))
  const scaledArtPx = Math.round(Math.max(100, Math.min(280, design.ornament.artSize || 188)) * artScaleFactor)
  const hasBleedArt = isIllustratedArt && bleedActive
  const stripZIndex = nightCfg.stripLayer === 'below-frame' ? 5 : 8
  const stripPlacement = frameLayout.strip

  const computeStripClearance = (entryCount: number) => {
    if (!stripPlacement.legacyClearance) {
      return {
        top: nightCfg.stripStyle === 'floating' ? 10 : 12,
        bottom: nightCfg.stripStyle === 'floating' ? 10 : 12,
      }
    }
    if (!hasBleedArt) {
      return {
        top: nightCfg.stripStyle === 'floating' ? 12 : 16,
        bottom: nightCfg.stripStyle === 'floating' ? 12 : 16,
      }
    }
    const baseTop = Math.max(48, Math.min(165, Math.round(scaledArtPx * 0.64)))
    const baseBottom = Math.max(36, Math.min(110, Math.round(scaledArtPx * 0.44)))
    if (entryCount <= 10) return { top: baseTop, bottom: baseBottom }
    const compress = Math.max(0.42, 1 - (entryCount - 10) * 0.08)
    return {
      top: Math.max(40, Math.round(baseTop * compress)),
      bottom: Math.max(28, Math.round(baseBottom * compress)),
    }
  }
  const leftClearance = computeStripClearance(strips.firstNight.length)
  const rightClearance = computeStripClearance(strips.otherNight.length)

  const logoReserve =
    draft.logoUrl && (elements.logo.position === 'left' || elements.logo.position === 'right')
      ? elements.logo.size + 18
      : 12
  const titleMaxWidth = Math.max(
    240,
    dims.widthPx - inset.left - inset.right - logoReserve,
  )

  const hasMetaBadge =
    design.components.showAuthorBadge &&
    Boolean(
      draft.author ||
      draft.playerCountLabel ||
      (elements.metaBadge.showVersion && draft.version?.trim()),
    )

  const renderMetaBadge = (inlineMode = false) => {
    if (!hasMetaBadge) return null
    const mb = elements.metaBadge
    const badgeSelected = interactive && selection?.kind === 'author-badge'
    const basePosStyle: React.CSSProperties = inlineMode
      ? {
          position: 'relative',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
        }
      : {
          position: 'absolute',
          top: mb.position === 'top-left' || mb.position === 'top-right' ? `${Math.max(14, inset.top - 16)}px` : undefined,
          left: mb.position === 'top-left' ? `${Math.max(18, inset.left)}px` : undefined,
          right: mb.position === 'top-right' ? `${Math.max(18, inset.right)}px` : undefined,
          zIndex: 4,
          display: 'flex',
          flexDirection: 'column',
          alignItems: mb.position === 'top-left' ? 'flex-start' : 'flex-end',
          gap: '3px',
        }
    return (
      <div
        onClick={interactive ? (e) => { e.stopPropagation(); onSelect?.({ kind: 'author-badge' }) } : undefined}
        style={{
          ...basePosStyle,
          fontSize: `${mb.fontSize}px`,
          color: theme.mutedColor,
          transform: `translate(${mb.offsetX}px, ${mb.offsetY}px)`,
          cursor: interactive ? 'pointer' : 'default',
        }}
      >
        <SelectionHalo active={badgeSelected} radius={6} />
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            flexWrap: 'wrap',
            fontVariantNumeric: 'tabular-nums',
            ...getMetaBadgeStyle(mb.style, theme),
          }}
        >
          {draft.playerCountLabel ? <span>{draft.playerCountLabel}</span> : null}
          {mb.showVersion && draft.version?.trim() ? (
            <span style={{ color: theme.accentColor, fontWeight: 700 }}>{draft.version.trim()}</span>
          ) : null}
        </div>
        {draft.author ? (
          <span style={{ fontWeight: 600, fontSize: `${Math.max(9, mb.fontSize - 0.5)}px` }}>
            @{draft.author}
          </span>
        ) : null}
      </div>
    )
  }

  const renderNoticeBlock = (floatingRight = false) => {
    if (!design.components.showTopNotice) return null
    if (!design.components.topNoticeText && promotedRoles.length === 0) return null
    const nt = elements.topNotice
    const selected = interactive && selection?.kind === 'top-notice'
    return (
      <div
        onClick={interactive ? (e) => { e.stopPropagation(); onSelect?.({ kind: 'top-notice' }) } : undefined}
        style={{
          position: floatingRight ? 'absolute' : 'relative',
          top: floatingRight ? `${Math.max(20, inset.top + 8)}px` : undefined,
          right: floatingRight ? `${Math.max(18, inset.right)}px` : undefined,
          maxWidth: floatingRight ? '186px' : undefined,
          zIndex: floatingRight ? 4 : 2,
          marginBottom: floatingRight ? 0 : `${metrics.sectionGap}px`,
          marginTop: !floatingRight && nt.position === 'bottom' ? '8px' : undefined,
          padding: '7px 12px',
          textAlign: floatingRight ? 'left' : design.layout.topNoticeAlign,
          fontSize: `${nt.fontSize}px`,
          lineHeight: 1.38,
          cursor: interactive ? 'pointer' : 'default',
          transform: `translate(${nt.offsetX}px, ${nt.offsetY}px)`,
          ...getNoticeSurface(nt.style, theme, paperBg),
        }}
      >
        <SelectionHalo active={selected} radius={4} />
        <strong style={{ color: theme.accentColor, marginRight: '6px' }}>
          {design.components.topNoticeTitle || '特别规则'}
        </strong>
        {design.components.topNoticeText ? <span>{design.components.topNoticeText}</span> : null}
        {promotedRoles.map((r) => (
          <span key={r.id} style={{ marginLeft: '8px' }}>
            <strong>{r.name}</strong>：{r.ability}
          </span>
        ))}
      </div>
    )
  }

  const renderFrontQr = () => {
    if (!elements.frontQr.enabled || !frontQrSvg) return null
    const qr = elements.frontQr
    const selected = interactive && selection?.kind === 'front-qr'
    return (
      <div
        onClick={interactive ? (e) => { e.stopPropagation(); onSelect?.({ kind: 'front-qr' }) } : undefined}
        style={{
          position: 'absolute',
          top: qr.position === 'top-left' || qr.position === 'top-right' ? `${Math.max(18, inset.top)}px` : undefined,
          bottom: qr.position === 'bottom-right' ? `${Math.max(18, inset.bottom)}px` : undefined,
          left: qr.position === 'top-left' ? `${Math.max(18, inset.left)}px` : undefined,
          right: qr.position === 'top-right' || qr.position === 'bottom-right' ? `${Math.max(18, inset.right)}px` : undefined,
          zIndex: 5,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '3px',
          padding: '5px',
          borderRadius: '4px',
          backgroundColor: '#FBF8F0',
          border: `1px solid ${hexToRgba(theme.borderColor, 0.72)}`,
          boxShadow: '0 2px 8px rgba(40,30,18,0.12)',
          transform: `translate(${qr.offsetX}px, ${qr.offsetY}px)`,
          cursor: interactive ? 'pointer' : 'default',
        }}
      >
        <SelectionHalo active={selected} radius={4} />
        <div
          style={{ width: `${qr.size}px`, height: `${qr.size}px`, lineHeight: 0 }}
          dangerouslySetInnerHTML={{ __html: frontQrSvg }}
        />
        {qr.label ? (
          <span style={{ fontSize: '8.5px', color: '#4B4034', letterSpacing: '0.06em' }}>
            {qr.label}
          </span>
        ) : null}
      </div>
    )
  }

  const renderRoleCard = (role: MakerRoleItem, centered = false) => {
    const color = getEffectiveTeamColor(role.team)
    const isSelected = interactive && selection?.kind === 'role' && selection.roleId === role.id
    return (
      <div
        key={role.id}
        data-maker-role-id={role.id}
        onClick={interactive ? (e) => { e.stopPropagation(); onSelect?.({ kind: 'role', roleId: role.id }) } : undefined}
        style={{
          position: 'relative',
          display: 'flex',
          alignItems: roleStyle.iconAlign === 'center' ? 'center' : 'flex-start',
          gap: `${Math.max(2, Math.min(18, roleStyle.iconGap ?? 7))}px`,
          cursor: interactive ? 'pointer' : 'default',
          maxWidth: centered ? '440px' : '100%',
          margin: centered ? '0 auto' : undefined,
          ...getRoleCardSurface(roleStyle.cardStyle, color, paperBg, Boolean(theme.isDark), roleStyle.cardPadY),
        }}
        className={interactive ? 'group' : undefined}
      >
        <SelectionHalo active={isSelected} radius={4} />
        {roleStyle.showIcons !== false ? (
          <RoleMiniAvatar
            role={role}
            size={metrics.iconSize}
            color={color}
            blendWhite={design.layout.iconWhiteBlend && !theme.isDark}
            iconFrame={roleStyle.iconFrame}
            iconBgColor={roleStyle.iconBgColor}
            iconBorderColor={roleStyle.iconBorderColor}
            iconShadow={roleStyle.iconShadow}
            iconFilter={roleStyle.iconFilter}
            isDark={Boolean(theme.isDark)}
          />
        ) : null}
        <div style={{ minWidth: 0, flex: 1 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'baseline',
              gap: '5px',
              lineHeight: 1.2,
            }}
          >
            <span
              style={{
                fontSize: `${metrics.nameFontSize}px`,
                fontWeight: 700,
                color,
              }}
            >
              {role.name}
            </span>
            {role.setup ? (
              <span style={{ fontSize: `${metrics.fontSize}px`, color: theme.accentColor }} title="改变配置">
                ❦
              </span>
            ) : null}
            {locale === 'en' && role.enName ? (
              <span style={{ fontSize: `${Math.max(8, metrics.fontSize - 1.4)}px`, color: theme.mutedColor }}>
                {role.enName}
              </span>
            ) : null}
          </div>
          <div
            style={{
              marginTop: '1px',
              fontSize: `${metrics.fontSize}px`,
              lineHeight: metrics.lineHeight,
              color: theme.inkColor,
              wordBreak: 'break-word',
              lineBreak: 'strict',
            }}
          >
            {renderAbilityText(role.ability, theme, roleStyle.semanticHighlight)}
          </div>
          {role.jinxes && role.jinxes.length > 0 ? (
            <div style={{ marginTop: '3px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
              {role.jinxes.map((j, idx) => (
                <div
                  key={`${role.id}-j-${idx}`}
                  style={{
                    fontSize: `${Math.max(8, metrics.fontSize - 1.4)}px`,
                    lineHeight: 1.28,
                    color: theme.mutedColor,
                    paddingLeft: '6px',
                    borderLeft: `1.5px solid ${theme.accentColor}77`,
                    lineBreak: 'strict',
                  }}
                >
                  <strong style={{ color: theme.accentColor }}>
                    {locale === 'en' ? `Jinx w/ ${j.targetName}: ` : `与${j.targetName}相克：`}
                  </strong>
                  {j.reason}
                </div>
              ))}
            </div>
          ) : null}
        </div>

        {interactive ? (
          <div
            data-maker-export-ignore="true"
            className="pointer-events-auto absolute top-0.5 right-0.5 hidden items-center gap-0.5 rounded border border-[#9C7A3C]/40 bg-[#FBF8F0]/95 p-0.5 text-[#282018] shadow-sm group-hover:flex"
          >
            <button
              type="button"
              title="上移"
              onClick={(e) => { e.stopPropagation(); onMoveRole?.(role.id, -1) }}
              className="rounded p-1 hover:bg-[#EDE5D5] hover:text-[#8E3B36]"
            >
              <IconArrowUp size={12} />
            </button>
            <button
              type="button"
              title="下移"
              onClick={(e) => { e.stopPropagation(); onMoveRole?.(role.id, 1) }}
              className="rounded p-1 hover:bg-[#EDE5D5] hover:text-[#8E3B36]"
            >
              <IconArrowDown size={12} />
            </button>
            <button
              type="button"
              title="放到顶部说明牌"
              onClick={(e) => { e.stopPropagation(); onPromoteToNotice?.(role.id) }}
              className="rounded p-1 hover:bg-[#EDE5D5] hover:text-[#35536B]"
            >
              <IconPinTop size={12} />
            </button>
            <button
              type="button"
              title="移出剧本"
              onClick={(e) => { e.stopPropagation(); onRemoveRole?.(role.id) }}
              className="rounded p-1 hover:bg-[#EDE5D5] hover:text-[#8E3B36]"
            >
              <IconClose size={12} />
            </button>
          </div>
        ) : null}
      </div>
    )
  }

  const teamGroups: MakerRoleTeam[] = ['townsfolk', 'outsider', 'minion', 'demon']
  if (design.layout.showTravelersOnFront) teamGroups.push('traveler')
  teamGroups.push('fabled', 'loric')

  const logoNode = draft.logoUrl ? (
    <div
      onClick={interactive ? (e) => { e.stopPropagation(); onSelect?.({ kind: 'logo' }) } : undefined}
      style={{
        position: 'relative',
        flexShrink: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        transform: `translate(${elements.logo.offsetX}px, ${elements.logo.offsetY}px)`,
        cursor: interactive ? 'pointer' : 'default',
        ...getLogoFrameStyle(elements.logo.frame, theme),
      }}
    >
      <SelectionHalo active={interactive && selection?.kind === 'logo'} radius={elements.logo.frame === 'circle' ? 999 : 6} />
      <img
        src={draft.logoUrl}
        alt=""
        style={{
          width: `${elements.logo.size}px`,
          height: `${elements.logo.size}px`,
          objectFit: 'contain',
          borderRadius: elements.logo.frame === 'circle' ? '9999px' : undefined,
        }}
      />
    </div>
  ) : null

  const titleNode =
    elements.logo.position !== 'logo-only' || !draft.logoUrl ? (
      <div
        onClick={interactive ? (e) => { e.stopPropagation(); onSelect?.({ kind: 'title' }) } : undefined}
        style={{
          position: 'relative',
          transform: `translate(${elements.titleOffset.offsetX}px, ${elements.titleOffset.offsetY}px)`,
          cursor: interactive ? 'pointer' : 'default',
          maxWidth: `${titleMaxWidth}px`,
        }}
      >
        <SelectionHalo active={interactive && selection?.kind === 'title'} radius={4} />
        {design.titleArt.target === 'front' || design.titleArt.target === 'both' ? (
          <TitleWordArtSvg
            title={draft.title}
            subtitle={draft.subtitle}
            config={design.titleArt}
            customFonts={customFonts}
            maxWidth={titleMaxWidth}
            inkFallback={theme.inkColor}
            accentFallback={theme.accentColor}
          />
        ) : (
          <div style={{ textAlign: 'center' }}>
            <h1 style={{ fontSize: '34px', fontWeight: 700, color: theme.inkColor, margin: 0 }}>
              {draft.title || '未命名剧本'}
            </h1>
            {draft.subtitle ? (
              <div style={{ fontSize: '11px', color: theme.mutedColor, marginTop: '2px' }}>
                {draft.subtitle}
              </div>
            ) : null}
          </div>
        )}
      </div>
    ) : null

  const mechanicsConfig = elements.mechanics
  const selectedGlossary = MECHANICS_GLOSSARY_ENTRIES.filter((entry) =>
    design.components.bottomHintTags.includes(entry.tag),
  )

  return (
    <div
      ref={sheetRef}
      data-testid="maker-sheet-front"
      className="maker-print-page"
      onClick={interactive ? () => onSelect?.({ kind: 'script' }) : undefined}
      style={{
        position: 'relative',
        width: `${dims.widthPx}px`,
        height: `${dims.heightPx}px`,
        backgroundColor: paperBg,
        color: theme.inkColor,
        overflow: 'hidden',
        fontFamily: '"Songti SC", "Microsoft YaHei", "PingFang SC", serif',
        boxShadow: interactive ? '0 16px 42px rgba(40,30,18,0.18)' : 'none',
      }}
    >
      {/* Layer z:0 — Backdrop illustration, independent pattern & feathered reading veil */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: isSolidStrip && showLeftStrip && stripPlacement.x === 0 && stripPlacement.top === 0 && stripPlacement.bottom === 0 ? `${stripW}px` : 0,
          right: isSolidStrip && showRightStrip && stripPlacement.x === 0 && stripPlacement.top === 0 && stripPlacement.bottom === 0 ? `${stripW}px` : 0,
          zIndex: 0,
          overflow: 'hidden',
          pointerEvents: 'none',
        }}
      >
        {frontBgSrc ? (
          <img
            src={frontBgSrc}
            alt=""
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: isCustomFrontBg ? 'cover' : theme.imageFit,
              opacity: Math.max(0, Math.min(1, design.illustrationOpacity / 100)),
              pointerEvents: 'none',
              zIndex: 0,
            }}
          />
        ) : null}
        {patternCss !== 'none' ? (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              backgroundImage: patternCss,
              opacity: frontBgSrc ? 0.65 : Math.max(0, Math.min(1, design.illustrationOpacity / 100)),
              pointerEvents: 'none',
              zIndex: 0,
            }}
          />
        ) : null}
        {effectiveVeilOpacity > 0 ? (
          <div
            style={{
              position: 'absolute',
              top: `${scaledVeilInset.top}px`,
              right: `${scaledVeilInset.right}px`,
              bottom: `${scaledVeilInset.bottom}px`,
              left: `${scaledVeilInset.left}px`,
              borderRadius: `${veilTemplate.radius}px`,
              backgroundColor: veilColor,
              boxShadow: `0 0 ${veilTemplate.feather}px ${Math.round(veilTemplate.feather * 0.55)}px ${veilColor}`,
              pointerEvents: 'none',
              zIndex: 1,
            }}
          />
        ) : null}
      </div>

      {/* Layer z:5 (below frame) or z:8 (above frame) — Left & Right Night-Order Strips */}
      {showLeftStrip ? (
        <div
          data-testid="maker-night-strip-container-left"
          style={{
            position: 'absolute',
            top: stripPlacement.legacyClearance && nightCfg.stripStyle === 'floating' ? '14px' : `${stripPlacement.top}px`,
            bottom: stripPlacement.legacyClearance && nightCfg.stripStyle === 'floating' ? '14px' : `${stripPlacement.bottom}px`,
            left: stripPlacement.legacyClearance && nightCfg.stripStyle === 'floating' ? '8px' : `${stripPlacement.x}px`,
            zIndex: stripZIndex,
            display: 'flex',
          }}
        >
          <NightStripColumn
            side="left"
            title={nightCfg.firstNightTitle || (locale === 'en' ? 'FIRST NIGHT' : '首个 · 夜晚')}
            showHeader={nightCfg.showHeader !== false}
            entries={strips.firstNight}
            bgColor={stripBg}
            textColor={stripText}
            stripStyle={nightCfg.stripStyle}
            stripWidth={stripW}
            stripOpacity={nightCfg.stripOpacity}
            iconSize={nightCfg.iconSize}
            iconGap={nightCfg.iconGap}
            iconShape={nightCfg.iconShape}
            showOrderNumbers={nightCfg.showOrderNumbers}
            isDarkStrip={isDarkStripComputed}
            topClearancePx={leftClearance.top}
            bottomClearancePx={leftClearance.bottom}
            selected={interactive && selection?.kind === 'night-strips'}
            onSelect={interactive ? ( ) => onSelect?.({ kind: 'night-strips' }) : undefined}
          />
        </div>
      ) : null}

      {showRightStrip ? (
        <div
          data-testid="maker-night-strip-container-right"
          style={{
            position: 'absolute',
            top: stripPlacement.legacyClearance && nightCfg.stripStyle === 'floating' ? '14px' : `${stripPlacement.top}px`,
            bottom: stripPlacement.legacyClearance && nightCfg.stripStyle === 'floating' ? '14px' : `${stripPlacement.bottom}px`,
            right: stripPlacement.legacyClearance && nightCfg.stripStyle === 'floating' ? '8px' : `${stripPlacement.x}px`,
            zIndex: stripZIndex,
            display: 'flex',
          }}
        >
          <NightStripColumn
            side="right"
            title={nightCfg.otherNightTitle || (locale === 'en' ? 'OTHER NIGHTS' : '其他 · 夜晚')}
            showHeader={nightCfg.showHeader !== false}
            entries={strips.otherNight}
            bgColor={stripBg}
            textColor={stripText}
            stripStyle={nightCfg.stripStyle}
            stripWidth={stripW}
            stripOpacity={nightCfg.stripOpacity}
            iconSize={nightCfg.iconSize}
            iconGap={nightCfg.iconGap}
            iconShape={nightCfg.iconShape}
            showOrderNumbers={nightCfg.showOrderNumbers}
            isDarkStrip={isDarkStripComputed}
            topClearancePx={rightClearance.top}
            bottomClearancePx={rightClearance.bottom}
            selected={interactive && selection?.kind === 'night-strips'}
            onSelect={interactive ? () => onSelect?.({ kind: 'night-strips' }) : undefined}
          />
        </div>
      ) : null}

      {/* Layer z:6 — Soft-masked custom Header/Footer banners & Bleeding Corner Ornaments */}
      {design.customImages.headerUrl ? (
        <img
          src={design.customImages.headerUrl}
          alt=""
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 0,
            left: bleedActive || !showLeftStrip || !isSolidStrip ? 0 : `${stripW}px`,
            right: bleedActive || !showRightStrip || !isSolidStrip ? 0 : `${stripW}px`,
            width: bleedActive
              ? '100%'
              : `calc(100% - ${(showLeftStrip && isSolidStrip ? stripW : 0) + (showRightStrip && isSolidStrip ? stripW : 0)}px)`,
            height: '156px',
            objectFit: 'cover',
            opacity: 0.85,
            maskImage: 'linear-gradient(#000 0 68%, transparent 100%)',
            WebkitMaskImage: 'linear-gradient(#000 0 68%, transparent 100%)',
            pointerEvents: 'none',
            zIndex: 6,
          }}
        />
      ) : null}
      {design.customImages.footerUrl ? (
        <img
          src={design.customImages.footerUrl}
          alt=""
          aria-hidden="true"
          style={{
            position: 'absolute',
            bottom: 0,
            left: bleedActive || !showLeftStrip || !isSolidStrip ? 0 : `${stripW}px`,
            right: bleedActive || !showRightStrip || !isSolidStrip ? 0 : `${stripW}px`,
            width: bleedActive
              ? '100%'
              : `calc(100% - ${(showLeftStrip && isSolidStrip ? stripW : 0) + (showRightStrip && isSolidStrip ? stripW : 0)}px)`,
            height: '132px',
            objectFit: 'cover',
            opacity: 0.85,
            maskImage: 'linear-gradient(0deg, #000 0 66%, transparent 100%)',
            WebkitMaskImage: 'linear-gradient(0deg, #000 0 66%, transparent 100%)',
            pointerEvents: 'none',
            zIndex: 6,
          }}
        />
      ) : null}

      {isFullFrameMode && frameLayout.effective.kind === 'frame' ? (
        <SheetFullFrameLayer
          frameId={frameLayout.effective.frameId}
          imageUrl={frameLayout.effective.url}
          thickness={frameLayout.effective.thickness}
          opacity={frameLayout.effective.opacity}
          sheetWidthPx={dims.widthPx}
          sheetHeightPx={dims.heightPx}
          baseSafeInset={frameLayout.effective.baseSafeInset}
          selected={interactive && selection?.kind === 'ornament'}
          zIndex={6}
        />
      ) : hasCustomOverlay || isLegacyCornersMode ? (
        <SheetFrameOverlay
          cornerId={resolvedCornerId}
          borderLine={resolvedBorderLine}
          cornerSize={design.ornament.size}
          artSize={design.ornament.artSize}
          sheetWidthPx={dims.widthPx}
          customCornerUrl={design.ornament.customCornerUrl}
          customOverlayUrl={design.ornament.customOverlayUrl}
          opacity={resolvedOrnOpacity}
          color={design.ornament.color || theme.borderColor}
          isDark={Boolean(theme.isDark)}
          inset={design.ornament.inset}
          artInset={design.ornament.artInset}
          selected={interactive && selection?.kind === 'ornament'}
          zIndex={6}
          boundsStyle={
            bleedActive
              ? undefined
              : {
                  left: showLeftStrip && isSolidStrip ? stripW : 0,
                  right: showRightStrip && isSolidStrip ? stripW : 0,
                }
          }
        />
      ) : null}

      {/* Layer z:7 — Unobstructed Main Content Column */}
      <div
        data-testid="maker-sheet-front-content"
        style={{
          position: 'relative',
          zIndex: 7,
          width: '100%',
          height: '100%',
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          paddingTop: `${inset.top}px`,
          paddingRight: `${inset.right}px`,
          paddingBottom: `${inset.bottom}px`,
          paddingLeft: `${inset.left}px`,
        }}
      >
          {/* Floating Corner Elements */}
          {elements.metaBadge.position === 'top-right' || elements.metaBadge.position === 'top-left'
            ? renderMetaBadge(false)
            : null}
          {elements.topNotice.position === 'top-right' ? renderNoticeBlock(true) : null}
          {renderFrontQr()}

          {/* Title Header */}
          <div
            style={{
              display: 'flex',
              flexDirection: elements.logo.position === 'top' || elements.logo.position === 'logo-only' ? 'column' : 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: elements.logo.position === 'top' ? '6px' : '12px',
              marginBottom: `${metrics.sectionGap}px`,
              minHeight: '72px',
            }}
          >
            {elements.logo.position === 'right' ? (
              <>
                {titleNode}
                {logoNode}
              </>
            ) : (
              <>
                {logoNode}
                {titleNode}
              </>
            )}
          </div>

          {elements.metaBadge.position === 'under-title' ? (
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: `${metrics.sectionGap}px` }}>
              {renderMetaBadge(true)}
            </div>
          ) : null}

          {elements.topNotice.position === 'top' ? renderNoticeBlock(false) : null}

          {/* Role List Sections */}
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: `${metrics.sectionGap}px`, overflow: 'hidden' }}>
            {teamGroups.map((team) => {
              const groupRoles = draft.roles.filter((r) => r.team === team && !r.movedToTopNotice)
              if (groupRoles.length === 0) return null
              const dividerColor = getEffectiveDividerColor(team)
              const centerSingle =
                design.layout.centerSingleSpecial &&
                (team === 'fabled' || team === 'loric') &&
                groupRoles.length === 1
              const [left, right] = splitRolesIntoColumns(
                groupRoles,
                design.layout.columnBalance,
                metrics.singleColumn || centerSingle,
              )

              return (
                <section key={team}>
                  <FactionHeader
                    label={getEffectiveDividerLabel(team)}
                    count={groupRoles.length}
                    teamColor={dividerColor}
                    fontSize={roleStyle.dividerFontSize ?? metrics.fontSize}
                    letterSpacing={roleStyle.dividerLetterSpacing ?? 2}
                    dividerStyle={roleStyle.dividerStyle}
                    dividerAlign={roleStyle.dividerAlign}
                    lineStyle={roleStyle.dividerLineStyle}
                    thickness={roleStyle.dividerThickness}
                    showCount={roleStyle.dividerShowCount !== false}
                    bottomGap={roleStyle.dividerBottomGap ?? 5}
                    selected={interactive && selection?.kind === 'divider'}
                    interactive={interactive}
                    onSelect={() => onSelect?.({ kind: 'divider' })}
                  />

                  {centerSingle ? (
                    <div>{renderRoleCard(groupRoles[0]!, true)}</div>
                  ) : metrics.singleColumn ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: `${metrics.rowGap}px` }}>
                      {groupRoles.map((r) => renderRoleCard(r))}
                    </div>
                  ) : (
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 1fr',
                        columnGap: `${metrics.colGap}px`,
                        alignItems: 'start',
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: `${metrics.rowGap}px` }}>
                        {left.map((r) => renderRoleCard(r))}
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: `${metrics.rowGap}px` }}>
                        {right.map((r) => renderRoleCard(r))}
                      </div>
                    </div>
                  )}
                </section>
              )
            })}
          </div>

          {elements.topNotice.position === 'bottom' ? renderNoticeBlock(false) : null}

          {/* Bottom Rule Hints or Mechanics Glossary Card */}
          {design.components.showBottomHints ? (
            <div
              onClick={interactive ? (e) => { e.stopPropagation(); onSelect?.({ kind: 'bottom-hints' }) } : undefined}
              style={{
                position: 'relative',
                marginTop: '8px',
                transform: `translate(${mechanicsConfig.offsetX}px, ${mechanicsConfig.offsetY}px)`,
                cursor: interactive ? 'pointer' : 'default',
              }}
            >
              <SelectionHalo active={interactive && selection?.kind === 'bottom-hints'} radius={4} />
              {mechanicsConfig.mode === 'card' ? (
                <div
                  style={{
                    padding: '7px 10px',
                    borderRadius: '4px',
                    border:
                      mechanicsConfig.cardStyle === 'minimal'
                        ? `1px solid ${hexToRgba(theme.borderColor, 0.28)}`
                        : `1px solid ${hexToRgba(theme.borderColor, 0.58)}`,
                    outline:
                      mechanicsConfig.cardStyle === 'engraved'
                        ? `1px solid ${hexToRgba(theme.borderColor, 0.22)}`
                        : undefined,
                    outlineOffset: '-3px',
                    backgroundColor:
                      mechanicsConfig.cardStyle === 'minimal'
                        ? 'transparent'
                        : hexToRgba(
                            mechanicsConfig.cardStyle === 'tinted' ? theme.accentColor : paperBg,
                            mechanicsConfig.cardStyle === 'tinted' ? (theme.isDark ? 0.14 : 0.06) : (theme.isDark ? 0.65 : 0.8),
                          ),
                    fontSize: `${mechanicsConfig.fontSize}px`,
                    color: theme.inkColor,
                  }}
                >
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: selectedGlossary.length > 2 ? 'repeat(2, minmax(0, 1fr))' : '1fr',
                      gap: '4px 12px',
                      lineHeight: 1.32,
                    }}
                  >
                    {selectedGlossary.map((entry) => (
                      <div key={entry.tag} style={{ lineBreak: 'strict' }}>
                        <strong style={{ color: theme.accentColor, marginRight: '4px' }}>
                          {locale === 'en' ? entry.titleEn : entry.titleZh}：
                        </strong>
                        <span style={{ color: theme.mutedColor }}>
                          {locale === 'en' ? entry.bodyEn : entry.bodyZh}
                        </span>
                      </div>
                    ))}
                  </div>
                  {design.components.bottomHintCustomText ? (
                    <div
                      style={{
                        marginTop: '4px',
                        paddingTop: '4px',
                        borderTop: `1px solid ${hexToRgba(theme.borderColor, 0.24)}`,
                        color: theme.mutedColor,
                        textAlign: 'center',
                      }}
                    >
                      {design.components.bottomHintCustomText}
                    </div>
                  ) : null}
                </div>
              ) : (
                <div
                  style={{
                    padding: '5px 10px',
                    borderTop: `1px solid ${hexToRgba(theme.borderColor, 0.34)}`,
                    borderBottom: `1px solid ${hexToRgba(theme.borderColor, 0.34)}`,
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '10px',
                    fontSize: `${mechanicsConfig.fontSize}px`,
                    color: theme.mutedColor,
                  }}
                >
                  {design.components.bottomHintTags.map((tag) => (
                    <span key={tag}>
                      <strong style={{ color: theme.accentColor }}>·</strong> {tag}
                    </span>
                  ))}
                  {design.components.bottomHintCustomText ? (
                    <span>{design.components.bottomHintCustomText}</span>
                  ) : null}
                </div>
              )}
            </div>
          ) : null}

          {elements.metaBadge.position === 'footer' ? (
            <div style={{ display: 'flex', justifyContent: 'center', marginTop: '6px' }}>
              {renderMetaBadge(true)}
            </div>
          ) : null}

          {/* Optional Footer Credit */}
          {design.components.showFooterCredit && design.components.footerCreditText ? (
            <div
              onClick={interactive ? (e) => { e.stopPropagation(); onSelect?.({ kind: 'footer-credit' }) } : undefined}
              style={{
                position: 'relative',
                marginTop: '6px',
                textAlign: 'center',
                fontSize: '9px',
                letterSpacing: '0.08em',
                color: theme.mutedColor,
                opacity: 0.72,
                cursor: interactive ? 'pointer' : 'default',
              }}
            >
              <SelectionHalo active={interactive && selection?.kind === 'footer-credit'} radius={3} />
              {design.components.footerCreditText}
            </div>
          ) : null}
        </div>
    </div>
  )
}
