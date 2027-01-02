import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  CUSTOM_SCRIPT_AUTHOR_META_KEY,
  readMatchCustomScriptAuthor,
  type Match,
} from '@/domain'
import { localizeScriptAuthor } from '@/lib/roleLocalization'
import { useCustomAwards } from '@/ui/hooks/useCustomAwards'
import { useLocale } from '@/ui/hooks/useLocale'
import { MatchAwardsHonorRoll } from './MatchAwardsHonorRoll'
import {
  buildExportDocument,
  type ExportInlineRun,
} from '@/lib/exportLayout'
import {
  DEFAULT_LONG_IMAGE_STYLE,
  EXPORT_SCALE_OPTIONS,
  EXPORT_WIDTH_OPTIONS,
  formatExportStyleSummary,
  MAX_SCRIPT_AUTHOR_LENGTH,
  MAX_STORYTELLER_NAME_LENGTH,
  MAX_WATERMARK_TEXT_LENGTH,
  normalizeLongImageStyle,
  normalizeScriptAuthor,
  resolveWatermarkText,
  type ExportPalette,
  type ExportScale,
  type ExportTheme,
  type ExportWidth,
  type LongImageStyleConfig,
  type WatermarkMode,
} from '@/lib/exportStyle'
import {
  ensureSignatureFontsLoaded,
  SIGNATURE_FONT_STACK,
} from '@/adapters/export/signatureFont'
import { warmExportLogoCache } from '@/adapters/export'
import { RoleIcon } from './RoleIcon'
import { ShroudBadge } from './ShroudBadge'

export interface ExportResultInfo {
  url: string
  filename: string
  sizeBytes: number
  failedRoleNames?: string[]
  logoFailed?: boolean
}

interface ExportPanelProps {
  match: Match
  busy: boolean
  progressLabel?: string | null
  errorMessage?: string | null
  lastExport?: ExportResultInfo | null
  style?: LongImageStyleConfig
  hasOverrides?: boolean
  onChangeStyle?: (patch: Partial<LongImageStyleConfig>) => void
  onChangeScriptAuthor?: (author: string) => void | Promise<unknown>
  onResetOverrides?: () => void
  onExportPng: () => void
  onCancelExport?: () => void
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

/**
 * WYSIWYG Long-Image Export panel:
 * Renders an exact visual preview matching the exported Canvas 2D PNG:
 * 1. Dark grimoire round table with circular parchment role discs + script logo (fallback: script name)
 * 2. Alternating white (Setup/Day) & soft gray (#f2f2f2 Night) phase bands with clean editorial events
 * 3. Inline role icons, dynamic alignment colors, and synced event-attached images
 */
export function ExportPanel({
  match,
  busy,
  progressLabel,
  errorMessage,
  lastExport,
  style,
  hasOverrides = false,
  onChangeStyle,
  onChangeScriptAuthor,
  onResetOverrides,
  onExportPng,
  onCancelExport,
}: ExportPanelProps) {
  const { locale, t } = useLocale('export')
  const { awards: customAwards } = useCustomAwards()
  const effectiveStyle = useMemo(
    () => normalizeLongImageStyle(style ?? DEFAULT_LONG_IMAGE_STYLE),
    [style],
  )
  const persistedCustomAuthor = readMatchCustomScriptAuthor(match)
  const detectedScriptAuthor = localizeScriptAuthor(match.script, locale) ?? ''
  const matchScriptKey = `${match.id}:${match.script.id}`
  const [authorSyncState, setAuthorSyncState] = useState({
    key: matchScriptKey,
    persisted: persistedCustomAuthor,
  })
  const [authorDraft, setAuthorDraft] = useState(persistedCustomAuthor)
  if (authorSyncState.key !== matchScriptKey) {
    setAuthorSyncState({ key: matchScriptKey, persisted: persistedCustomAuthor })
    setAuthorDraft(persistedCustomAuthor)
  } else if (authorSyncState.persisted !== persistedCustomAuthor) {
    const wasSyncedToPrevious =
      normalizeScriptAuthor(authorDraft) === authorSyncState.persisted
    setAuthorSyncState({ key: matchScriptKey, persisted: persistedCustomAuthor })
    if (wasSyncedToPrevious) {
      setAuthorDraft(persistedCustomAuthor)
    }
  }

  const authorSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    return () => {
      if (authorSaveTimerRef.current !== null) {
        clearTimeout(authorSaveTimerRef.current)
      }
    }
  }, [])

  function flushAuthorSave(draftOverride?: string) {
    if (authorSaveTimerRef.current !== null) {
      clearTimeout(authorSaveTimerRef.current)
      authorSaveTimerRef.current = null
    }
    if (!onChangeScriptAuthor) return
    const nextAuthor = normalizeScriptAuthor(
      draftOverride !== undefined ? draftOverride : authorDraft,
    )
    if (nextAuthor !== persistedCustomAuthor) {
      void onChangeScriptAuthor(nextAuthor)
    }
  }

  const previewMatch = useMemo(() => {
    const normalized = normalizeScriptAuthor(authorDraft)
    if (normalized === persistedCustomAuthor) return match
    const nextMeta = { ...(match.meta ?? {}) }
    if (normalized) {
      nextMeta[CUSTOM_SCRIPT_AUTHOR_META_KEY] = normalized
    } else {
      delete nextMeta[CUSTOM_SCRIPT_AUTHOR_META_KEY]
    }
    return {
      ...match,
      meta: Object.keys(nextMeta).length > 0 ? nextMeta : undefined,
    }
  }, [match, authorDraft, persistedCustomAuthor])

  const doc = useMemo(
    () => buildExportDocument(previewMatch, effectiveStyle, locale, customAwards),
    [previewMatch, effectiveStyle, locale, customAwards],
  )
  const [logoFailedUrl, setLogoFailedUrl] = useState<string | null>(null)
  const [, setFontReadyTick] = useState(0)
  const [mobileStyleOpen, setMobileStyleOpen] = useState(false)
  const previewFrameRef = useRef<HTMLDivElement | null>(null)
  const [previewWidth, setPreviewWidth] = useState<number>(
    effectiveStyle.exportWidth,
  )
  const showLogoImage = Boolean(doc.logoUrl && logoFailedUrl !== doc.logoUrl)

  useEffect(() => {
    const el = previewFrameRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const measure = () => {
      if (el.clientWidth > 0) setPreviewWidth(el.clientWidth)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const clean = effectiveStyle.storytellerName.trim()
    if (!clean) return
    let cancelled = false
    void ensureSignatureFontsLoaded(clean).then((loaded) => {
      if (!cancelled && loaded) {
        setFontReadyTick((n) => n + 1)
      }
    })
    return () => {
      cancelled = true
    }
  }, [effectiveStyle.storytellerName])

  useEffect(() => {
    warmExportLogoCache(doc.logoUrl)
  }, [doc.logoUrl])

  const totalImages = useMemo(
    () =>
      doc.phases.reduce(
        (sum, p) => sum + p.events.reduce((s, e) => s + e.images.length, 0),
        0,
      ),
    [doc],
  )

  const seatCount = doc.seats.length
  const storytellerName = effectiveStyle.storytellerName.trim()
  const hasSignature = storytellerName.length > 0
  const hasFooter =
    effectiveStyle.watermarkMode === 'footer' ||
    effectiveStyle.watermarkMode === 'both'
  const hasTiled =
    effectiveStyle.watermarkMode === 'tiled' ||
    effectiveStyle.watermarkMode === 'both'
  const watermarkLabel = resolveWatermarkText(
    effectiveStyle.watermarkText,
    locale,
  )
  const tiledWatermarkDataUrl = useMemo(() => {
    if (!hasTiled) return undefined
    const estTextW = Math.max(120, watermarkLabel.length * 16)
    const stepX = Math.max(260, estTextW + 100)
    const stepY = 170
    const tileW = stepX * 2
    const tileH = stepY * 2
    const safeText = watermarkLabel
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
    const positions = [
      [stepX * 0.5, stepY * 0.5],
      [stepX * 1.5, stepY * 0.5],
      [stepX * 1.0, stepY * 1.5],
      [0, stepY * 1.5],
      [tileW, stepY * 1.5],
    ]
    const texts = positions
      .map(
        ([x, y]) =>
          `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="middle" transform="rotate(-24 ${x} ${y})" fill="${doc.palette.tiledWatermark}" font-size="15" font-weight="500" font-family="PingFang SC, Microsoft YaHei, sans-serif">${safeText}</text>`,
      )
      .join('')
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${tileW}" height="${tileH}" viewBox="0 0 ${tileW} ${tileH}">${texts}</svg>`
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
  }, [hasTiled, watermarkLabel, doc.palette.tiledWatermark])
  const radiusPct = seatCount <= 6 ? 35 : seatCount <= 12 ? 38.5 : 41
  const centerTopPct = hasSignature && seatCount >= 13 ? 45 : 48
  const discScale = effectiveStyle.exportWidth / 720
  const discSize = Math.round(
    (seatCount <= 12 ? 56 : seatCount <= 15 ? 48 : 42) * discScale,
  )
  const previewScale = Math.min(1, previewWidth / effectiveStyle.exportWidth)
  const previewDiscSize =
    previewScale < 0.99
      ? Math.max(32, Math.round(discSize * Math.max(0.6, previewScale)))
      : discSize
  const previewRadiusPct =
    previewScale < 0.78 && seatCount > 6 ? radiusPct - 3 : radiusPct
  const previewMinHeight =
    seatCount === 0
      ? previewScale < 0.78
        ? 170
        : 200
      : Math.round(340 * Math.max(0.84, previewScale))

  const bandPadClass =
    effectiveStyle.logDensity === 'compact'
      ? 'px-5 py-4'
      : effectiveStyle.logDensity === 'relaxed'
        ? 'px-7 py-7'
        : 'px-6 py-6'
  const bandTitleClass =
    effectiveStyle.logDensity === 'compact'
      ? 'text-xl font-normal leading-tight'
      : effectiveStyle.logDensity === 'relaxed'
        ? 'text-[26px] font-normal leading-tight'
        : 'text-2xl font-normal leading-tight'
  const listGapClass =
    effectiveStyle.logDensity === 'compact'
      ? 'flex flex-col gap-2'
      : effectiveStyle.logDensity === 'relaxed'
        ? 'flex flex-col gap-4'
        : 'flex flex-col gap-3.5'
  const itemTextClass =
    effectiveStyle.logDensity === 'compact'
      ? 'text-[13px] leading-[1.6] sm:text-sm'
      : effectiveStyle.logDensity === 'relaxed'
        ? 'text-base leading-[1.85] sm:text-[17px]'
        : 'text-[15px] leading-[1.7] sm:text-base'
  const inlineIconSize =
    effectiveStyle.logDensity === 'compact'
      ? 16
      : effectiveStyle.logDensity === 'relaxed'
        ? 20
        : 18

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-lg border border-[var(--line)] bg-[var(--bg-panel)] px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-medium text-[var(--ink)]">
              {t('header.title')}
            </h3>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              {t('header.summary', {
                script: doc.scriptName,
                seats: seatCount,
                events: match.events.length,
              })}
              {totalImages > 0
                ? t('header.attachments', { count: totalImages })
                : ''}
              {' · '}
              {formatExportStyleSummary(effectiveStyle, locale)}
              {storytellerName
                ? t('header.storyteller', { name: storytellerName })
                : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onChangeStyle && (
              <button
                type="button"
                data-testid="mobile-export-style-toggle"
                aria-expanded={mobileStyleOpen}
                onClick={() => setMobileStyleOpen((v) => !v)}
                className="btn-secondary min-h-10 shrink-0 px-2.5 py-1.5 text-xs font-medium md:hidden touch-manipulation"
              >
                {mobileStyleOpen
                  ? `${t('actions.hideStyleSettings')} ▴`
                  : `${t('actions.styleSettings')} ▾`}
              </button>
            )}
            {busy && onCancelExport && (
              <button
                type="button"
                onClick={onCancelExport}
                className="btn-secondary min-h-10 shrink-0 px-3 py-1.5 text-xs font-medium sm:min-h-11 sm:py-2 touch-manipulation"
              >
                {t('actions.cancel')}
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                flushAuthorSave()
                onExportPng()
              }}
              className="min-h-10 shrink-0 rounded-md bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-white sm:min-h-11 sm:px-4 sm:py-2 sm:text-sm touch-manipulation disabled:opacity-60"
            >
              {busy
                ? progressLabel || t('actions.exportingFallback')
                : t('actions.exportPng')}
            </button>
          </div>
        </div>

        {onChangeStyle && (
          <div
            data-testid="export-match-style-bar"
            className={
              mobileStyleOpen
                ? 'flex flex-col gap-2 border-t border-[var(--line)]/70 pt-2.5'
                : 'hidden md:flex md:flex-col md:gap-2 md:border-t md:border-[var(--line)]/70 md:pt-2.5'
            }
          >
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="flex items-center gap-1.5 text-[var(--ink-muted)]">
                <span className="shrink-0">{t('controls.storytellerLabel')}</span>
                <input
                  type="text"
                  data-testid="export-storyteller-input"
                  maxLength={MAX_STORYTELLER_NAME_LENGTH}
                  placeholder={t('controls.storytellerPlaceholder')}
                  value={effectiveStyle.storytellerName}
                  onChange={(e) =>
                    onChangeStyle({
                      storytellerName: e.target.value.slice(
                        0,
                        MAX_STORYTELLER_NAME_LENGTH,
                      ),
                    })
                  }
                  className="min-h-8 w-44 rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
                />
              </label>

              <label className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 select-none text-[var(--ink-muted)]">
                <input
                  type="checkbox"
                  data-testid="export-show-author-toggle"
                  checked={effectiveStyle.showScriptAuthor}
                  onChange={(e) =>
                    onChangeStyle({ showScriptAuthor: e.target.checked })
                  }
                  className="size-3.5 shrink-0 accent-[var(--accent)]"
                />
                <span>{t('controls.showAuthorLabel')}</span>
              </label>

              {effectiveStyle.showScriptAuthor && onChangeScriptAuthor && (
                <label className="flex items-center gap-1.5 text-[var(--ink-muted)]">
                  <span className="shrink-0">{t('controls.authorLabel')}</span>
                  <input
                    type="text"
                    data-testid="export-script-author-input"
                    maxLength={MAX_SCRIPT_AUTHOR_LENGTH}
                    placeholder={
                      detectedScriptAuthor
                        ? t('controls.authorPlaceholderFromScript', {
                            author: detectedScriptAuthor,
                          })
                        : t('controls.authorPlaceholderFallback')
                    }
                    value={authorDraft}
                    onChange={(e) => {
                      const next = e.target.value.slice(
                        0,
                        MAX_SCRIPT_AUTHOR_LENGTH,
                      )
                      setAuthorDraft(next)
                      if (authorSaveTimerRef.current !== null) {
                        clearTimeout(authorSaveTimerRef.current)
                      }
                      authorSaveTimerRef.current = setTimeout(() => {
                        authorSaveTimerRef.current = null
                        void onChangeScriptAuthor(normalizeScriptAuthor(next))
                      }, 220)
                    }}
                    onBlur={(e) => flushAuthorSave(e.target.value)}
                    className="min-h-8 w-44 rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
                  />
                </label>
              )}

              <label className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 select-none text-[var(--ink-muted)]">
                <input
                  type="checkbox"
                  data-testid="export-show-demon-bluffs-toggle"
                  checked={effectiveStyle.showDemonBluffs}
                  onChange={(e) =>
                    onChangeStyle({ showDemonBluffs: e.target.checked })
                  }
                  className="size-3.5 shrink-0 accent-[var(--accent)]"
                />
                <span>{t('controls.showDemonBluffsLabel')}</span>
              </label>

              <label className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 select-none text-[var(--ink-muted)]">
                <input
                  type="checkbox"
                  data-testid="export-show-match-awards-toggle"
                  checked={effectiveStyle.showMatchAwards}
                  onChange={(e) =>
                    onChangeStyle({ showMatchAwards: e.target.checked })
                  }
                  className="size-3.5 shrink-0 accent-[var(--accent)]"
                />
                <span>{t('controls.showMatchAwardsLabel')}</span>
              </label>

              <label className="flex items-center gap-1 text-[var(--ink-muted)]">
                <span>{t('controls.widthLabel')}</span>
                <select
                  aria-label={t('controls.widthAria')}
                  data-testid="export-width-select"
                  value={effectiveStyle.exportWidth}
                  onChange={(e) =>
                    onChangeStyle({
                      exportWidth: Number(e.target.value) as ExportWidth,
                    })
                  }
                  className="min-h-8 rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1 text-xs text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
                >
                  {EXPORT_WIDTH_OPTIONS.map((w) => (
                    <option key={w} value={w}>
                      {w}px
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-1 text-[var(--ink-muted)]">
                <span>{t('controls.scaleLabel')}</span>
                <select
                  aria-label={t('controls.scaleAria')}
                  data-testid="export-scale-select"
                  value={effectiveStyle.exportScale}
                  onChange={(e) =>
                    onChangeStyle({
                      exportScale: Number(e.target.value) as ExportScale,
                    })
                  }
                  className="min-h-8 rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1 text-xs text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
                >
                  {EXPORT_SCALE_OPTIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}x
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-1 text-[var(--ink-muted)]">
                <span>{t('controls.themeLabel')}</span>
                <select
                  aria-label={t('controls.themeAria')}
                  data-testid="export-theme-select"
                  value={effectiveStyle.exportTheme}
                  onChange={(e) =>
                    onChangeStyle({
                      exportTheme: e.target.value as ExportTheme,
                    })
                  }
                  className="min-h-8 rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1 text-xs text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
                >
                  <option value="classic">{t('controls.themeClassic')}</option>
                  <option value="parchment">{t('controls.themeParchment')}</option>
                </select>
              </label>

              <label className="flex items-center gap-1 text-[var(--ink-muted)]">
                <span>{t('controls.watermarkLabel')}</span>
                <select
                  aria-label={t('controls.watermarkAria')}
                  data-testid="export-watermark-select"
                  value={effectiveStyle.watermarkMode}
                  onChange={(e) =>
                    onChangeStyle({
                      watermarkMode: e.target.value as WatermarkMode,
                    })
                  }
                  className="min-h-8 rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1 text-xs text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
                >
                  <option value="none">{t('controls.watermarkNone')}</option>
                  <option value="footer">{t('controls.watermarkFooter')}</option>
                  <option value="tiled">{t('controls.watermarkTiled')}</option>
                  <option value="both">{t('controls.watermarkBoth')}</option>
                </select>
              </label>

              {effectiveStyle.watermarkMode !== 'none' && (
                <input
                  type="text"
                  aria-label={t('controls.watermarkTextAria')}
                  data-testid="export-watermark-input"
                  maxLength={MAX_WATERMARK_TEXT_LENGTH}
                  placeholder={resolveWatermarkText('', locale)}
                  value={effectiveStyle.watermarkText}
                  onChange={(e) =>
                    onChangeStyle({
                      watermarkText: e.target.value.slice(
                        0,
                        MAX_WATERMARK_TEXT_LENGTH,
                      ),
                    })
                  }
                  className="min-h-8 w-44 rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
                />
              )}

              <div className="ml-auto flex items-center gap-2">
                {hasOverrides && onResetOverrides && (
                  <button
                    type="button"
                    data-testid="export-reset-overrides-btn"
                    onClick={onResetOverrides}
                    className="btn-ghost min-h-8 px-2 py-1 text-xs text-[var(--accent-soft)]"
                  >
                    {t('actions.resetDefaults')}
                  </button>
                )}
                <Link
                  to="/settings#export-style"
                  className="text-xs font-medium text-[var(--crystal)] underline-offset-2 hover:underline"
                >
                  {t('actions.globalSettings')}
                </Link>
              </div>
            </div>
          </div>
        )}

        {errorMessage && (
          <p
            role="alert"
            className="rounded border border-[var(--danger)]/40 bg-[var(--danger)]/10 px-3 py-2 text-xs text-[var(--danger)]"
          >
            {errorMessage}
          </p>
        )}

        {!busy && lastExport && (
          <div className="flex flex-col gap-2 rounded border border-[var(--brass)]/35 bg-[var(--bg-deep)]/60 px-3 py-2 text-xs text-[var(--ink-muted)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {t('result.readyPrefix', {
                  size: formatBytes(lastExport.sizeBytes),
                })}
              </span>
              <a
                href={lastExport.url}
                download={lastExport.filename}
                className="font-medium text-[var(--accent)] underline underline-offset-2 hover:opacity-85"
              >
                {t('actions.manualSave')}
              </a>
            </div>
            {((lastExport.failedRoleNames?.length ?? 0) > 0 ||
              lastExport.logoFailed) && (() => {
              const failedNames = lastExport.failedRoleNames ?? []
              const previewNames =
                failedNames.slice(0, 6).join(locale === 'en' ? ', ' : '、') +
                (failedNames.length > 6 ? '…' : '')
              const warningText =
                lastExport.logoFailed && failedNames.length > 0
                  ? t('result.missingIconsAndLogoWarning', {
                      count: failedNames.length,
                      names: previewNames,
                    })
                  : lastExport.logoFailed
                    ? t('result.missingLogoWarning')
                    : t('result.missingIconsWarning', {
                        count: failedNames.length,
                        names: previewNames,
                      })
              return (
                <div
                  data-testid="export-missing-icons-notice"
                  className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--brass)]/25 pt-1.5 text-[11px] text-[var(--accent-soft)]"
                >
                  <span className="min-w-0 flex-1">{warningText}</span>
                  <button
                    type="button"
                    data-testid="export-retry-missing-btn"
                    onClick={() => {
                      flushAuthorSave()
                      onExportPng()
                    }}
                    className="btn-secondary min-h-7 shrink-0 border-[var(--brass)]/70 px-2.5 py-0.5 text-[11px] font-medium text-[var(--accent)]"
                  >
                    {t('actions.retryMissing')}
                  </button>
                </div>
              )
            })()}
          </div>
        )}
      </div>

      {/* Live preview frame matching exported Canvas 2D proportions & theme */}
      <div
        ref={previewFrameRef}
        data-testid="export-preview-frame"
        className="mx-auto w-full overflow-hidden rounded-lg border border-[var(--line)] shadow-lg transition-[max-width] duration-200"
        style={{ maxWidth: `${effectiveStyle.exportWidth}px` }}
      >
        {/* Top Round Table Header */}
        <section
          aria-label={t('preview.tableAria')}
          className="relative w-full overflow-hidden select-none"
          style={{
            background: `radial-gradient(circle at 50% ${centerTopPct}%, ${doc.palette.tableBgInner}, ${doc.palette.tableBgOuter})`,
            aspectRatio: seatCount === 0 ? '3 / 1' : seatCount <= 12 ? '4 / 3' : '12 / 10',
            minHeight: previewMinHeight,
          }}
        >
          {/* Center Script Logo or Script Name Fallback + Optional Centered Author (`by XXX`) */}
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-12">
            {(() => {
              const displayScriptAuthor =
                effectiveStyle.showScriptAuthor && doc.scriptAuthor?.trim()
                  ? doc.scriptAuthor.trim()
                  : ''
              return (
                <>
                  {showLogoImage && doc.logoUrl ? (
                    <img
                      src={doc.logoUrl}
                      alt={doc.scriptName}
                      referrerPolicy="no-referrer"
                      onError={() => setLogoFailedUrl(doc.logoUrl ?? null)}
                      className={`${
                        displayScriptAuthor
                          ? 'max-h-[29%] max-w-[36%]'
                          : 'max-h-[34%] max-w-[38%]'
                      } object-contain drop-shadow-[0_3px_10px_rgba(0,0,0,0.55)]`}
                    />
                  ) : (
                    <div
                      className="max-w-[36%] text-center text-xl font-bold leading-snug tracking-wide sm:text-2xl"
                      style={{
                        color: doc.palette.tableLogoFallback,
                        textShadow: '0 2px 10px rgba(0,0,0,0.65)',
                      }}
                    >
                      {doc.scriptName}
                    </div>
                  )}
                  {displayScriptAuthor && (
                    <p
                      data-testid="export-script-author"
                      className="mt-1.5 max-w-[38%] truncate text-center text-xs font-medium italic tracking-wide"
                      style={{
                        color: doc.palette.signatureLabel,
                        textShadow: '0 1px 6px rgba(0, 0, 0, 0.72)',
                      }}
                    >
                      by {displayScriptAuthor}
                    </p>
                  )}
                </>
              )
            })()}
          </div>

          {/* Circular Player Tokens */}
          {doc.seats.map((seat) => {
            const leftPct = 50 + previewRadiusPct * Math.cos(seat.angle)
            const topPct = centerTopPct + previewRadiusPct * Math.sin(seat.angle)
            const tokenWidth =
              previewScale < 0.78
                ? seatCount <= 12
                  ? '4.35rem'
                  : '3.65rem'
                : seatCount <= 12
                  ? '5.5rem'
                  : '4.5rem'
            return (
              <div
                key={seat.playerId}
                className="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-0.5 sm:gap-1"
                style={{
                  left: `${leftPct}%`,
                  top: `${topPct}%`,
                  width: tokenWidth,
                }}
              >
                <div className="rounded-full drop-shadow-[0_4px_8px_rgba(0,0,0,0.5)]">
                  <RoleIcon
                    role={seat.role}
                    badgeRole={seat.overrideRole}
                    size={previewDiscSize}
                    seatLabel={seat.role ? undefined : seat.seatIndex + 1}
                  />
                </div>
                <span
                  className="w-full truncate text-center text-xs font-medium sm:text-sm"
                  style={{
                    color: doc.palette.tableNameText,
                    textShadow: '0 1px 4px rgba(0,0,0,0.7)',
                  }}
                >
                  {seat.name}
                </span>
              </div>
            )
          })}

          {hasSignature && (
            <div
              data-testid="export-storyteller-signature"
              className="pointer-events-none absolute right-5 bottom-3 flex max-w-[42%] flex-col items-end text-right"
            >
              <span
                className="text-[10px] font-medium tracking-[0.06em]"
                style={{ color: doc.palette.signatureLabel }}
              >
                {t('preview.storytellerBadge')}
              </span>
              <span
                aria-hidden="true"
                className="my-1 block h-px w-full min-w-[5.5rem]"
                style={{ backgroundColor: doc.palette.signatureRule }}
              />
              <span
                className="truncate leading-tight"
                style={{
                  fontFamily: SIGNATURE_FONT_STACK,
                  fontSize:
                    effectiveStyle.exportWidth <= 640
                      ? '1.55rem'
                      : effectiveStyle.exportWidth >= 960
                        ? '2rem'
                        : '1.8rem',
                  color: doc.palette.signatureInk,
                  textShadow: '0 2px 6px rgba(0, 0, 0, 0.78)',
                }}
              >
                {storytellerName}
              </span>
            </div>
          )}
        </section>

        {/* Optional Demon Bluffs Strip */}
        {doc.demonBluffs && doc.demonBluffs.length > 0 && (
          <div
            data-testid="export-preview-demon-bluffs"
            className="flex min-h-[44px] flex-wrap items-center gap-x-3.5 gap-y-1.5 border-b px-6 py-2"
            style={{
              backgroundColor: doc.palette.footerBg,
              borderColor: doc.palette.footerBorder,
            }}
          >
            <span
              className="text-xs font-semibold tracking-wide"
              style={{ color: doc.palette.mutedText }}
            >
              {t('preview.demonBluffsLabel')}
            </span>
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
              {doc.demonBluffs.map((role) => (
                <span
                  key={role.id}
                  className="inline-flex items-center gap-1.5 text-[13px] font-medium"
                  style={{ color: doc.palette.bodyText }}
                >
                  <RoleIcon role={role} size={22} />
                  <span>{role.name}</span>
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Phase Bands */}
        <div
          aria-label={t('preview.logAria')}
          className="relative overflow-hidden"
        >
          {doc.phases.map((phase) => (
            <section
              key={phase.id}
              className={bandPadClass}
              style={{ backgroundColor: phase.background }}
            >
              <div className="mb-4 flex items-baseline gap-3.5">
                <h4
                  className={bandTitleClass}
                  style={{ color: doc.palette.phaseTitle }}
                >
                  {phase.zhLabel}
                </h4>
                {effectiveStyle.showPhaseEnLabel &&
                  phase.enLabel !== phase.zhLabel && (
                  <span
                    className="text-sm font-normal"
                    style={{ color: doc.palette.phaseSubtitle }}
                  >
                    {phase.enLabel}
                  </span>
                )}
              </div>

              {phase.events.length === 0 ? (
                <p
                  className="text-sm"
                  style={{ color: doc.palette.mutedText }}
                >
                  {t('preview.emptyPhase')}
                </p>
              ) : (
                <ul className={listGapClass}>
                  {phase.events.map((event) => (
                    <li key={event.id} className={itemTextClass}>
                      {event.structuredList ? (
                        <div
                          data-testid="export-structured-list"
                          className="flex flex-col gap-1"
                        >
                          {event.structuredList.headerRuns &&
                            event.structuredList.headerRuns.length > 0 && (
                              <div className="whitespace-pre-wrap break-words">
                                <ExportRunsView
                                  runs={event.structuredList.headerRuns}
                                  palette={doc.palette}
                                  iconSize={inlineIconSize}
                                />
                              </div>
                            )}
                          <div
                            data-testid="export-structured-grid"
                            className="grid items-baseline gap-x-2 gap-y-1 border-l-2 pl-2.5"
                            style={{
                              borderColor: 'rgba(156, 122, 60, 0.5)',
                              gridTemplateColumns:
                                'minmax(0, max-content) max-content minmax(0, 1fr)',
                            }}
                          >
                            {event.structuredList.rows.map((row, rowIdx) => (
                              <Fragment key={`esr-${rowIdx}`}>
                                <div className="min-w-0 max-w-[16rem] break-words sm:max-w-[20rem]">
                                  <ExportRunsView
                                    runs={row.leftRuns}
                                    palette={doc.palette}
                                    iconSize={inlineIconSize}
                                  />
                                </div>
                                <div className="shrink-0 whitespace-nowrap text-[0.92em]">
                                  <ExportRunsView
                                    runs={row.connectorRuns}
                                    palette={doc.palette}
                                    iconSize={inlineIconSize}
                                  />
                                </div>
                                <div className="min-w-0 break-words">
                                  <ExportRunsView
                                    runs={row.rightRuns}
                                    palette={doc.palette}
                                    iconSize={inlineIconSize}
                                  />
                                </div>
                              </Fragment>
                            ))}
                          </div>
                          {event.structuredList.footerRuns &&
                            event.structuredList.footerRuns.length > 0 && (
                              <div className="whitespace-pre-wrap break-words">
                                <ExportRunsView
                                  runs={event.structuredList.footerRuns}
                                  palette={doc.palette}
                                  iconSize={inlineIconSize}
                                />
                              </div>
                            )}
                        </div>
                      ) : event.runs.length > 0 ? (
                        <div className="whitespace-pre-wrap break-words">
                          <ExportRunsView
                            runs={event.runs}
                            palette={doc.palette}
                            iconSize={inlineIconSize}
                          />
                        </div>
                      ) : null}
                      {event.images.length > 0 && (
                        <div
                          className={`${
                            event.runs.length > 0 ? 'mt-2' : ''
                          } ${
                            event.images.length === 1
                              ? 'flex'
                              : 'grid grid-cols-2 gap-2.5'
                          }`}
                        >
                          {event.images.map((img) => (
                            <img
                              key={img.id}
                              src={img.dataUrl}
                              referrerPolicy="strict-origin-when-cross-origin"
                              alt={img.caption || t('preview.imageAlt')}
                              className={`rounded-lg border object-contain ${
                                event.images.length === 1
                                  ? 'max-h-[420px] max-w-full'
                                  : 'max-h-[240px] w-full'
                              }`}
                              style={{
                                borderColor: doc.palette.imageBorder,
                              }}
                            />
                          ))}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}

          {hasTiled && tiledWatermarkDataUrl && (
            <div
              aria-hidden="true"
              data-testid="export-tiled-watermark"
              data-watermark-text={watermarkLabel}
              className="pointer-events-none absolute inset-0"
              style={{
                backgroundImage: tiledWatermarkDataUrl,
                backgroundRepeat: 'repeat',
              }}
            />
          )}
        </div>

        {doc.awards && doc.awards.length > 0 ? (
          <div
            data-testid="export-preview-awards"
            className="border-t px-4 py-3"
            style={{
              backgroundColor: doc.palette.phaseWhite,
              borderColor: doc.palette.footerBorder,
            }}
          >
            <MatchAwardsHonorRoll
              match={previewMatch}
              awards={customAwards}
              testId="export-preview-awards-honor-roll"
            />
          </div>
        ) : null}

        {hasFooter && (
          <footer
            data-testid="export-footer-watermark"
            className="flex h-12 items-center justify-center border-t px-4 text-xs"
            style={{
              backgroundColor: doc.palette.footerBg,
              borderColor: doc.palette.footerBorder,
              color: doc.palette.footerText,
            }}
          >
            {watermarkLabel}
          </footer>
        )}
      </div>
    </div>
  )
}

function ExportDeathVariantShroud({
  variant,
}: {
  variant: 'fake-dead' | 'living-corpse'
}) {
  if (variant === 'fake-dead') {
    return (
      <svg
        data-testid="export-fake-dead-shroud"
        aria-hidden="true"
        width={11}
        height={16}
        viewBox="0 0 36 52"
        fill="none"
        className="pointer-events-none shrink-0 select-none"
      >
        <path
          d="M3 1.5h30l1 9.5H2L3 1.5Z"
          fill="rgba(139, 94, 26, 0.14)"
          stroke="#7c5a2a"
          strokeWidth="2.2"
          strokeDasharray="4 2.8"
          strokeLinejoin="round"
        />
        <path
          d="M2.5 11h31v38.5L18 37.8 2.5 49.5V11Z"
          fill="rgba(246, 241, 229, 0.45)"
          stroke="#7c5a2a"
          strokeWidth="2.4"
          strokeDasharray="4.5 3"
          strokeLinejoin="round"
        />
        <circle
          cx="18"
          cy="24.5"
          r="5"
          stroke="#8B5E1A"
          strokeWidth="2"
          strokeDasharray="3 2"
        />
      </svg>
    )
  }
  return (
    <svg
      data-testid="export-living-corpse-shroud"
      aria-hidden="true"
      width={11}
      height={16}
      viewBox="0 0 36 52"
      fill="none"
      className="pointer-events-none shrink-0 select-none"
    >
      <path
        d="M3 1.5h30l1 9.5H2L3 1.5Z"
        fill="#6b2147"
        stroke="#4a102b"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M2.5 11h31v38.5L18 37.8 2.5 49.5V11Z"
        fill="#4c1d3d"
        stroke="#8e2236"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M11 20.5 25 31.5M25 20.5 11 31.5"
        stroke="#f3d4e3"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeOpacity="0.9"
      />
    </svg>
  )
}

function ExportRunsView({
  runs,
  palette,
  iconSize,
}: {
  runs: readonly ExportInlineRun[]
  palette: ExportPalette
  iconSize: number
}) {
  return (
    <>
      {runs.map((run, idx) => {
        if (run.kind === 'text') {
          if (run.badgeKind) {
            const isProxy = run.badgeKind === 'proxy'
            return (
              <span
                key={`t-${idx}`}
                data-testid={
                  isProxy ? 'export-proxy-badge' : 'export-claim-badge'
                }
                className="mx-0.5 inline-flex items-center rounded-[2px] border px-1 py-px text-[0.92em] font-semibold leading-none"
                style={{
                  color: run.color,
                  borderColor: isProxy
                    ? 'rgba(139, 94, 26, 0.42)'
                    : 'rgba(53, 83, 107, 0.36)',
                  backgroundColor: isProxy
                    ? 'rgba(139, 94, 26, 0.10)'
                    : 'rgba(53, 83, 107, 0.08)',
                }}
              >
                {run.text}
              </span>
            )
          }
          return (
            <span
              key={`t-${idx}`}
              className={run.bold ? 'font-medium' : undefined}
              style={{ color: run.color }}
            >
              {run.text}
            </span>
          )
        }
        if (run.kind === 'role') {
          if (run.hideIcon) {
            return (
              <span key={`role-${idx}`} style={{ color: run.color }}>
                {run.label}
              </span>
            )
          }
          return (
            <span
              key={`role-${idx}`}
              className="inline-flex items-center gap-0.5 align-middle"
              style={{ color: run.color }}
            >
              <RoleIcon role={run.role} size={iconSize} className="mx-px" />
              <span>{run.label}</span>
            </span>
          )
        }
        const gainedAbilityTags = run.gainedAbilityTags ?? []
        const statusTags =
          run.statusTags && run.statusTags.length > 0
            ? run.statusTags
            : (run.statusLabels ?? []).map((label) => ({
                label,
                color: palette.statusBracket,
              }))
        const deathState =
          run.deathState ?? (run.dead ? 'dead' : undefined)
        const isTrueDead = deathState === 'dead'
        const showShroud = Boolean(deathState) && run.showShroud !== false
        const showIcon = Boolean(run.role) && !run.hideIcon
        return (
          <span
            key={`player-${idx}`}
            className="inline-flex items-center gap-0.5 align-middle"
            style={{ color: run.color }}
          >
            {showShroud &&
              (deathState === 'dead' ? (
                <ShroudBadge size="inline" className="shrink-0" />
              ) : deathState ? (
                <ExportDeathVariantShroud variant={deathState} />
              ) : null)}
            {showIcon && run.role && (
              <RoleIcon role={run.role} size={iconSize} className="mx-px" />
            )}
            <span
              data-dead-player-label={isTrueDead ? 'true' : undefined}
              data-death-state={deathState}
              className={
                isTrueDead ? 'line-through decoration-[1.5px]' : undefined
              }
            >
              {run.label}
            </span>
            {gainedAbilityTags.length > 0 && (
              <span
                data-testid="export-player-gained-ability-bracket"
                className="text-[0.88em] font-medium"
                style={{ color: palette.gainedAbilityBracket }}
              >
                【
                {gainedAbilityTags.map((tag, tagIdx) => (
                  <span key={`${tag.label}-${tagIdx}`}>
                    {tagIdx > 0 ? ' ' : ''}
                    <span
                      data-testid={`export-gained-ability-tag-${tag.label}`}
                      style={{ color: tag.color }}
                    >
                      {tag.label}
                    </span>
                  </span>
                ))}
                】
              </span>
            )}
            {statusTags.length > 0 && (
              <span
                data-testid="export-player-status-bracket"
                className="text-[0.88em] font-medium"
                style={{ color: palette.statusBracket }}
              >
                [
                {statusTags.map((tag, tagIdx) => (
                  <span key={`${tag.label}-${tagIdx}`}>
                    {tagIdx > 0 ? ' ' : ''}
                    <span
                      data-testid={`export-status-tag-${tag.label}`}
                      style={{ color: tag.color }}
                    >
                      {tag.label}
                    </span>
                  </span>
                ))}
                ]
              </span>
            )}
          </span>
        )
      })}
    </>
  )
}
