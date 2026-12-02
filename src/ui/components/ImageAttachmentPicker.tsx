import { useId } from 'react'
import type { EventImageAttachment } from '@/domain'
import { MAX_EVENT_IMAGES } from '@/lib/imageAttachments'

interface ImageAttachmentPickerProps {
  images: readonly EventImageAttachment[]
  uploading: boolean
  error: string | null
  onSelectFiles: (files: FileList | null) => void
  onRemove: (id: string) => void
  compact?: boolean
}

export function ImageAttachmentPicker({
  images,
  uploading,
  error,
  onSelectFiles,
  onRemove,
  compact = false,
}: ImageAttachmentPickerProps) {
  const inputId = useId()
  const remaining = Math.max(0, MAX_EVENT_IMAGES - images.length)

  return (
    <div
      className={
        compact
          ? 'rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-2.5'
          : 'flex flex-col gap-2.5'
      }
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-[var(--ink-muted)]">
          {compact ? '附图（可选，导出长图时同步显示）' : '选择要插入日志的图片'}
          <span className="ml-1 opacity-80">
            ({images.length}/{MAX_EVENT_IMAGES})
          </span>
        </span>
        <label
          htmlFor={inputId}
          className={`inline-flex min-h-8 cursor-pointer items-center rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--ink)] touch-manipulation ${
            remaining === 0 || uploading ? 'pointer-events-none opacity-50' : ''
          }`}
        >
          {uploading ? '处理中…' : images.length > 0 ? '继续添加图片' : '选择图片'}
          <input
            id={inputId}
            type="file"
            accept="image/*"
            multiple
            disabled={remaining === 0 || uploading}
            className="sr-only"
            onChange={(e) => {
              onSelectFiles(e.target.files)
              e.target.value = ''
            }}
          />
        </label>
      </div>

      {!compact && images.length === 0 && (
        <label
          htmlFor={inputId}
          className="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-[var(--line)] bg-[var(--bg-deep)]/50 px-4 py-5 text-center transition-colors hover:border-[var(--accent-soft)]"
        >
          <span className="text-sm font-medium text-[var(--ink)]">
            {uploading ? '正在压缩并读取图片…' : '点击选择本地图片'}
          </span>
          <span className="text-xs text-[var(--ink-muted)]">
            支持 PNG / JPG / WebP，单条最多 {MAX_EVENT_IMAGES} 张，导出长图时将原样排入对应阶段
          </span>
        </label>
      )}

      {error && (
        <p role="alert" className="text-xs text-[var(--danger)]">
          {error}
        </p>
      )}

      {images.length > 0 && (
        <ul
          className={`grid gap-2 ${
            images.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
          }`}
        >
          {images.map((img, idx) => (
            <li
              key={img.id}
              className="group relative overflow-hidden rounded-md border border-[var(--line)] bg-[var(--bg-deep)]"
            >
              <img
                src={img.dataUrl}
                alt={img.caption ?? `附图 ${idx + 1}`}
                className="max-h-40 w-full object-contain bg-black/5"
              />
              <button
                type="button"
                onClick={() => onRemove(img.id)}
                className="absolute top-1.5 right-1.5 inline-flex size-6 items-center justify-center rounded-full bg-black/70 text-xs font-medium text-white shadow touch-manipulation hover:bg-black/85"
                aria-label={`移除附图 ${idx + 1}`}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
