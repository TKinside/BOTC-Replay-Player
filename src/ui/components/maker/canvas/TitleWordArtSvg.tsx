import { useId } from 'react'
import type { MakerCustomFontAsset, MakerTitleArtConfig } from '@/lib/maker/types'
import { resolveFontFamilyCss } from '@/lib/maker/fontRegistry'

export interface TitleWordArtSvgProps {
  title: string
  subtitle?: string
  config: MakerTitleArtConfig
  customFonts?: readonly MakerCustomFontAsset[]
  maxWidth: number
  inkFallback?: string
  accentFallback?: string
}

export const TITLE_WORD_ART_PRESETS: readonly {
  id: string
  labelZh: string
  labelEn: string
  patch: Partial<MakerTitleArtConfig>
}[] = [
  {
    id: 'brass-engraved',
    labelZh: '古铜雕版',
    labelEn: 'Bronze Press',
    patch: {
      mode: 'text',
      colorMode: 'gradient',
      gradientStart: '#3B2618',
      gradientEnd: '#1F1610',
      gradientAngle: 180,
      textureId: 'none',
      bannerId: 'double-rule',
      effectId: 'drop-shadow',
      italic: false,
      letterSpacing: 6,
    },
  },
  {
    id: 'crimson-lacquer',
    labelZh: '朱砂印玺',
    labelEn: 'Crimson Seal',
    patch: {
      mode: 'text',
      colorMode: 'gradient',
      gradientStart: '#8E2B26',
      gradientEnd: '#4A1815',
      gradientAngle: 180,
      textureId: 'crimson-lacquer',
      bannerId: 'scroll-ribbon',
      effectId: 'engraved',
      italic: false,
      letterSpacing: 7,
    },
  },
  {
    id: 'ink-calligraphy',
    labelZh: '松烟水墨',
    labelEn: 'Ink Wash',
    patch: {
      mode: 'text',
      colorMode: 'solid',
      color: '#1E1A16',
      textureId: 'ink-wash',
      bannerId: 'cloud-frame',
      effectId: 'none',
      italic: false,
      letterSpacing: 8,
    },
  },
  {
    id: 'celadon-mist',
    labelZh: '青瓷烟雨',
    labelEn: 'Celadon Mist',
    patch: {
      mode: 'text',
      colorMode: 'gradient',
      gradientStart: '#2C5C56',
      gradientEnd: '#193532',
      gradientAngle: 180,
      textureId: 'celadon',
      bannerId: 'compass-seal',
      effectId: 'drop-shadow',
      italic: false,
      letterSpacing: 6,
    },
  },
  {
    id: 'gothic-night',
    labelZh: '暗夜鎏金',
    labelEn: 'Gothic Gold',
    patch: {
      mode: 'text',
      colorMode: 'gradient',
      gradientStart: '#E2C478',
      gradientEnd: '#987131',
      gradientAngle: 180,
      textureId: 'gold-foil',
      bannerId: 'gothic-arch',
      effectId: 'drop-shadow',
      italic: false,
      letterSpacing: 7,
    },
  },
  {
    id: 'clean-press',
    labelZh: '活字素刻',
    labelEn: 'Clean Press',
    patch: {
      mode: 'text',
      colorMode: 'solid',
      color: '#2B241E',
      textureId: 'none',
      bannerId: 'double-rule',
      effectId: 'none',
      italic: false,
      letterSpacing: 5,
    },
  },
  {
    id: 'gothic-bloodmoon',
    labelZh: '血月哥特',
    labelEn: 'Blood Moon',
    patch: {
      mode: 'text',
      colorMode: 'gradient',
      gradientStart: '#B52B2B',
      gradientEnd: '#3D0F14',
      gradientAngle: 180,
      textureId: 'none',
      bannerId: 'gothic-arch',
      effectId: '3d-extrude',
      italic: false,
      letterSpacing: 5,
      strokeColor: '#E5CFA0',
      strokeWidth: 1.4,
    },
  },
  {
    id: 'astral-silver',
    labelZh: '星辰银辉',
    labelEn: 'Astral Silver',
    patch: {
      mode: 'text',
      colorMode: 'gradient',
      gradientStart: '#E8ECF7',
      gradientEnd: '#7B8AB8',
      gradientAngle: 180,
      textureId: 'starlight',
      bannerId: 'compass-seal',
      effectId: 'glow',
      italic: false,
      letterSpacing: 7,
      strokeColor: '#1B2240',
      strokeWidth: 0.8,
    },
  },
  {
    id: 'cyber-neon',
    labelZh: '霓虹电弧',
    labelEn: 'Cyber Neon',
    patch: {
      mode: 'text',
      colorMode: 'gradient',
      gradientStart: '#5CE6FF',
      gradientEnd: '#D966FF',
      gradientAngle: 90,
      textureId: 'none',
      bannerId: 'none',
      effectId: 'glow',
      italic: false,
      letterSpacing: 6,
      strokeColor: '#121226',
      strokeWidth: 1.2,
    },
  },
  {
    id: 'obsidian-gold',
    labelZh: '曜石镶金',
    labelEn: 'Obsidian Gold',
    patch: {
      mode: 'text',
      colorMode: 'solid',
      color: '#191410',
      textureId: 'none',
      bannerId: 'wax-crest',
      effectId: 'drop-shadow',
      italic: false,
      letterSpacing: 6,
      strokeColor: '#D4B263',
      strokeWidth: 2.2,
    },
  },
]

function computeGradientCoords(angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180
  const x1 = 50 - Math.cos(rad) * 50
  const y1 = 50 - Math.sin(rad) * 50
  const x2 = 50 + Math.cos(rad) * 50
  const y2 = 50 + Math.sin(rad) * 50
  return { x1: `${x1}%`, y1: `${y1}%`, x2: `${x2}%`, y2: `${y2}%` }
}

/**
 * Pure inline `<svg>` title word-art renderer so PNG & PDF exports remain
 * 100% vector-sharp with zero `background-clip: text` browser rendering glitches.
 */
export function TitleWordArtSvg({
  title,
  subtitle,
  config,
  customFonts = [],
  maxWidth,
  inkFallback = '#2B221A',
  accentFallback = '#8E3B36',
}: TitleWordArtSvgProps) {
  const reactId = useId().replace(/:/g, '')
  const displayTitle = title.trim() || '未命名剧本'
  const alignClass =
    config.align === 'left'
      ? 'items-start text-left'
      : config.align === 'right'
        ? 'items-end text-right'
        : 'items-center text-center'

  if (config.mode === 'image' && config.imageUrl) {
    return (
      <div className={`flex flex-col ${alignClass}`} style={{ maxWidth: `${maxWidth}px`, width: '100%' }}>
        <img
          src={config.imageUrl}
          alt={displayTitle}
          style={{
            maxWidth: `${Math.min(maxWidth, 460)}px`,
            maxHeight: '110px',
            objectFit: 'contain',
          }}
        />
        {subtitle ? (
          <div
            style={{
              marginTop: '4px',
              fontSize: '11px',
              letterSpacing: '0.16em',
              color: inkFallback,
              opacity: 0.72,
              textTransform: 'uppercase',
            }}
          >
            {subtitle}
          </div>
        ) : null}
      </div>
    )
  }

  const fontSize = Math.max(22, Math.min(84, config.fontSize || 52))
  const fontFamily = resolveFontFamilyCss(config.fontId, customFonts)
  const letterSpacing = Math.max(-2, Math.min(24, config.letterSpacing || 0))
  const charCount = Math.max(1, Array.from(displayTitle).length)
  const estTextW = charCount * (fontSize * 0.98 + letterSpacing)
  const svgW = Math.max(300, Math.min(maxWidth, Math.max(estTextW + 90, 420)))
  const svgH = Math.round(fontSize * 1.48 + (config.bannerId !== 'none' ? 28 : 10))
  const cx = config.align === 'left' ? 24 : config.align === 'right' ? svgW - 24 : svgW / 2
  const anchor = config.align === 'left' ? 'start' : config.align === 'right' ? 'end' : 'middle'
  const cy = Math.round(svgH / 2 + fontSize * 0.31)

  const uid = `wa-${reactId}`
  const gradCoords = computeGradientCoords(config.gradientAngle ?? 180)
  const primaryColor = config.colorMode === 'solid' ? (config.color || inkFallback) : config.gradientStart
  const secondaryColor = config.colorMode === 'solid' ? (config.color || inkFallback) : config.gradientEnd

  const fillRef =
    config.textureId === 'gold-foil'
      ? `url(#${uid}-tex-gold)`
      : config.textureId === 'crimson-lacquer'
        ? `url(#${uid}-tex-crimson)`
        : config.textureId === 'celadon'
          ? `url(#${uid}-tex-celadon)`
          : config.textureId === 'starlight'
            ? `url(#${uid}-tex-star)`
            : config.textureId === 'ink-wash'
              ? `url(#${uid}-tex-ink)`
              : config.textureId === 'parchment'
                ? `url(#${uid}-tex-parch)`
                : `url(#${uid}-grad)`

  const filterRef =
    config.effectId === 'drop-shadow'
      ? `url(#${uid}-shadow)`
      : config.effectId === 'glow'
        ? `url(#${uid}-glow)`
        : config.effectId === 'ink-blur'
          ? `url(#${uid}-blur)`
          : undefined

  const customStrokeW = Math.max(0, Math.min(6, config.strokeWidth || 0))
  const hasCustomStroke = customStrokeW > 0
  const strokeColor = hasCustomStroke
    ? (config.strokeColor || '#C9A24E')
    : config.effectId === 'gold-outline'
      ? '#C9A24E'
      : config.effectId === 'double-stroke'
        ? accentFallback
        : config.effectId === 'emboss'
          ? 'rgba(255,250,235,0.45)'
          : 'none'
  const strokeWidth = hasCustomStroke
    ? customStrokeW
    : config.effectId === 'gold-outline'
      ? 1.8
      : config.effectId === 'double-stroke'
        ? 3.2
        : config.effectId === 'emboss'
          ? 0.9
          : 0

  return (
    <div className={`flex flex-col ${alignClass}`} style={{ width: '100%', maxWidth: `${maxWidth}px` }}>
      <svg
        width={svgW}
        height={svgH}
        viewBox={`0 0 ${svgW} ${svgH}`}
        style={{ display: 'block', maxWidth: '100%', overflow: 'visible' }}
      >
        <defs>
          <linearGradient id={`${uid}-grad`} {...gradCoords}>
            <stop offset="0%" stopColor={primaryColor} />
            <stop offset="100%" stopColor={secondaryColor} />
          </linearGradient>
          <linearGradient id={`${uid}-tex-gold`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#8C6220" />
            <stop offset="32%" stopColor="#E3C36E" />
            <stop offset="56%" stopColor="#A67628" />
            <stop offset="78%" stopColor="#F0D88C" />
            <stop offset="100%" stopColor="#6D4B16" />
          </linearGradient>
          <linearGradient id={`${uid}-tex-crimson`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#BD3A32" />
            <stop offset="48%" stopColor="#8E2320" />
            <stop offset="100%" stopColor="#4A0F0E" />
          </linearGradient>
          <linearGradient id={`${uid}-tex-celadon`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#4C8A82" />
            <stop offset="52%" stopColor="#2A5852" />
            <stop offset="100%" stopColor="#6AA199" />
          </linearGradient>
          <linearGradient id={`${uid}-tex-star`} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#F2DF9F" />
            <stop offset="50%" stopColor="#B8C4F0" />
            <stop offset="100%" stopColor="#E8C66B" />
          </linearGradient>
          <linearGradient id={`${uid}-tex-ink`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#0E0C0A" />
            <stop offset="58%" stopColor="#3B3530" />
            <stop offset="100%" stopColor="#686058" />
          </linearGradient>
          <linearGradient id={`${uid}-tex-parch`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#7C6344" />
            <stop offset="50%" stopColor="#4F3D29" />
            <stop offset="100%" stopColor="#92754F" />
          </linearGradient>
          <filter id={`${uid}-shadow`} x="-15%" y="-20%" width="130%" height="140%">
            <feDropShadow dx="0.8" dy="1.4" stdDeviation="1.2" floodColor="#1A120A" floodOpacity="0.16" />
          </filter>
          <filter id={`${uid}-glow`} x="-25%" y="-25%" width="150%" height="150%">
            <feGaussianBlur stdDeviation="3.2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id={`${uid}-blur`} x="-10%" y="-10%" width="120%" height="120%">
            <feGaussianBlur stdDeviation="0.55" />
          </filter>
        </defs>

        {/* Ornamental SVG banner frames */}
        {config.bannerId === 'double-rule' ? (
          <g stroke={accentFallback} strokeOpacity="0.55" fill="none">
            <line x1="18" y1="6" x2={svgW - 18} y2="6" strokeWidth="1.2" />
            <line x1="36" y1="10" x2={svgW - 36} y2="10" strokeWidth="0.6" />
            <line x1="36" y1={svgH - 10} x2={svgW - 36} y2={svgH - 10} strokeWidth="0.6" />
            <line x1="18" y1={svgH - 6} x2={svgW - 18} y2={svgH - 6} strokeWidth="1.2" />
            <polygon points={`${svgW / 2},2 ${svgW / 2 + 5},6 ${svgW / 2},10 ${svgW / 2 - 5},6`} fill={accentFallback} />
            <polygon points={`${svgW / 2},${svgH - 10} ${svgW / 2 + 5},${svgH - 6} ${svgW / 2},${svgH - 2} ${svgW / 2 - 5},${svgH - 6}`} fill={accentFallback} />
          </g>
        ) : null}

        {config.bannerId === 'scroll-ribbon' ? (
          <g>
            <path
              d={`M22,12 Q${svgW / 2},2 ${svgW - 22},12 L${svgW - 12},${svgH / 2} L${svgW - 22},${svgH - 12} Q${svgW / 2},${svgH - 2} 22,${svgH - 12} L12,${svgH / 2} Z`}
              fill={accentFallback}
              fillOpacity="0.08"
              stroke={accentFallback}
              strokeOpacity="0.65"
              strokeWidth="1.4"
            />
          </g>
        ) : null}

        {config.bannerId === 'gothic-arch' ? (
          <g stroke={accentFallback} strokeOpacity="0.6" fill="none">
            <path d={`M20,${svgH - 8} V20 Q${svgW / 2},2 ${svgW - 20},20 V${svgH - 8}`} strokeWidth="1.4" />
            <line x1="20" y1={svgH - 8} x2={svgW - 20} y2={svgH - 8} strokeWidth="1.2" />
          </g>
        ) : null}

        {config.bannerId === 'cloud-frame' ? (
          <g stroke={accentFallback} strokeOpacity="0.55" fill="none" strokeWidth="1.2">
            <path d={`M18,22 H34 V10 H${svgW - 34} V22 H${svgW - 18}`} />
            <path d={`M18,${svgH - 22} H34 V${svgH - 10} H${svgW - 34} V${svgH - 22} H${svgW - 18}`} />
          </g>
        ) : null}

        {config.bannerId === 'compass-seal' ? (
          <g stroke={accentFallback} strokeOpacity="0.52" fill="none" strokeWidth="1">
            <line x1="16" y1={svgH / 2} x2="48" y2={svgH / 2} />
            <circle cx="52" cy={svgH / 2} r="3" fill={accentFallback} />
            <line x1={svgW - 48} y1={svgH / 2} x2={svgW - 16} y2={svgH / 2} />
            <circle cx={svgW - 52} cy={svgH / 2} r="3" fill={accentFallback} />
            <line x1="60" y1={svgH - 6} x2={svgW - 60} y2={svgH - 6} />
          </g>
        ) : null}

        {config.bannerId === 'wax-crest' ? (
          <g>
            <rect
              x="16"
              y="8"
              width={svgW - 32}
              height={svgH - 16}
              rx="4"
              fill="none"
              stroke={accentFallback}
              strokeOpacity="0.5"
              strokeWidth="1.3"
              strokeDasharray="6 3"
            />
          </g>
        ) : null}

        {/* Optional 3D extrude / engraved backplate */}
        {config.effectId === '3d-extrude' ? (
          <>
            <text
              x={cx + 3}
              y={cy + 3}
              textAnchor={anchor}
              style={{
                fontFamily,
                fontSize: `${fontSize}px`,
                fontWeight: config.fontWeight || 700,
                fontStyle: config.italic ? 'italic' : 'normal',
                letterSpacing: `${letterSpacing}px`,
                fill: 'rgba(28, 18, 10, 0.35)',
              }}
            >
              {displayTitle}
            </text>
            <text
              x={cx + 1.5}
              y={cy + 1.5}
              textAnchor={anchor}
              style={{
                fontFamily,
                fontSize: `${fontSize}px`,
                fontWeight: config.fontWeight || 700,
                fontStyle: config.italic ? 'italic' : 'normal',
                letterSpacing: `${letterSpacing}px`,
                fill: 'rgba(48, 30, 16, 0.48)',
              }}
            >
              {displayTitle}
            </text>
          </>
        ) : null}

        {config.effectId === 'vintage-stamp' ? (
          <text
            x={cx + 1}
            y={cy + 1}
            textAnchor={anchor}
            style={{
              fontFamily,
              fontSize: `${fontSize}px`,
              fontWeight: config.fontWeight || 700,
              fontStyle: config.italic ? 'italic' : 'normal',
              letterSpacing: `${letterSpacing}px`,
              fill: 'none',
              stroke: accentFallback,
              strokeWidth: '1px',
              opacity: 0.4,
            }}
          >
            {displayTitle}
          </text>
        ) : null}

        {config.effectId === 'engraved' ? (
          <text
            x={cx}
            y={cy + 1.4}
            textAnchor={anchor}
            style={{
              fontFamily,
              fontSize: `${fontSize}px`,
              fontWeight: config.fontWeight || 700,
              fontStyle: config.italic ? 'italic' : 'normal',
              letterSpacing: `${letterSpacing}px`,
              fill: 'rgba(255,255,255,0.6)',
            }}
          >
            {displayTitle}
          </text>
        ) : null}

        {/* Main crisp vector title */}
        <text
          x={cx}
          y={cy}
          textAnchor={anchor}
          filter={filterRef}
          paintOrder="stroke fill"
          style={{
            fontFamily,
            fontSize: `${fontSize}px`,
            fontWeight: config.fontWeight || 700,
            fontStyle: config.italic ? 'italic' : 'normal',
            letterSpacing: `${letterSpacing}px`,
            fill: fillRef,
            stroke: strokeColor,
            strokeWidth: `${strokeWidth}px`,
            strokeLinejoin: 'round',
          }}
        >
          {displayTitle}
        </text>
      </svg>

      {subtitle ? (
        <div
          style={{
            marginTop: '2px',
            fontSize: '11px',
            letterSpacing: '0.16em',
            color: inkFallback,
            opacity: 0.72,
            fontFamily: '"EB Garamond", Georgia, serif',
          }}
        >
          {subtitle}
        </div>
      ) : null}
    </div>
  )
}
