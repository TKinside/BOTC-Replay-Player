import { computeAutoFitMetrics, splitRolesIntoColumns } from '@/lib/maker/autoFit'
import { computeNightOrderStrips, type NightOrderEntry } from '@/lib/maker/nightOrder'
import {
  buildProceduralPatternCss,
  getMakerTheme,
  hexToRgba,
  resolveThemeImageUrl,
  scaleInsetForDimensions,
} from '@/lib/maker/themes'
import {
  resolveCanvasDimensions,
  type MakerCustomFontAsset,
  type MakerDraft,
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

function renderAbilityText(text: string, accentColor: string) {
  if (!text) return null
  const parts = text.split(/(\[[^\]]+\])/g)
  return parts.map((part, idx) =>
    part.startsWith('[') && part.endsWith(']') ? (
      <span key={idx} style={{ color: accentColor, fontWeight: 600 }}>
        {part}
      </span>
    ) : (
      <span key={idx}>{part}</span>
    ),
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
        outline: selected ? '1.5px solid #C9A24E' : 'none',
        outlineOffset: '-2px',
      }}
    >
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
  const { design } = draft
  const theme = getMakerTheme(design.themeId)
  const dims = resolveCanvasDimensions(design.layout)
  const metrics = computeAutoFitMetrics(draft.roles, design)
  const strips = computeNightOrderStrips(draft.roles, design.nightOrder)

  const frontBgSrc = design.customImages.frontBgUrl || resolveThemeImageUrl(theme)
  const patternCss =
    frontBgSrc ? 'none' : buildProceduralPatternCss(theme.pattern, theme.accentColor, Boolean(theme.isDark))
  const paperBg = design.paperBgColor || theme.paperBgColor
  const stripBg = design.nightStripBgColor || theme.nightStripBgColor
  const stripText = design.nightStripTextColor || theme.nightStripTextColor
  const inset = metrics.contentInset
  const isCustomFrontBg = Boolean(design.customImages.frontBgUrl)
  const veil = frontBgSrc && !isCustomFrontBg ? theme.frontVeil : null
  const scaledVeilInset = veil ? scaleInsetForDimensions(veil.inset, dims.widthPx, dims.heightPx) : null
  const veilColor = veil ? hexToRgba(paperBg, veil.opacity) : ''
  const titleMaxWidth = Math.max(
    260,
    dims.widthPx - (design.components.showNightStrips ? 100 : 0) - inset.left - inset.right - (draft.logoUrl ? 72 : 12),
  )

  const teamLabels = locale === 'en' ? TEAM_LABELS_EN : TEAM_LABELS_ZH
  const promotedRoles = draft.roles.filter((r) => r.movedToTopNotice)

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
          gap: '8px',
          padding: '2px 4px',
          borderRadius: '4px',
          cursor: interactive ? 'pointer' : 'default',
          outline: isSelected ? `1.5px solid ${theme.accentColor}` : 'none',
          backgroundColor: isSelected ? `${theme.accentColor}12` : 'transparent',
          maxWidth: centered ? '440px' : '100%',
          margin: centered ? '0 auto' : undefined,
        }}
        className={interactive ? 'group' : undefined}
      >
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
                fontSize: `${metrics.fontSize + 1}px`,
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
              <span style={{ fontSize: `${metrics.fontSize - 1.5}px`, color: theme.mutedColor }}>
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
            {renderAbilityText(role.ability, theme.accentColor)}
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

        {/* Hover quick actions — strictly excluded from PNG/PDF exports */}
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
        {veil && scaledVeilInset ? (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              top: `${scaledVeilInset.top}px`,
              right: `${scaledVeilInset.right}px`,
              bottom: `${scaledVeilInset.bottom}px`,
              left: `${scaledVeilInset.left}px`,
              borderRadius: `${veil.radius}px`,
              backgroundColor: veilColor,
              boxShadow: `0 0 ${veil.feather}px ${Math.round(veil.feather * 0.55)}px ${veilColor}`,
              pointerEvents: 'none',
              zIndex: 1,
            }}
          />
        ) : null}

        {/* Inline SVG frame only for procedural themes (avoids double borders over illustrated artwork) */}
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
        {/* Top-right circular author badge & player count */}
        {design.components.showAuthorBadge && (draft.author || draft.playerCountLabel) ? (
          <div
            style={{
              position: 'absolute',
              top: `${Math.max(16, inset.top - 18)}px`,
              right: `${Math.max(20, inset.right)}px`,
              zIndex: 3,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-end',
              gap: '3px',
              fontSize: '10px',
              color: theme.mutedColor,
            }}
          >
            {draft.playerCountLabel ? (
              <span
                style={{
                  border: `1px solid ${theme.borderColor}66`,
                  borderRadius: '9999px',
                  padding: '1px 8px',
                  backgroundColor: theme.isDark ? 'rgba(0,0,0,0.28)' : 'rgba(255,252,244,0.75)',
                }}
              >
                {draft.playerCountLabel}
              </span>
            ) : null}
            {draft.author ? (
              <span style={{ fontWeight: 600 }}>@{draft.author}</span>
            ) : null}
          </div>
        ) : null}

        {/* Title Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '12px',
            marginBottom: `${metrics.sectionGap}px`,
            minHeight: '76px',
          }}
        >
          {draft.logoUrl ? (
            <img
              src={draft.logoUrl}
              alt=""
              style={{ width: '58px', height: '58px', objectFit: 'contain', flexShrink: 0 }}
            />
          ) : null}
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

        {/* Optional Top Notice Banner */}
        {design.components.showTopNotice && (design.components.topNoticeText || promotedRoles.length > 0) ? (
          <div
            onClick={interactive ? (e) => { e.stopPropagation(); onSelect?.({ kind: 'top-notice' }) } : undefined}
            style={{
              marginBottom: `${metrics.sectionGap}px`,
              padding: '7px 12px',
              borderRadius: '4px',
              border: `1px solid ${theme.accentColor}55`,
              backgroundColor: theme.isDark ? 'rgba(255,255,255,0.06)' : `${theme.accentColor}0D`,
              textAlign: design.layout.topNoticeAlign,
              fontSize: `${Math.max(9, metrics.fontSize - 0.5)}px`,
              lineHeight: 1.35,
              cursor: interactive ? 'pointer' : 'default',
              outline: interactive && selection?.kind === 'top-notice' ? `1.5px solid ${theme.accentColor}` : 'none',
            }}
          >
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
        ) : null}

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
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '7px',
                    marginBottom: '5px',
                  }}
                >
                  <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true" style={{ flexShrink: 0 }}>
                    <polygon points="4,0.5 7.5,4 4,7.5 0.5,4" fill={teamColor} fillOpacity="0.82" />
                  </svg>
                  <span
                    style={{
                      fontSize: `${Math.max(10, metrics.fontSize)}px`,
                      fontWeight: 700,
                      letterSpacing: '0.14em',
                      color: teamColor,
                    }}
                  >
                    {teamLabels[team]}
                  </span>
                  <div style={{ flex: 1, height: '1px', backgroundColor: `${teamColor}38` }} />
                  <span
                    style={{
                      fontSize: '9px',
                      color: teamColor,
                      opacity: 0.72,
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {groupRoles.length}
                  </span>
                </div>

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

        {/* Bottom Rule Hint Box */}
        {design.components.showBottomHints ? (
          <div
            onClick={interactive ? (e) => { e.stopPropagation(); onSelect?.({ kind: 'bottom-hints' }) } : undefined}
            style={{
              marginTop: '8px',
              padding: '5px 10px',
              borderTop: `1px solid ${theme.borderColor}44`,
              borderBottom: `1px solid ${theme.borderColor}44`,
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '10px',
              fontSize: '9.5px',
              color: theme.mutedColor,
              cursor: interactive ? 'pointer' : 'default',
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
        ) : null}

        {/* Optional Footer Credit */}
        {design.components.showFooterCredit && design.components.footerCreditText ? (
          <div
            onClick={interactive ? (e) => { e.stopPropagation(); onSelect?.({ kind: 'footer-credit' }) } : undefined}
            style={{
              marginTop: '6px',
              textAlign: 'center',
              fontSize: '9px',
              letterSpacing: '0.08em',
              color: theme.mutedColor,
              opacity: 0.72,
              cursor: interactive ? 'pointer' : 'default',
            }}
          >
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
