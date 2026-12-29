import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { tokenizeAbilityText, type AbilityTextTone } from '@/lib/maker/abilityMarkup'
import { computeAutoFitMetrics, splitRolesIntoColumns } from '@/lib/maker/autoFit'
import { computeNightOrderStrips, type NightOrderEntry } from '@/lib/maker/nightOrder'
import {
  buildProceduralPatternCss,
  getMakerTheme,
  hexToRgba,
  resolveEffectiveFrontVeilOpacity,
  resolveThemeImageUrl,
  scaleInsetForDimensions,
  type MakerThemeSpec,
} from '@/lib/maker/themes'
import {
  MECHANICS_GLOSSARY_ENTRIES,
  hydrateMakerDesign,
  resolveCanvasDimensions,
  type MakerCustomFontAsset,
  type MakerDividerStyle,
  type MakerDraft,
  type MakerLogoFrame,
  type MakerMetaBadgeStyle,
  type MakerNoticeStyle,
  type MakerRoleCardStyle,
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

function RoleMiniAvatar({
  role,
  size,
  color,
  blendWhite,
}: {
  role: Pick<MakerRoleItem, 'name' | 'imageUrl' | 'imageDataUrl'>
  size: number
  color: string
  blendWhite: boolean
}) {
  const src = role.imageDataUrl || role.imageUrl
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
          overflow: 'hidden',
        }}
      >
        <img
          src={src}
          alt={role.name}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            mixBlendMode: blendWhite ? 'multiply' : 'normal',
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
        borderRadius: '9999px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: `${color}14`,
        border: `1px solid ${color}55`,
        color,
        fontSize: `${Math.max(10, Math.round(size * 0.4))}px`,
        fontWeight: 700,
      }}
    >
      {role.name.slice(0, 1)}
    </div>
  )
}

function NightStripColumn({
  title,
  entries,
  bgColor,
  textColor,
  isDarkStrip,
  selected,
  onSelect,
}: {
  title: string
  entries: NightOrderEntry[]
  bgColor: string
  textColor: string
  isDarkStrip: boolean
  selected: boolean
  onSelect?: () => void
}) {
  const sealBg = isDarkStrip ? 'rgba(246,241,229,0.92)' : '#F5EFE2'
  const dividerBg = isDarkStrip ? 'rgba(246,241,229,0.14)' : 'rgba(40,32,24,0.08)'
  return (
    <button
      type="button"
      onClick={onSelect}
      style={{
        position: 'relative',
        width: '50px',
        flexShrink: 0,
        backgroundColor: bgColor,
        color: textColor,
        border: 'none',
        padding: '16px 4px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '8px',
        cursor: onSelect ? 'pointer' : 'default',
      }}
    >
      <SelectionHalo active={selected} radius={2} />
      <div
        style={{
          writingMode: 'vertical-rl',
          fontSize: '9.5px',
          letterSpacing: '0.28em',
          fontWeight: 600,
          opacity: 0.88,
          marginBottom: '4px',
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
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '4px',
          flex: 1,
          width: '100%',
        }}
      >
        {entries.map((entry) => {
          if (entry.kind === 'dusk' || entry.kind === 'dawn') {
            return (
              <div
                key={entry.id}
                title={entry.label}
                style={{
                  width: '24px',
                  height: '20px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: 0.78,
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
            return (
              <div
                key={entry.id}
                title={entry.label}
                style={{
                  width: '26px',
                  height: '26px',
                  borderRadius: '9999px',
                  border: `1px solid ${textColor}66`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: entry.kind === 'demon-info' ? 'rgba(142,59,54,0.42)' : dividerBg,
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
          const src = entry.imageDataUrl || entry.imageUrl
          return (
            <div
              key={entry.id}
              title={entry.label}
              style={{
                width: '28px',
                height: '28px',
                borderRadius: '9999px',
                backgroundColor: sealBg,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
                border: `1px solid ${isDarkStrip ? 'rgba(255,255,255,0.28)' : 'rgba(60,48,36,0.2)'}`,
              }}
            >
              {src ? (
                <img
                  src={src}
                  alt={entry.label}
                  style={{ width: '90%', height: '90%', objectFit: 'contain' }}
                />
              ) : (
                <span style={{ fontSize: '10px', color: '#282018', fontWeight: 700 }}>
                  {entry.label.slice(0, 1)}
                </span>
              )}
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

function FactionHeader({
  label,
  count,
  teamColor,
  fontSize,
  dividerStyle,
  selected,
  interactive,
  onSelect,
}: {
  label: string
  count: number
  teamColor: string
  fontSize: number
  dividerStyle: MakerDividerStyle
  selected: boolean
  interactive: boolean
  onSelect?: () => void
}) {
  const fs = Math.max(10, fontSize)
  return (
    <div
      onClick={interactive ? (e) => { e.stopPropagation(); onSelect?.() } : undefined}
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        justifyContent: dividerStyle === 'crest' ? 'center' : 'flex-start',
        gap: '7px',
        marginBottom: '5px',
        cursor: interactive ? 'pointer' : 'default',
      }}
    >
      <SelectionHalo active={selected} radius={3} />
      {dividerStyle === 'pill' ? (
        <>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '1.5px 10px',
              borderRadius: '9999px',
              backgroundColor: hexToRgba(teamColor, 0.14),
              border: `1px solid ${hexToRgba(teamColor, 0.4)}`,
              fontSize: `${fs - 0.3}px`,
              fontWeight: 700,
              letterSpacing: '0.12em',
              color: teamColor,
            }}
          >
            {label}
          </span>
          <div style={{ flex: 1, height: '1px', backgroundColor: hexToRgba(teamColor, 0.3) }} />
          <span style={{ fontSize: '9px', color: teamColor, opacity: 0.75, fontVariantNumeric: 'tabular-nums' }}>
            {count}
          </span>
        </>
      ) : dividerStyle === 'double-rule' ? (
        <>
          <div style={{ flex: 1, borderTop: `1px solid ${hexToRgba(teamColor, 0.52)}`, borderBottom: `1px solid ${hexToRgba(teamColor, 0.24)}`, height: '3px' }} />
          <span
            style={{
              fontSize: `${fs}px`,
              fontWeight: 700,
              letterSpacing: '0.16em',
              color: teamColor,
              whiteSpace: 'nowrap',
            }}
          >
            {label}
          </span>
          <span style={{ fontSize: '9px', color: teamColor, opacity: 0.72, fontVariantNumeric: 'tabular-nums' }}>
            {count}
          </span>
          <div style={{ flex: 1, borderTop: `1px solid ${hexToRgba(teamColor, 0.52)}`, borderBottom: `1px solid ${hexToRgba(teamColor, 0.24)}`, height: '3px' }} />
        </>
      ) : dividerStyle === 'crest' ? (
        <>
          <div style={{ flex: 1, height: '1px', background: `linear-gradient(90deg, transparent, ${hexToRgba(teamColor, 0.55)})` }} />
          <svg width="7" height="7" viewBox="0 0 8 8" aria-hidden="true" style={{ flexShrink: 0 }}>
            <polygon points="4,0.5 7.5,4 4,7.5 0.5,4" fill="none" stroke={teamColor} strokeWidth="1" />
          </svg>
          <span
            style={{
              fontSize: `${fs}px`,
              fontWeight: 700,
              letterSpacing: '0.18em',
              color: teamColor,
              whiteSpace: 'nowrap',
            }}
          >
            {label}
          </span>
          <svg width="7" height="7" viewBox="0 0 8 8" aria-hidden="true" style={{ flexShrink: 0 }}>
            <polygon points="4,0.5 7.5,4 4,7.5 0.5,4" fill="none" stroke={teamColor} strokeWidth="1" />
          </svg>
          <div style={{ flex: 1, height: '1px', background: `linear-gradient(270deg, transparent, ${hexToRgba(teamColor, 0.55)})` }} />
        </>
      ) : (
        <>
          <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true" style={{ flexShrink: 0 }}>
            <polygon points="4,0.5 7.5,4 4,7.5 0.5,4" fill={teamColor} fillOpacity="0.82" />
          </svg>
          <span
            style={{
              fontSize: `${fs}px`,
              fontWeight: 700,
              letterSpacing: '0.14em',
              color: teamColor,
            }}
          >
            {label}
          </span>
          <div style={{ flex: 1, height: '1px', backgroundColor: hexToRgba(teamColor, 0.34) }} />
          <span
            style={{
              fontSize: '9px',
              color: teamColor,
              opacity: 0.72,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {count}
          </span>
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
  const metrics = computeAutoFitMetrics(draft.roles, design)
  const strips = computeNightOrderStrips(draft.roles, design.nightOrder)

  const { elements, roleStyle } = design
  const frontBgSrc = design.customImages.frontBgUrl || resolveThemeImageUrl(theme)
  const patternCss =
    frontBgSrc ? 'none' : buildProceduralPatternCss(theme.pattern, theme.accentColor, Boolean(theme.isDark))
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

  const logoReserve =
    draft.logoUrl && (elements.logo.position === 'left' || elements.logo.position === 'right')
      ? elements.logo.size + 18
      : 12
  const titleMaxWidth = Math.max(
    240,
    dims.widthPx - (design.components.showNightStrips ? 100 : 0) - inset.left - inset.right - logoReserve,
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
    const color = theme.factionColors[role.team] || theme.inkColor
    const isSelected = interactive && selection?.kind === 'role' && selection.roleId === role.id
    return (
      <div
        key={role.id}
        data-maker-role-id={role.id}
        onClick={interactive ? (e) => { e.stopPropagation(); onSelect?.({ kind: 'role', roleId: role.id }) } : undefined}
        style={{
          position: 'relative',
          display: 'flex',
          alignItems: 'flex-start',
          gap: '7px',
          cursor: interactive ? 'pointer' : 'default',
          maxWidth: centered ? '440px' : '100%',
          margin: centered ? '0 auto' : undefined,
          ...getRoleCardSurface(roleStyle.cardStyle, color, paperBg, Boolean(theme.isDark), roleStyle.cardPadY),
        }}
        className={interactive ? 'group' : undefined}
      >
        <SelectionHalo active={isSelected} radius={4} />
        <RoleMiniAvatar
          role={role}
          size={metrics.iconSize}
          color={color}
          blendWhite={design.layout.iconWhiteBlend && !theme.isDark}
        />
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
        display: 'flex',
        flexDirection: 'row',
        fontFamily: '"Songti SC", "Microsoft YaHei", "PingFang SC", serif',
        boxShadow: interactive ? '0 16px 42px rgba(40,30,18,0.18)' : 'none',
      }}
    >
      {/* Custom Header / Footer banner images */}
      {design.customImages.headerUrl ? (
        <img
          src={design.customImages.headerUrl}
          alt=""
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            height: '130px',
            objectFit: 'cover',
            opacity: 0.45,
            pointerEvents: 'none',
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
            left: 0,
            width: '100%',
            height: '110px',
            objectFit: 'cover',
            opacity: 0.45,
            pointerEvents: 'none',
          }}
        />
      ) : null}

      {/* Left First-Night Strip */}
      {design.components.showNightStrips ? (
        <div style={{ position: 'relative', zIndex: 2, display: 'flex' }}>
          <NightStripColumn
            title={locale === 'en' ? 'FIRST NIGHT' : '首个 · 夜晚'}
            entries={strips.firstNight}
            bgColor={stripBg}
            textColor={stripText}
            isDarkStrip={Boolean(theme.isDark) || stripBg.toLowerCase().startsWith('#1') || stripBg.toLowerCase().startsWith('#2') || stripBg.toLowerCase().startsWith('#3') || stripBg.toLowerCase().startsWith('#4') || stripBg.toLowerCase().startsWith('#5') || stripBg.toLowerCase().startsWith('#0')}
            selected={interactive && selection?.kind === 'night-strips'}
            onSelect={interactive ? () => onSelect?.({ kind: 'night-strips' }) : undefined}
          />
        </div>
      ) : null}

      {/* Main Sheet Body — artwork lives inside so side night strips never clip framed borders */}
      <div
        style={{
          position: 'relative',
          zIndex: 2,
          flex: 1,
          minWidth: 0,
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: paperBg,
        }}
      >
        {frontBgSrc ? (
          <img
            src={frontBgSrc}
            alt=""
            aria-hidden="true"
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
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              backgroundImage: patternCss,
              opacity: Math.max(0, Math.min(1, design.illustrationOpacity / 100)),
              pointerEvents: 'none',
              zIndex: 0,
            }}
          />
        ) : null}

        {/* Feathered paper reading veil between illustration and role text */}
        {effectiveVeilOpacity > 0 ? (
          <div
            aria-hidden="true"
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

        {!frontBgSrc ? (
          <SheetFrameOverlay
            frame={theme.frame}
            color={theme.borderColor}
            isDark={Boolean(theme.isDark)}
            inset={10}
          />
        ) : null}

        <div
          style={{
            position: 'relative',
            zIndex: 2,
            flex: 1,
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
            padding: `${inset.top}px ${inset.right}px ${inset.bottom}px ${inset.left}px`,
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
              const teamColor = theme.factionColors[team] || theme.inkColor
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
                    label={teamLabels[team]}
                    count={groupRoles.length}
                    teamColor={teamColor}
                    fontSize={metrics.fontSize}
                    dividerStyle={roleStyle.dividerStyle}
                    selected={interactive && selection?.kind === 'role-list'}
                    interactive={interactive}
                    onSelect={() => onSelect?.({ kind: 'role-list' })}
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

      {/* Right Other-Night Strip */}
      {design.components.showNightStrips ? (
        <div style={{ position: 'relative', zIndex: 2, display: 'flex' }}>
          <NightStripColumn
            title={locale === 'en' ? 'OTHER NIGHTS' : '其他 · 夜晚'}
            entries={strips.otherNight}
            bgColor={stripBg}
            textColor={stripText}
            isDarkStrip={Boolean(theme.isDark) || stripBg.toLowerCase().startsWith('#1') || stripBg.toLowerCase().startsWith('#2') || stripBg.toLowerCase().startsWith('#3') || stripBg.toLowerCase().startsWith('#4') || stripBg.toLowerCase().startsWith('#5') || stripBg.toLowerCase().startsWith('#0')}
            selected={interactive && selection?.kind === 'night-strips'}
            onSelect={interactive ? () => onSelect?.({ kind: 'night-strips' }) : undefined}
          />
        </div>
      ) : null}
    </div>
  )
}
