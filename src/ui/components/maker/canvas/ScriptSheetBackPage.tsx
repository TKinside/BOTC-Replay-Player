import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { buildProceduralPatternCss, getMakerTheme, resolveThemeImageUrl } from '@/lib/maker/themes'
import {
  resolveCanvasDimensions,
  type MakerCustomFontAsset,
  type MakerDraft,
} from '@/lib/maker/types'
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
  const { design } = draft
  const theme = getMakerTheme(design.themeId)
  const dims = resolveCanvasDimensions(design.layout)
  const backBgSrc = design.customImages.backBgUrl || resolveThemeImageUrl(theme)
  const patternCss = backBgSrc
    ? 'none'
    : buildProceduralPatternCss(theme.pattern, theme.accentColor, Boolean(theme.isDark))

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
        backgroundColor: design.paperBgColor || theme.paperBgColor,
        color: theme.inkColor,
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '64px 52px 46px',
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

      {/* Center cover title block */}
      <div
        style={{
          position: 'relative',
          zIndex: 2,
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
              width: '88px',
              height: '88px',
              borderRadius: '9999px',
              border: `2px solid ${theme.accentColor}88`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '34px',
              color: theme.accentColor,
              backgroundColor: theme.isDark ? 'rgba(0,0,0,0.22)' : 'rgba(255,252,244,0.6)',
            }}
          >
            ⧖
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
          }}
        >
          {draft.playerCountLabel ? <span>{draft.playerCountLabel}</span> : null}
          {draft.author ? <span>· {locale === 'en' ? 'By' : '作者'} {draft.author}</span> : null}
        </div>
      </div>

      {/* Bottom player count table + optional QR code */}
      <div
        style={{
          position: 'relative',
          zIndex: 2,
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
                backgroundColor: theme.isDark ? 'rgba(15,15,20,0.68)' : 'rgba(255,252,244,0.88)',
                border: `1px solid ${theme.borderColor}66`,
              }}
            >
              <thead>
                <tr style={{ backgroundColor: `${theme.accentColor}1E`, color: theme.inkColor }}>
                  <th style={{ padding: '6px 4px', border: `1px solid ${theme.borderColor}44` }}>
                    {locale === 'en' ? 'Players' : '人数'}
                  </th>
                  {rows.map((r, i) => (
                    <th key={i} style={{ padding: '6px 4px', border: `1px solid ${theme.borderColor}44` }}>
                      {r.players}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style={{ padding: '5px 4px', fontWeight: 700, color: theme.factionColors.townsfolk, border: `1px solid ${theme.borderColor}33` }}>
                    {locale === 'en' ? 'Town' : '镇民'}
                  </td>
                  {rows.map((r, i) => (
                    <td key={i} style={{ padding: '5px 4px', border: `1px solid ${theme.borderColor}33` }}>{r.townsfolk}</td>
                  ))}
                </tr>
                <tr>
                  <td style={{ padding: '5px 4px', fontWeight: 700, color: theme.factionColors.outsider, border: `1px solid ${theme.borderColor}33` }}>
                    {locale === 'en' ? 'Out' : '外来'}
                  </td>
                  {rows.map((r, i) => (
                    <td key={i} style={{ padding: '5px 4px', border: `1px solid ${theme.borderColor}33` }}>{r.outsiders}</td>
                  ))}
                </tr>
                <tr>
                  <td style={{ padding: '5px 4px', fontWeight: 700, color: theme.factionColors.minion, border: `1px solid ${theme.borderColor}33` }}>
                    {locale === 'en' ? 'Min' : '爪牙'}
                  </td>
                  {rows.map((r, i) => (
                    <td key={i} style={{ padding: '5px 4px', border: `1px solid ${theme.borderColor}33` }}>{r.minions}</td>
                  ))}
                </tr>
                <tr>
                  <td style={{ padding: '5px 4px', fontWeight: 700, color: theme.factionColors.demon, border: `1px solid ${theme.borderColor}33` }}>
                    {locale === 'en' ? 'Dem' : '恶魔'}
                  </td>
                  {rows.map((r, i) => (
                    <td key={i} style={{ padding: '5px 4px', border: `1px solid ${theme.borderColor}33` }}>{r.demons}</td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        ) : null}

        {design.components.showBackQrCode && qrSvg ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
            <div
              style={{
                padding: '6px',
                borderRadius: '4px',
                backgroundColor: '#FBF8F0',
                border: `1px solid ${theme.borderColor}66`,
                lineHeight: 0,
              }}
              dangerouslySetInnerHTML={{ __html: qrSvg }}
            />
            <span style={{ fontSize: '10px', color: theme.mutedColor }}>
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
