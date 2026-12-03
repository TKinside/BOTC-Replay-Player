import { useMemo, useState } from 'react'
import { parsePlayerNames } from '@/domain'

type Props = {
  busy: boolean
  onAddOne: (name: string) => void
  onAddBatch: (names: string[]) => void
}

/** Seating-area controls: quick single add + paste-friendly batch add. */
export function AddPlayersPanel({ busy, onAddOne, onAddBatch }: Props) {
  const [singleName, setSingleName] = useState('')
  const [batchText, setBatchText] = useState('')
  const previewNames = useMemo(
    () => parsePlayerNames(batchText),
    [batchText],
  )

  return (
    <div className="flex flex-col gap-3">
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
          className="min-h-10 shrink-0 rounded border border-[#6e2925] bg-[var(--accent)] px-3.5 py-1.5 text-sm font-medium text-[#fbf8f0] shadow-xs transition hover:bg-[var(--accent-hover)] touch-manipulation disabled:opacity-55"
        >
          + 加入
        </button>
      </div>

      <div className="flex flex-col gap-2">
        <label className="text-xs text-[var(--ink-muted)]" htmlFor="batch-names">
          批量加人（每行一个昵称，也可用顿号、逗号或空格分隔）
        </label>
        <textarea
          id="batch-names"
          value={batchText}
          onChange={(e) => setBatchText(e.target.value)}
          rows={4}
          disabled={busy}
          placeholder={'例如：\n林川\n苏晚\n顾明'}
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
            className="min-h-9 rounded border border-[var(--line)] bg-[var(--bg-deep)] px-3.5 py-1.5 text-xs font-medium text-[var(--ink)] transition hover:border-[var(--brass)] hover:bg-[var(--bg-rail)] touch-manipulation disabled:opacity-50"
          >
            批量入座
          </button>
        </div>
      </div>
    </div>
  )
}
