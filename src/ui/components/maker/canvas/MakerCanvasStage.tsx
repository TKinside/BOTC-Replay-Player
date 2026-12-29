import { useEffect, useRef, useState } from 'react'
import { computeAutoFitMetrics } from '@/lib/maker/autoFit'
import {
  resolveCanvasDimensions,
  type MakerCustomFontAsset,
  type MakerDraft,
  type MakerPageTab,
  type MakerSelection,
} from '@/lib/maker/types'
import { ScriptSheetBackPage } from './ScriptSheetBackPage'
import { ScriptSheetFrontPage } from './ScriptSheetFrontPage'
import { ScriptSheetNightOrderPage } from './ScriptSheetNightOrderPage'

export interface MakerCanvasStageProps {
  draft: MakerDraft
  customFonts: readonly MakerCustomFontAsset[]
  activePage: MakerPageTab
  onPageChange: (page: MakerPageTab) => void
  selection: MakerSelection | null
  onSelect: (sel: MakerSelection) => void
  onMoveRole: (roleId: string, dir: -1 | 1) => void
  onPromoteToNotice: (roleId: string) => void
  onRemoveRole: (roleId: string) => void
  saveState: 'saved' | 'saving' | 'idle'
  locale: 'zh-CN' | 'en'
  frontRef: React.RefObject<HTMLDivElement | null>
  backRef: React.RefObject<HTMLDivElement | null>
  nightOrderRef: React.RefObject<HTMLDivElement | null>
}

export function MakerCanvasStage({
  draft,
  customFonts,
  activePage,
  onPageChange,
  selection,
  onSelect,
  onMoveRole,
  onPromoteToNotice,
  onRemoveRole,
  saveState,
  locale,
  frontRef,
  backRef,
  nightOrderRef,
}: MakerCanvasStageProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const [zoom, setZoom] = useState(0.6)
  const [autoZoom, setAutoZoom] = useState(true)

  const dims = resolveCanvasDimensions(draft.design.layout)
  const metrics = computeAutoFitMetrics(draft.roles, draft.design)

  useEffect(() => {
    if (!autoZoom) return
    const el = viewportRef.current
    if (!el) return
    const computeFit = () => {
      const availW = Math.max(260, el.clientWidth - 48)
      const availH = Math.max(260, el.clientHeight - 48)
      const fit = Math.min(availW / dims.widthPx, availH / dims.heightPx, 1)
      setZoom(Math.max(0.25, Math.round(fit * 100) / 100))
    }
    computeFit()
    const obs = new ResizeObserver(computeFit)
    obs.observe(el)
    return () => obs.disconnect()
  }, [autoZoom, dims.heightPx, dims.widthPx])

  const pageTabs: Array<{ id: MakerPageTab; label: string }> = [
    { id: 'front', label: locale === 'en' ? 'Front' : '正面' },
    { id: 'back', label: locale === 'en' ? 'Back' : '背面' },
  ]
  if (draft.design.components.showNightOrderPage) {
    pageTabs.push({ id: 'night-order', label: locale === 'en' ? 'Night Order' : '夜序表' })
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col bg-[#D8CFC0]">
      {/* Canvas Sub-Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-1.5">
        <div className="inline-flex rounded border border-[var(--line)] bg-[var(--bg-panel)] p-0.5">
          {pageTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              data-testid={`maker-page-tab-${tab.id}`}
              onClick={() => onPageChange(tab.id)}
              className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                activePage === tab.id
                  ? 'bg-[var(--accent)] text-[#FBF8F0]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => { setAutoZoom(false); setZoom((z) => Math.max(0.25, Math.round((z - 0.1) * 100) / 100)) }}
            className="btn-secondary min-h-7 px-2 py-0 text-xs"
          >
            −
          </button>
          <span className="w-12 text-center font-mono text-[11px] text-[var(--ink)]">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => { setAutoZoom(false); setZoom((z) => Math.min(1.5, Math.round((z + 0.1) * 100) / 100)) }}
            className="btn-secondary min-h-7 px-2 py-0 text-xs"
          >
            +
          </button>
          <button
            type="button"
            onClick={() => setAutoZoom(true)}
            className={`btn-secondary min-h-7 px-2 py-0 text-[11px] ${autoZoom ? 'border-[var(--accent)] text-[var(--accent)]' : ''}`}
          >
            {locale === 'en' ? 'Fit' : '适应'}
          </button>
        </div>
      </div>

      {/* Scrollable Scaled Viewport */}
      <div
        ref={viewportRef}
        className="relative flex flex-1 items-start justify-center overflow-auto p-6"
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

      {/* Bottom Live Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-1 text-[11px] text-[var(--ink-muted)]">
        <div className="flex items-center gap-2">
          <span>{draft.roles.length} {locale === 'en' ? 'roles' : '个角色'}</span>
          <span>·</span>
          <span>{locale === 'en' ? 'Font' : '自动字号'} {metrics.fontSize.toFixed(1)}px</span>
          <span>·</span>
          <span className="uppercase">{draft.design.layout.format} ({dims.widthPx}×{dims.heightPx})</span>
          {metrics.estimatedOverflow ? (
            <span className="rounded bg-[#8E3B36]/12 px-1.5 py-0.5 text-[10px] font-medium text-[#8E3B36]">
              {locale === 'en' ? 'Dense layout' : '内容较满'}
            </span>
          ) : null}
        </div>
        <span>
          {saveState === 'saving'
            ? (locale === 'en' ? 'Saving…' : '保存中…')
            : saveState === 'saved'
              ? (locale === 'en' ? 'Saved locally' : '已自动保存本地')
              : ''}
        </span>
      </div>
    </div>
  )
}
