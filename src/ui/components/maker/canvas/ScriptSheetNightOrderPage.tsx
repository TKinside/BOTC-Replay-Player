import { computeNightOrderStrips, type NightOrderEntry } from '@/lib/maker/nightOrder'
import { buildProceduralPatternCss, getMakerTheme } from '@/lib/maker/themes'
import { resolveCanvasDimensions, type MakerDraft } from '@/lib/maker/types'
import { IconDemonSeal, IconMinionSeal, IconMoonDusk, IconSunDawn } from '../MakerIcons'
import { SheetFrameOverlay } from './SheetFrameOverlay'

export interface ScriptSheetNightOrderPageProps {
  draft: MakerDraft
  locale?: 'zh-CN' | 'en'
  interactive?: boolean
  sheetRef?: React.Ref<HTMLDivElement>
}

function NightSection({
  title,
  entries,
  accent,
  ink,
  muted,
  isDark,
}: {
  title: string
  entries: NightOrderEntry[]
  accent: string
  ink: string
  muted: string
  isDark: boolean
}) {
  const fontSize = entries.length > 22 ? 9.5 : entries.length > 15 ? 10.5 : 11.2
  return (
    <section style={{ flex: 1, minWidth: 0 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          marginBottom: '8px',
          borderBottom: `1.5px solid ${accent}`,
          paddingBottom: '5px',
        }}
      >
        <h2 style={{ margin: 0, fontSize: '14px', fontWeight: 700, color: accent, letterSpacing: '0.14em' }}>
          {title}
        </h2>
        <span style={{ fontSize: '10px', color: muted, fontVariantNumeric: 'tabular-nums' }}>{entries.length}</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        {entries.map((entry, idx) => {
          const isDivider = entry.kind !== 'role'
          const src = entry.imageDataUrl || entry.imageUrl
          return (
            <div
              key={`${entry.id}-${idx}`}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '8px',
                padding: '4px 6px',
                borderRadius: '2px',
                backgroundColor: isDivider
                  ? (isDark ? 'rgba(255,255,255,0.06)' : `${accent}0E`)
                  : 'transparent',
                borderBottom: `1px solid ${muted}24`,
              }}
            >
              <div
                style={{
                  width: '26px',
                  height: '26px',
                  borderRadius: '9999px',
                  flexShrink: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  border: isDivider ? `1px solid ${accent}66` : 'none',
                  backgroundColor: isDivider ? `${accent}16` : (src ? 'transparent' : '#F5EFE2'),
                  overflow: 'hidden',
                  fontSize: '10px',
                  fontWeight: 700,
                  color: isDivider ? accent : '#282018',
                }}
              >
                {src ? (
                  <img
                    src={src}
                    alt={entry.label}
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'contain',
                      mixBlendMode: isDark ? 'normal' : 'multiply',
                    }}
                  />
                ) : entry.kind === 'dusk' ? (
                  <IconMoonDusk size={13} color={accent} />
                ) : entry.kind === 'dawn' ? (
                  <IconSunDawn size={13} color={accent} />
                ) : entry.kind === 'minion-info' ? (
                  <IconMinionSeal size={13} color={accent} />
                ) : entry.kind === 'demon-info' ? (
                  <IconDemonSeal size={13} color={accent} />
                ) : (
                  entry.label.slice(0, 1)
                )}
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: `${fontSize + 0.6}px`, fontWeight: 700, color: isDivider ? accent : ink }}>
                  {entry.label}
                </div>
                {entry.reminder ? (
                  <div
                    style={{
                      fontSize: `${fontSize - 0.3}px`,
                      color: muted,
                      lineHeight: 1.32,
                      marginTop: '1px',
                      lineBreak: 'strict',
                    }}
                  >
                    {entry.reminder}
                  </div>
                ) : null}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}

/** Optional 3rd A4/multi-format page: Storyteller Full Night-Order Sheet. */
export function ScriptSheetNightOrderPage({
  draft,
  locale = 'zh-CN',
  interactive = false,
  sheetRef,
}: ScriptSheetNightOrderPageProps) {
  const theme = getMakerTheme(draft.design.themeId)
  const dims = resolveCanvasDimensions(draft.design.layout)
  const strips = computeNightOrderStrips(draft.roles, draft.design.nightOrder)
  const patternCss = buildProceduralPatternCss(theme.pattern, theme.accentColor, Boolean(theme.isDark))

  return (
    <div
      ref={sheetRef}
      data-testid="maker-sheet-night-order"
      className="maker-print-page"
      style={{
        position: 'relative',
        width: `${dims.widthPx}px`,
        height: `${dims.heightPx}px`,
        backgroundColor: draft.design.paperBgColor || theme.paperBgColor,
        color: theme.inkColor,
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        padding: '32px 30px 22px',
        fontFamily: '"Songti SC", "Microsoft YaHei", serif',
        boxShadow: interactive ? '0 16px 42px rgba(40,30,18,0.18)' : 'none',
      }}
    >
      {patternCss !== 'none' ? (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            backgroundImage: patternCss,
            opacity: 0.7,
            pointerEvents: 'none',
          }}
        />
      ) : null}

      <SheetFrameOverlay
        frame={theme.frame}
        color={theme.borderColor}
        isDark={Boolean(theme.isDark)}
        inset={12}
      />

      <header
        style={{
          position: 'relative',
          zIndex: 2,
          textAlign: 'center',
          marginBottom: '16px',
          borderBottom: `1px solid ${theme.borderColor}55`,
          paddingBottom: '10px',
        }}
      >
        <div style={{ fontSize: '11px', letterSpacing: '0.2em', color: theme.mutedColor }}>
          {locale === 'en' ? 'STORYTELLER NIGHT ORDER' : '说书人夜间行动顺序表'}
        </div>
        <h1 style={{ margin: '4px 0 0', fontSize: '26px', fontWeight: 700, color: theme.inkColor }}>
          {draft.title || '未命名剧本'}
        </h1>
      </header>

      <div
        style={{
          position: 'relative',
          zIndex: 2,
          flex: 1,
          minHeight: 0,
          display: 'grid',
          gridTemplateColumns: dims.singleColumn ? '1fr' : '1fr 1fr',
          gap: '24px',
          overflow: 'hidden',
        }}
      >
        <NightSection
          title={locale === 'en' ? 'FIRST NIGHT' : '首个夜晚'}
          entries={strips.firstNight}
          accent={theme.accentColor}
          ink={theme.inkColor}
          muted={theme.mutedColor}
          isDark={Boolean(theme.isDark)}
        />
        <NightSection
          title={locale === 'en' ? 'OTHER NIGHTS' : '其他夜晚'}
          entries={strips.otherNight}
          accent={theme.factionColors.townsfolk}
          ink={theme.inkColor}
          muted={theme.mutedColor}
          isDark={Boolean(theme.isDark)}
        />
      </div>

      {draft.design.components.showFooterCredit && draft.design.components.footerCreditText ? (
        <div
          style={{
            position: 'relative',
            zIndex: 2,
            marginTop: '10px',
            textAlign: 'center',
            fontSize: '9px',
            color: theme.mutedColor,
            opacity: 0.7,
          }}
        >
          {draft.design.components.footerCreditText}
        </div>
      ) : null}
    </div>
  )
}
