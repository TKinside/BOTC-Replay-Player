import { computeAutoFitMetrics, splitRolesIntoColumns } from '@/lib/maker/autoFit'
import { computeNightOrderStrips, type NightOrderEntry } from '@/lib/maker/nightOrder'
import { buildProceduralPatternCss, getMakerTheme, resolveThemeImageUrl } from '@/lib/maker/themes'
import {
  resolveCanvasDimensions,
  type MakerCustomFontAsset,
  type MakerDraft,
  type MakerRoleItem,
  type MakerRoleTeam,
  type MakerSelection,
} from '@/lib/maker/types'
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
          borderRadius: '9999px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          backgroundColor: blendWhite ? 'transparent' : 'rgba(255,255,255,0.65)',
          border: `1px solid ${color}33`,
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
        backgroundColor: `${color}18`,
        border: `1.5px solid ${color}66`,
        color,
        fontSize: `${Math.max(10, Math.round(size * 0.42))}px`,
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
  selected,
  onSelect,
}: {
  title: string
  entries: NightOrderEntry[]
  bgColor: string
  textColor: string
  selected: boolean
  onSelect?: () => void
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      style={{
        width: '52px',
        flexShrink: 0,
        backgroundColor: bgColor,
        color: textColor,
        border: 'none',
        padding: '14px 4px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '6px',
        cursor: onSelect ? 'pointer' : 'default',
        outline: selected ? '2px solid #D4A94B' : 'none',
        outlineOffset: '-2px',
      }}
    >
      <div
        style={{
          writingMode: 'vertical-rl',
          fontSize: '10px',
          letterSpacing: '0.26em',
          fontWeight: 700,
          opacity: 0.9,
          marginBottom: '6px',
        }}
      >
        {title}
      </div>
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
                style={{
                  fontSize: '9px',
                  opacity: 0.72,
                  padding: '2px 0',
                  letterSpacing: '0.06em',
                }}
              >
                {entry.kind === 'dusk' ? '暮' : '黎'}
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
                  border: `1px solid ${textColor}88`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '10px',
                  fontWeight: 700,
                  backgroundColor: entry.kind === 'demon-info' ? 'rgba(180,50,45,0.45)' : 'rgba(200,150,60,0.3)',
                }}
              >
                {entry.kind === 'minion-info' ? '爪' : '魔'}
              </div>
            )
          }
          const src = entry.imageDataUrl || entry.imageUrl
          return (
            <div
              key={entry.id}
              title={entry.label}
              style={{
                width: '30px',
                height: '30px',
                borderRadius: '9999px',
                backgroundColor: 'rgba(255,255,255,0.9)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
                border: `1px solid ${textColor}55`,
              }}
            >
              {src ? (
                <img
                  src={src}
                  alt={entry.label}
                  style={{ width: '92%', height: '92%', objectFit: 'contain' }}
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
                    borderLeft: `2px solid ${theme.accentColor}88`,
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
            className="pointer-events-auto absolute top-0.5 right-0.5 hidden items-center gap-0.5 rounded border border-[#9C7A3C]/40 bg-[#FBF8F0]/95 px-1 py-0.5 text-[10px] text-[#282018] shadow-sm group-hover:flex"
          >
            <button
              type="button"
              title="上移"
              onClick={(e) => { e.stopPropagation(); onMoveRole?.(role.id, -1) }}
              className="px-1 hover:text-[#8E3B36]"
            >
              ↑
            </button>
            <button
              type="button"
              title="下移"
              onClick={(e) => { e.stopPropagation(); onMoveRole?.(role.id, 1) }}
              className="px-1 hover:text-[#8E3B36]"
            >
              ↓
            </button>
            <button
              type="button"
              title="放到顶部说明牌"
              onClick={(e) => { e.stopPropagation(); onPromoteToNotice?.(role.id) }}
              className="px-1 hover:text-[#35536B]"
            >
              顶
            </button>
            <button
              type="button"
              title="移出剧本"
              onClick={(e) => { e.stopPropagation(); onRemoveRole?.(role.id) }}
              className="px-1 hover:text-[#8E3B36]"
            >
              ×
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
      {/* Background illustration or procedural pattern */}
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
            objectFit: 'cover',
            opacity: Math.max(0, Math.min(1, design.illustrationOpacity / 100)),
            pointerEvents: 'none',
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
          }}
        />
      ) : null}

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
            selected={interactive && selection?.kind === 'night-strips'}
            onSelect={interactive ? () => onSelect?.({ kind: 'night-strips' }) : undefined}
          />
        </div>
      ) : null}

      {/* Main Sheet Body */}
      <div
        style={{
          position: 'relative',
          zIndex: 2,
          flex: 1,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          padding: `${metrics.headerPadTop}px 22px 14px`,
          border:
            theme.frame === 'double'
              ? `3px double ${theme.borderColor}66`
              : theme.frame === 'single'
                ? `1px solid ${theme.borderColor}55`
                : 'none',
          margin: theme.frame === 'none' ? 0 : '8px',
        }}
      >
        {/* Top-right circular author badge & player count */}
        {design.components.showAuthorBadge && (draft.author || draft.playerCountLabel) ? (
          <div
            style={{
              position: 'absolute',
              top: '14px',
              right: '16px',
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
              maxWidth={dims.widthPx - (design.components.showNightStrips ? 180 : 90)}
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
                    gap: '8px',
                    marginBottom: '4px',
                  }}
                >
                  <span
                    style={{
                      fontSize: `${Math.max(10, metrics.fontSize)}px`,
                      fontWeight: 700,
                      letterSpacing: '0.12em',
                      color: teamColor,
                    }}
                  >
                    {teamLabels[team]}
                  </span>
                  <div style={{ flex: 1, height: '1px', backgroundColor: `${teamColor}44` }} />
                  <span style={{ fontSize: '9px', color: teamColor, opacity: 0.75 }}>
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

      {/* Right Other-Night Strip */}
      {design.components.showNightStrips ? (
        <div style={{ position: 'relative', zIndex: 2, display: 'flex' }}>
          <NightStripColumn
            title={locale === 'en' ? 'OTHER NIGHTS' : '其他 · 夜晚'}
            entries={strips.otherNight}
            bgColor={stripBg}
            textColor={stripText}
            selected={interactive && selection?.kind === 'night-strips'}
            onSelect={interactive ? () => onSelect?.({ kind: 'night-strips' }) : undefined}
          />
        </div>
      ) : null}
    </div>
  )
}
