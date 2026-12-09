import { useMemo, useState } from 'react'
import { parsePlayerNames } from '@/domain'
import {
  describePlayerNameFormat,
  generateNumberedPlayerNames,
  MAX_QUICK_ADD_BATCH,
  nextNumberedPlayerName,
  type PlayerNameFormatConfig,
} from '@/lib/quickAddPlayers'

type Props = {
  busy: boolean
  existingNames?: readonly string[]
  nameFormat?: PlayerNameFormatConfig
  defaultBatchCount?: number
  onAddOne: (name: string) => void
  onAddBatch: (names: string[]) => void
}

const QUICK_BATCH_PRESETS = [5, 7, 10, 12] as const

/** Seating-area controls: one-click numbered add + quick single add + paste-friendly batch add. */
export function AddPlayersPanel({
  busy,
  existingNames = [],
  nameFormat,
  defaultBatchCount,
  onAddOne,
  onAddBatch,
}: Props) {
  const [singleName, setSingleName] = useState('')
  const [batchText, setBatchText] = useState('')
  const [quickBatchCountOverride, setQuickBatchCountOverride] = useState<
    string | null
  >(null)
  const quickBatchCount =
    quickBatchCountOverride ??
    String(defaultBatchCount && defaultBatchCount > 0 ? defaultBatchCount : 8)

  const previewNames = useMemo(
    () => parsePlayerNames(batchText),
    [batchText],
  )
  const nextDefaultName = useMemo(
    () => nextNumberedPlayerName(existingNames, nameFormat),
    [existingNames, nameFormat],
  )
  const parsedQuickCount = useMemo(() => {
    const n = Number.parseInt(quickBatchCount, 10)
    if (!Number.isFinite(n) || n <= 0) return 0
    return Math.min(MAX_QUICK_ADD_BATCH, n)
  }, [quickBatchCount])
  const quickBatchPreview = useMemo(
    () => generateNumberedPlayerNames(existingNames, parsedQuickCount, nameFormat),
    [existingNames, parsedQuickCount, nameFormat],
  )

  return (
    <div className="flex flex-col gap-3.5">
      {/* One-click quick add (single + batch numbered players) */}
      <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/50 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[var(--ink)]">
            一键快添（默认 {describePlayerNameFormat(nameFormat)}）
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => onAddOne(nextDefaultName)}
            className="btn-primary min-h-8 shrink-0 px-2.5 py-1 text-xs shadow-xs"
          >
            + {nextDefaultName}
          </button>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {QUICK_BATCH_PRESETS.map((n) => (
            <button
              key={n}
              type="button"
              disabled={busy}
              onClick={() => {
                const names = generateNumberedPlayerNames(
                  existingNames,
                  n,
                  nameFormat,
                )
                if (names.length > 0) onAddBatch(names)
              }}
              className="btn-secondary min-h-8 px-2.5 py-1 text-xs font-medium tabular-nums"
            >
              +{n}人
            </button>
          ))}
        </div>

        <div className="mt-2 flex items-center gap-1.5">
          <label className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-[var(--ink-muted)]">
            <span className="shrink-0">自定义人数</span>
            <input
              type="number"
              min={1}
              max={MAX_QUICK_ADD_BATCH}
              inputMode="numeric"
              aria-label="一键批量添加玩家人数"
              disabled={busy}
              value={quickBatchCount}
              onChange={(e) => setQuickBatchCountOverride(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return
                e.preventDefault()
                if (busy || quickBatchPreview.length === 0) return
                onAddBatch(quickBatchPreview)
              }}
              className="min-h-8 w-16 rounded border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-1 text-xs text-[var(--ink)] tabular-nums focus:border-[var(--brass)] focus:outline-none"
            />
          </label>
          <button
            type="button"
            disabled={busy || quickBatchPreview.length === 0}
            onClick={() => {
              if (quickBatchPreview.length === 0) return
              onAddBatch(quickBatchPreview)
            }}
            className="btn-secondary min-h-8 shrink-0 px-2.5 py-1 text-xs font-medium"
          >
            批量添加
          </button>
        </div>
        {quickBatchPreview.length > 0 && (
          <p className="mt-1.5 text-[11px] text-[var(--ink-muted)]">
            将生成：
            {quickBatchPreview.length === 1
              ? quickBatchPreview[0]
              : `${quickBatchPreview[0]} ～ ${quickBatchPreview[quickBatchPreview.length - 1]}`}
          </p>
        )}
      </div>

      <div className="flex gap-2">
        <input
          value={singleName}
          onChange={(e) => setSingleName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            e.preventDefault()
            const name = singleName.trim()
            if (!name || busy) return
            onAddOne(name)
            setSingleName('')
          }}
          className="min-h-10 min-w-0 flex-1 rounded border border-[var(--line)] bg-[var(--bg-deep)]/65 px-3 py-1.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 focus:border-[var(--brass)] focus:outline-none"
          placeholder="输入玩家昵称…"
          autoComplete="off"
          enterKeyHint="done"
          disabled={busy}
          aria-label="新玩家昵称"
        />
        <button
          type="button"
          disabled={busy || !singleName.trim()}
          onClick={() => {
            const name = singleName.trim()
            if (!name) return
            onAddOne(name)
            setSingleName('')
          }}
          className="btn-primary min-h-10 shrink-0 px-3.5 py-1.5 text-sm shadow-xs"
        >
          + 加入
        </button>
      </div>

      <div className="flex flex-col gap-2">
        <label className="text-xs text-[var(--ink-muted)]" htmlFor="batch-names">
          批量加入（每行一个昵称，也可用顿号、逗号或空格分隔）
        </label>
        <textarea
          id="batch-names"
          value={batchText}
          onChange={(e) => setBatchText(e.target.value)}
          rows={4}
          disabled={busy}
          placeholder={'例如：\n甘竹\n豆豉\n鲮鱼'}
          className="min-h-24 w-full resize-y rounded border border-[var(--line)] bg-[var(--bg-deep)]/65 px-3 py-2 text-sm leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 focus:border-[var(--brass)] focus:outline-none"
        />
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-[var(--ink-muted)]" aria-live="polite">
            {previewNames.length > 0
              ? `预览：将加入 ${previewNames.length} 人`
              : '粘贴或输入名单后可预览人数'}
          </p>
          <button
            type="button"
            disabled={busy || previewNames.length === 0}
            onClick={() => {
              if (previewNames.length === 0) return
              onAddBatch(previewNames)
              setBatchText('')
            }}
            className="btn-secondary min-h-9 px-3.5 py-1.5 text-xs font-medium"
          >
            批量加入
          </button>
        </div>
      </div>
    </div>
  )
}
