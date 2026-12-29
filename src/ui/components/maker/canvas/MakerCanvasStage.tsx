import { useEffect, useRef, useState } from 'react'
import { computeAutoFitMetrics } from '@/lib/maker/autoFit'
import {
  resolveCanvasDimensions,
  type MakerCustomFontAsset,
  type MakerDraft,
  type MakerPageTab,
  type MakerSelection,
} from '@/lib/maker/types'
import { IconMinus, IconPlus } from '../MakerIcons'
import { ScriptSheetBackPage } from './ScriptSheetBackPage'
import { ScriptSheetFrontPage } from './ScriptSheetFrontPage'
import { ScriptSheetNightOrderPage } from './ScriptSheetNightOrderPage'

export interface MakerCanvasStageProps {
  draft: MakerDraft
  customFonts: readonly MakerCustomFontAsset[]
  activePage: MakerPageTab
  selection: MakerSelection | null
  onSelect: (sel: MakerSelection) => void
  onMoveRole: (roleId: string, dir: -1 | 1) => void
  onPromoteToNotice: (roleId: string) => void
  onRemoveRole: (roleId: string) => void
  locale: 'zh-CN' | 'en'
  frontRef: React.RefObject<HTMLDivElement | null>
  backRef: React.RefObject<HTMLDivElement | null>
  nightOrderRef: React.RefObject<HTMLDivElement | null>
}

export function MakerCanvasStage({
  draft,
  customFonts,
  activePage,
  selection,
  onSelect,
  onMoveRole,
  onPromoteToNotice,
  onRemoveRole,
  locale,
  frontRef,
  backRef,
  nightOrderRef,
}: MakerCanvasStageProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const [zoom, setZoom] = useState(0.68)
  const [autoZoom, setAutoZoom] = useState(true)

  const dims = resolveCanvasDimensions(draft.design.layout)
  const metrics = computeAutoFitMetrics(draft.roles, draft.design)

  useEffect(() => {
    if (!autoZoom) return
    const el = viewportRef.current
    if (!el) return
    const computeFit = () => {
      const availW = Math.max(260, el.clientWidth - 64)
      const availH = Math.max(260, el.clientHeight - 72)
      const fit = Math.min(availW / dims.widthPx, availH / dims.heightPx, 1)
      setZoom(Math.max(0.25, Math.round(fit * 100) / 100))
    }
    computeFit()
    const obs = new ResizeObserver(computeFit)
    obs.observe(el)
    return () => obs.disconnect()
  }, [autoZoom, dims.heightPx, dims.widthPx])

  return (
    <div
      className="relative flex min-w-0 flex-1 flex-col overflow-hidden"
      style={{
        backgroundColor: '#CFC5B3',
        backgroundImage: 'radial-gradient(ellipse at 50% 42%, rgba(251,248,240,0.32), transparent 68%)',
      }}
    >
      {/* Generous Scrollable Scaled Desk Viewport */}
      <div
        ref={viewportRef}
        className="flex flex-1 items-start justify-center overflow-auto px-8 pb-16 pt-6"
      >
        <div
          style={{
            width: `${Math.round(dims.widthPx * zoom)}px`,
            height: `${Math.round(dims.heightPx * zoom)}px`,
            flexShrink: 0,
            position: 'relative',
          }}
        >
          <div
            style={{
              width: `${dims.widthPx}px`,
              height: `${dims.heightPx}px`,
              transform: `scale(${zoom})`,
              transformOrigin: 'top left',
            }}
          >
            {/* Keep all active sheet nodes mounted with real layout boxes for lossless multi-page PNG/PDF capture */}
            <div
              className="maker-print-root"
              style={{ position: 'relative', width: `${dims.widthPx}px`, height: `${dims.heightPx}px` }}
            >
              <div
                style={
                  activePage === 'front'
                    ? { position: 'relative' }
                    : { position: 'fixed', left: '-12000px', top: 0, pointerEvents: 'none', zIndex: -1 }
                }
              >
                <ScriptSheetFrontPage
                  sheetRef={frontRef}
                  draft={draft}
                  customFonts={customFonts}
                  selection={selection}
                  locale={locale}
                  interactive={activePage === 'front'}
                  onSelect={onSelect}
                  onMoveRole={onMoveRole}
                  onPromoteToNotice={onPromoteToNotice}
                  onRemoveRole={onRemoveRole}
                />
              </div>
              <div
                style={
                  activePage === 'back'
                    ? { position: 'relative' }
                    : { position: 'fixed', left: '-12000px', top: 0, pointerEvents: 'none', zIndex: -1 }
                }
              >
                <ScriptSheetBackPage
                  sheetRef={backRef}
                  draft={draft}
                  customFonts={customFonts}
                  locale={locale}
                  interactive={activePage === 'back'}
                  onSelect={() => onSelect({ kind: 'back-cover' })}
                />
              </div>
              {draft.design.components.showNightOrderPage ? (
                <div
                  style={
                    activePage === 'night-order'
                      ? { position: 'relative' }
                      : { position: 'fixed', left: '-12000px', top: 0, pointerEvents: 'none', zIndex: -1 }
                  }
                >
                  <ScriptSheetNightOrderPage
                    sheetRef={nightOrderRef}
                    draft={draft}
                    locale={locale}
                    interactive={activePage === 'night-order'}
                  />
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {/* Quiet Floating Bottom-Left Meta Pill */}
      <div className="pointer-events-none absolute bottom-4 left-4 z-20 flex items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)]/90 px-3 py-1.5 text-[12px] text-[var(--ink-muted)] shadow-[0_4px_14px_rgba(40,30,18,0.08)] backdrop-blur-xs tabular-nums">
        <span>{draft.roles.length} {locale === 'en' ? 'roles' : '角色'}</span>
        <span className="opacity-40">·</span>
        <span>
          {locale === 'en'
            ? `N ${metrics.nameFontSize.toFixed(1)} / B ${metrics.fontSize.toFixed(1)}px`
            : `名 ${metrics.nameFontSize.toFixed(1)} / 文 ${metrics.fontSize.toFixed(1)}px`}
        </span>
        <span className="opacity-40">·</span>
        <span className="uppercase">{draft.design.layout.format}</span>
        {metrics.estimatedOverflow ? (
          <span className="font-medium text-[#A35E1D]">
            · {locale === 'en' ? 'May overflow' : '可能溢出'}
          </span>
        ) : null}
      </div>

      {/* Floating Bottom-Right Zoom Pill */}
      <div className="absolute bottom-4 right-4 z-20 flex items-center gap-1 rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)]/92 p-1 shadow-[0_4px_14px_rgba(40,30,18,0.08)] backdrop-blur-xs">
        <button
          type="button"
          aria-label="缩小"
          onClick={() => { setAutoZoom(false); setZoom((z) => Math.max(0.25, Math.round((z - 0.1) * 100) / 100)) }}
          className="flex size-7 items-center justify-center rounded-md text-[var(--ink-muted)] transition-colors hover:bg-[var(--bg-panel)] hover:text-[var(--ink)]"
        >
          <IconMinus size={14} />
        </button>
        <span className="w-12 text-center text-[12px] font-medium text-[var(--ink)] tabular-nums">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          aria-label="放大"
          onClick={() => { setAutoZoom(false); setZoom((z) => Math.min(1.5, Math.round((z + 0.1) * 100) / 100)) }}
          className="flex size-7 items-center justify-center rounded-md text-[var(--ink-muted)] transition-colors hover:bg-[var(--bg-panel)] hover:text-[var(--ink)]"
        >
          <IconPlus size={14} />
        </button>
        <div className="mx-0.5 h-4 w-px bg-[var(--line)]" />
        <button
          type="button"
          onClick={() => setAutoZoom(true)}
          className={`h-7 rounded-md px-2 text-[12px] font-medium transition-colors ${
            autoZoom
              ? 'bg-[var(--bg-panel)] text-[var(--accent)]'
              : 'text-[var(--ink-muted)] hover:bg-[var(--bg-panel)] hover:text-[var(--ink)]'
          }`}
        >
          {locale === 'en' ? 'Fit' : '适应'}
        </button>
      </div>
    </div>
  )
}
