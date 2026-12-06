import { useMemo, useState } from 'react'
import type { Match } from '@/domain'
import {
  buildExportDocument,
  EXPORT_PALETTE,
  type ExportInlineRun,
} from '@/lib/exportLayout'
import { RoleIcon } from './RoleIcon'
import { ShroudBadge } from './ShroudBadge'

export interface ExportResultInfo {
  url: string
  filename: string
  sizeBytes: number
}

interface ExportPanelProps {
  match: Match
  busy: boolean
  progressLabel?: string | null
  errorMessage?: string | null
  lastExport?: ExportResultInfo | null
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
  onExportPng,
  onCancelExport,
}: ExportPanelProps) {
  const doc = useMemo(() => buildExportDocument(match), [match])
  const [logoFailedUrl, setLogoFailedUrl] = useState<string | null>(null)
  const showLogoImage = Boolean(doc.logoUrl && logoFailedUrl !== doc.logoUrl)

  const totalImages = useMemo(
    () =>
      doc.phases.reduce(
        (sum, p) => sum + p.events.reduce((s, e) => s + e.images.length, 0),
        0,
      ),
    [doc],
  )

  const seatCount = doc.seats.length
  const radiusPct = seatCount <= 6 ? 35 : seatCount <= 12 ? 38.5 : 41
  const discSize = seatCount <= 12 ? 56 : seatCount <= 15 ? 48 : 42

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2.5 rounded-lg border border-[var(--line)] bg-[var(--bg-panel)] px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-medium text-[var(--ink)]">复盘长图导出</h3>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              {doc.scriptName} · {seatCount} 人 · {match.events.length} 条记录
              {totalImages > 0 ? ` · ${totalImages} 张附图` : ''}
              {doc.logoUrl
                ? ' · 已读取剧本标题图'
                : ' · 无剧本标题图，使用剧本名显示'}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {busy && onCancelExport && (
              <button
                type="button"
                onClick={onCancelExport}
                className="btn-secondary min-h-11 shrink-0 px-3 py-2 text-xs font-medium touch-manipulation"
              >
                取消
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={onExportPng}
              className="min-h-11 shrink-0 rounded-md bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-60"
            >
              {busy ? progressLabel || '正在生成长图…' : '导出长图 PNG'}
            </button>
          </div>
        </div>

        {errorMessage && (
          <p
            role="alert"
            className="rounded border border-[var(--danger)]/40 bg-[var(--danger)]/10 px-3 py-2 text-xs text-[var(--danger)]"
          >
            {errorMessage}
          </p>
        )}

        {!busy && lastExport && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--brass)]/35 bg-[var(--bg-deep)]/60 px-3 py-2 text-xs text-[var(--ink-muted)]">
            <span>
              已生成 PNG（{formatBytes(lastExport.sizeBytes)}）。如浏览器未自动下载，可点击右侧手动保存：
            </span>
            <a
              href={lastExport.url}
              download={lastExport.filename}
              className="font-medium text-[var(--accent)] underline underline-offset-2 hover:opacity-85"
            >
              手动保存长图
            </a>
          </div>
        )}
      </div>

      {/* Live preview frame matching the 720px reference long-image proportions */}
      <div className="mx-auto w-full max-w-[720px] overflow-hidden rounded-lg border border-[var(--line)] shadow-lg">
        {/* Top Round Table Header */}
        <section
          aria-label="导出长图圆桌预览"
          className="relative w-full overflow-hidden select-none"
          style={{
            background: `radial-gradient(circle at 50% 48%, ${EXPORT_PALETTE.tableBgInner}, ${EXPORT_PALETTE.tableBgOuter})`,
            aspectRatio: seatCount === 0 ? '3 / 1' : seatCount <= 12 ? '4 / 3' : '12 / 10',
            minHeight: seatCount === 0 ? 200 : 340,
          }}
        >
          {/* Center Script Logo or Script Name Fallback */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-12">
            {showLogoImage && doc.logoUrl ? (
              <img
                src={doc.logoUrl}
                alt={doc.scriptName}
                referrerPolicy="no-referrer"
                onError={() => setLogoFailedUrl(doc.logoUrl ?? null)}
                className="max-h-[34%] max-w-[38%] object-contain drop-shadow-[0_3px_10px_rgba(0,0,0,0.55)]"
              />
            ) : (
              <div
                className="max-w-[36%] text-center text-xl font-bold leading-snug tracking-wide sm:text-2xl"
                style={{
                  color: EXPORT_PALETTE.tableLogoFallback,
                  textShadow: '0 2px 10px rgba(0,0,0,0.65)',
                }}
              >
                {doc.scriptName}
              </div>
            )}
          </div>

          {/* Circular Player Tokens */}
          {doc.seats.map((seat) => {
            const leftPct = 50 + radiusPct * Math.cos(seat.angle)
            const topPct = 48 + radiusPct * Math.sin(seat.angle)
            return (
              <div
                key={seat.playerId}
                className="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1"
                style={{
                  left: `${leftPct}%`,
                  top: `${topPct}%`,
                  width: seatCount <= 12 ? '5.5rem' : '4.5rem',
                }}
              >
                <div className="rounded-full drop-shadow-[0_4px_8px_rgba(0,0,0,0.5)]">
                  <RoleIcon
                    role={seat.role}
                    badgeRole={seat.overrideRole}
                    size={discSize}
                    seatLabel={seat.role ? undefined : seat.seatIndex + 1}
                  />
                </div>
                <span
                  className="w-full truncate text-center text-xs font-medium sm:text-sm"
                  style={{
                    color: EXPORT_PALETTE.tableNameText,
                    textShadow: '0 1px 4px rgba(0,0,0,0.7)',
                  }}
                >
                  {seat.name}
                </span>
              </div>
            )
          })}
        </section>

        {/* Phase Bands matching reference screenshot */}
        <div aria-label="导出长图日志预览">
          {doc.phases.map((phase) => (
            <section
              key={phase.id}
              className="px-6 py-6"
              style={{ backgroundColor: phase.background }}
            >
              <div className="mb-4 flex items-baseline gap-3.5">
                <h4
                  className="text-2xl font-normal leading-tight"
                  style={{ color: EXPORT_PALETTE.phaseTitle }}
                >
                  {phase.zhLabel}
                </h4>
                <span
                  className="text-sm font-normal"
                  style={{ color: EXPORT_PALETTE.phaseSubtitle }}
                >
                  {phase.enLabel}
                </span>
              </div>

              {phase.events.length === 0 ? (
                <p
                  className="text-sm"
                  style={{ color: EXPORT_PALETTE.mutedText }}
                >
                  本阶段暂无记录。
                </p>
              ) : (
                <ul className="flex flex-col gap-3.5">
                  {phase.events.map((event) => (
                    <li
                      key={event.id}
                      className="text-[15px] leading-[1.7] sm:text-base"
                    >
                      {event.runs.length > 0 && (
                        <div className="whitespace-pre-wrap break-words">
                          <ExportRunsView runs={event.runs} />
                        </div>
                      )}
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
                              alt={img.caption || '复盘附图'}
                              className={`rounded-lg border object-contain ${
                                event.images.length === 1
                                  ? 'max-h-[420px] max-w-full'
                                  : 'max-h-[240px] w-full'
                              }`}
                              style={{
                                borderColor: EXPORT_PALETTE.imageBorder,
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
        </div>
      </div>
    </div>
  )
}

function ExportRunsView({ runs }: { runs: readonly ExportInlineRun[] }) {
  return (
    <>
      {runs.map((run, idx) => {
        if (run.kind === 'text') {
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
          return (
            <span
              key={`role-${idx}`}
              className="inline-flex items-center gap-0.5 align-middle"
              style={{ color: run.color }}
            >
              <RoleIcon role={run.role} size={18} className="mx-px" />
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
                color: EXPORT_PALETTE.statusBracket,
              }))
        return (
          <span
            key={`player-${idx}`}
            className="inline-flex items-center gap-0.5 align-middle"
            style={{ color: run.color }}
          >
            {run.dead && <ShroudBadge size="inline" className="shrink-0" />}
            {run.role && <RoleIcon role={run.role} size={18} className="mx-px" />}
            <span
              data-dead-player-label={run.dead ? 'true' : undefined}
              className={run.dead ? 'line-through decoration-[1.5px]' : undefined}
            >
              {run.label}
            </span>
            {gainedAbilityTags.length > 0 && (
              <span
                data-testid="export-player-gained-ability-bracket"
                className="text-[0.88em] font-medium"
                style={{ color: EXPORT_PALETTE.gainedAbilityBracket }}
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
                style={{ color: EXPORT_PALETTE.statusBracket }}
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
