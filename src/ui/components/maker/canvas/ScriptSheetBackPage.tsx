import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { resolveSheetFrameLayout } from '@/lib/maker/frameLayout'
import {
  buildProceduralPatternCss,
  getMakerTheme,
  hexToRgba,
  resolveBackIllustrationOpacity,
  resolveThemeDefaultOrnament,
  resolveThemeImageUrl,
  scaleInsetForDimensions,
} from '@/lib/maker/themes'
import {
  hydrateMakerDesign,
  resolveCanvasDimensions,
  type MakerCustomFontAsset,
  type MakerDraft,
} from '@/lib/maker/types'
import { IconClocktowerEmblem } from '../MakerIcons'
import { SheetFrameOverlay } from './SheetFrameOverlay'
import { SheetFullFrameLayer } from './SheetFullFrameLayer'
import { TitleWordArtSvg } from './TitleWordArtSvg'

export interface ScriptSheetBackPageProps {
  draft: MakerDraft
  customFonts?: readonly MakerCustomFontAsset[]
  locale?: 'zh-CN' | 'en'
  interactive?: boolean
  onSelect?: () => void
  sheetRef?: React.Ref<HTMLDivElement>
}

export function ScriptSheetBackPage({
  draft,
  customFonts = [],
  locale = 'zh-CN',
  interactive = false,
  onSelect,
  sheetRef,
}: ScriptSheetBackPageProps) {
  const design = hydrateMakerDesign(draft.design)
  const theme = getMakerTheme(design.themeId)
  const dims = resolveCanvasDimensions(design.layout)
  const frameLayout = resolveSheetFrameLayout(design, dims)
  const backBgSrc = design.customImages.backBgUrl || resolveThemeImageUrl(theme)
  const isCustomBackBg = Boolean(design.customImages.backBgUrl)
  const paperBg = design.paperBgColor || theme.paperBgColor
  const baseBackInset = scaleInsetForDimensions(theme.frontContentInset, dims.widthPx, dims.heightPx)
  const mScale = Math.max(0.6, Math.min(1.3, design.veilMarginScale ?? 1))
  const backInset = {
    top: Math.round(baseBackInset.top * mScale),
    right: Math.round(baseBackInset.right * mScale),
    bottom: Math.round(baseBackInset.bottom * mScale),
    left: Math.round(baseBackInset.left * mScale),
  }
  const backBgOpacity = resolveBackIllustrationOpacity(theme, design.illustrationOpacity, isCustomBackBg)
  const effectivePattern = design.patternId && design.patternId !== 'auto' ? design.patternId : theme.pattern
  const patternCss =
    effectivePattern === 'none'
      ? 'none'
      : buildProceduralPatternCss(effectivePattern, theme.accentColor, Boolean(theme.isDark))

  const qrTargetUrl = (() => {
    if (!design.components.showBackQrCode) return ''
    if (design.components.backQrMode === 'custom') {
      return design.components.backQrCustomUrl.trim()
    }
    if (draft.publishedSlug && typeof window !== 'undefined') {
      return `${window.location.origin}/maker/s/${draft.publishedSlug}`
    }
    return draft.almanacUrl.trim()
  })()

  const [qrSvg, setQrSvg] = useState('')
  useEffect(() => {
    let cancelled = false
    if (!qrTargetUrl) {
      setQrSvg('')
      return
    }
    void QRCode.toString(qrTargetUrl, {
      type: 'svg',
      margin: 1,
      width: 112,
      color: {
        dark: '#282018',
        light: '#FBF8F0',
      },
    })
      .then((svg) => {
        if (!cancelled) setQrSvg(svg)
      })
      .catch(() => {
        if (!cancelled) setQrSvg('')
      })
    return () => {
      cancelled = true
    }
  }, [qrTargetUrl])

  const rows = design.components.backPlayerTableRows ?? []

  return (
    <div
      ref={sheetRef}
      data-testid="maker-sheet-back"
      className="maker-print-page"
      onClick={interactive ? onSelect : undefined}
      style={{
        position: 'relative',
        width: `${dims.widthPx}px`,
        height: `${dims.heightPx}px`,
        backgroundColor: paperBg,
        color: theme.inkColor,
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: `${Math.max(56, backInset.top + 12)}px ${Math.max(48, backInset.right + 12)}px ${Math.max(52, backInset.bottom + 14)}px ${Math.max(48, backInset.left + 12)}px`,
        fontFamily: '"Songti SC", "Microsoft YaHei", serif',
        boxShadow: interactive ? '0 16px 42px rgba(40,30,18,0.18)' : 'none',
      }}
    >
      {backBgSrc ? (
        <img
          src={backBgSrc}
          alt=""
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: isCustomBackBg ? 'cover' : theme.imageFit,
            opacity: backBgOpacity,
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

      {design.ornament.applyToBack
        ? (() => {
            if (frameLayout.effective.kind === 'frame') {
              return (
                <SheetFullFrameLayer
                  frameId={frameLayout.effective.frameId}
                  imageUrl={frameLayout.effective.url}
                  thickness={frameLayout.effective.thickness}
                  opacity={frameLayout.effective.opacity}
                  sheetWidthPx={dims.widthPx}
                  sheetHeightPx={dims.heightPx}
                  baseSafeInset={frameLayout.effective.baseSafeInset}
                  zIndex={6}
                />
              )
            }
            if (frameLayout.effective.kind === 'none') {
              return null
            }
            const defOrn = resolveThemeDefaultOrnament(theme, Boolean(backBgSrc))
            const cornerId = design.ornament.cornerId === 'auto' ? defOrn.cornerId : design.ornament.cornerId
            const borderLine = design.ornament.borderLine === 'auto' ? defOrn.borderLine : design.ornament.borderLine
            const ornOpacity =
              design.ornament.cornerId === 'auto' &&
              design.ornament.borderLine === 'auto' &&
              (design.ornament.opacity === 72 || design.ornament.opacity === 96)
                ? defOrn.defaultOpacity / 100
                : design.ornament.opacity / 100
            return (
              <SheetFrameOverlay
                cornerId={cornerId}
                borderLine={borderLine}
                cornerSize={design.ornament.size}
                artSize={design.ornament.artSize}
                sheetWidthPx={dims.widthPx}
                customCornerUrl={design.ornament.customCornerUrl}
                customOverlayUrl={design.ornament.customOverlayUrl}
                opacity={ornOpacity}
                color={design.ornament.color || theme.borderColor}
                isDark={Boolean(theme.isDark)}
                inset={design.ornament.inset}
                artInset={design.ornament.artInset}
                zIndex={6}
              />
            )
          })()
        : null}

      {/* Center cover title block */}
      <div
        style={{
          position: 'relative',
          zIndex: 7,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          gap: '18px',
          marginTop: '60px',
          width: '100%',
        }}
      >
        {draft.logoUrl ? (
          <img
            src={draft.logoUrl}
            alt=""
            style={{ width: '132px', height: '132px', objectFit: 'contain' }}
          />
        ) : (
          <div
            style={{
              padding: '6px',
              borderRadius: '9999px',
              backgroundColor: theme.isDark ? 'rgba(0,0,0,0.2)' : 'rgba(255,252,244,0.52)',
            }}
          >
            <IconClocktowerEmblem size={96} color={theme.accentColor} />
          </div>
        )}

        {design.titleArt.target === 'back' || design.titleArt.target === 'both' ? (
          <TitleWordArtSvg
            title={draft.title}
            subtitle={draft.subtitle}
            config={{ ...design.titleArt, align: 'center' }}
            customFonts={customFonts}
            maxWidth={dims.widthPx - 120}
            inkFallback={theme.inkColor}
            accentFallback={theme.accentColor}
          />
        ) : (
          <h1 style={{ fontSize: '46px', fontWeight: 700, margin: 0, color: theme.inkColor }}>
            {draft.title || '未命名剧本'}
          </h1>
        )}

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            fontSize: '13px',
            letterSpacing: '0.14em',
            color: theme.mutedColor,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {draft.playerCountLabel ? <span>{draft.playerCountLabel}</span> : null}
          {draft.version?.trim() ? <span style={{ color: theme.accentColor, fontWeight: 700 }}>· {draft.version.trim()}</span> : null}
          {draft.author ? <span>· {locale === 'en' ? 'By' : '作者'} {draft.author}</span> : null}
        </div>
      </div>

      {/* Bottom player count table + optional QR code */}
      <div
        style={{
          position: 'relative',
          zIndex: 7,
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '18px',
        }}
      >
        {rows.length > 0 ? (
          <div style={{ width: '100%', maxWidth: '580px' }}>
            <div
              style={{
                textAlign: 'center',
                fontSize: '11px',
                letterSpacing: '0.18em',
                color: theme.mutedColor,
                marginBottom: '8px',
              }}
            >
              {locale === 'en' ? 'PLAYER COUNT TABLE' : '人数阵营配置表'}
            </div>
            <table
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                fontSize: '12px',
                textAlign: 'center',
                fontVariantNumeric: 'tabular-nums',
                backgroundColor: hexToRgba(paperBg, theme.isDark ? 0.80 : 0.90),
                borderTop: `1.5px solid ${theme.borderColor}88`,
                borderBottom: `1.5px solid ${theme.borderColor}88`,
              }}
            >
              <thead>
                <tr style={{ color: theme.inkColor, borderBottom: `1px solid ${theme.borderColor}66` }}>
                  <th style={{ padding: '7px 6px', textAlign: 'left', fontWeight: 600, fontSize: '11px', letterSpacing: '0.08em', color: theme.mutedColor }}>
                    {locale === 'en' ? 'Players' : '人数'}
                  </th>
                  {rows.map((r, i) => (
                    <th key={i} style={{ padding: '7px 4px', fontWeight: 700 }}>
                      {r.players}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr style={{ borderBottom: `1px solid ${theme.borderColor}24` }}>
                  <td style={{ padding: '6px 6px', textAlign: 'left', fontWeight: 600, color: theme.factionColors.townsfolk }}>
                    {locale === 'en' ? 'Town' : '镇民'}
                  </td>
                  {rows.map((r, i) => (
                    <td key={i} style={{ padding: '6px 4px' }}>{r.townsfolk}</td>
                  ))}
                </tr>
                <tr style={{ borderBottom: `1px solid ${theme.borderColor}24` }}>
                  <td style={{ padding: '6px 6px', textAlign: 'left', fontWeight: 600, color: theme.factionColors.outsider }}>
                    {locale === 'en' ? 'Out' : '外来'}
                  </td>
                  {rows.map((r, i) => (
                    <td key={i} style={{ padding: '6px 4px' }}>{r.outsiders}</td>
                  ))}
                </tr>
                <tr style={{ borderBottom: `1px solid ${theme.borderColor}24` }}>
                  <td style={{ padding: '6px 6px', textAlign: 'left', fontWeight: 600, color: theme.factionColors.minion }}>
                    {locale === 'en' ? 'Min' : '爪牙'}
                  </td>
                  {rows.map((r, i) => (
                    <td key={i} style={{ padding: '6px 4px' }}>{r.minions}</td>
                  ))}
                </tr>
                <tr>
                  <td style={{ padding: '6px 6px', textAlign: 'left', fontWeight: 600, color: theme.factionColors.demon }}>
                    {locale === 'en' ? 'Dem' : '恶魔'}
                  </td>
                  {rows.map((r, i) => (
                    <td key={i} style={{ padding: '6px 4px' }}>{r.demons}</td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        ) : null}

        {design.components.showBackQrCode && qrSvg ? (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '7px',
              padding: '10px 12px 9px',
              borderRadius: '4px',
              backgroundColor: theme.isDark ? 'rgba(15,15,20,0.48)' : 'rgba(255,252,244,0.82)',
              border: `1px solid ${theme.borderColor}55`,
              outline: `1px solid ${theme.borderColor}26`,
              outlineOffset: '-4px',
            }}
          >
            <div
              style={{
                padding: '4px',
                borderRadius: '2px',
                backgroundColor: '#FBF8F0',
                lineHeight: 0,
              }}
              dangerouslySetInnerHTML={{ __html: qrSvg }}
            />
            <span style={{ fontSize: '9.5px', letterSpacing: '0.1em', color: theme.mutedColor }}>
              {design.components.backQrLabel || (locale === 'en' ? 'Scan for script details' : '扫码查看剧本详情')}
            </span>
          </div>
        ) : null}

        {design.components.showFooterCredit && design.components.footerCreditText ? (
          <div style={{ fontSize: '9.5px', color: theme.mutedColor, opacity: 0.72, letterSpacing: '0.08em' }}>
            {design.components.footerCreditText}
          </div>
        ) : null}
      </div>
    </div>
  )
}
