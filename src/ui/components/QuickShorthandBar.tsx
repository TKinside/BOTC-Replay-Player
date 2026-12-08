import { useEffect, useMemo, useRef, useState } from 'react'
import type { Match } from '@/domain'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import {
  parseShorthandLogInput,
  type ShorthandNominateVoterMode,
  type ShorthandParseResult,
} from '@/lib/shorthandLogParser'
import { EventLogText } from './EventLogText'

interface QuickShorthandBarProps {
  open: boolean
  match: Match
  activePhasePlayers: readonly EffectivePlayer[]
  phaseLabel: string
  nominateVoterMode: ShorthandNominateVoterMode
  onClose: () => void
  onCommit: (result: ShorthandParseResult) => Promise<void> | void
}

const EXAMPLE_CHIPS = [
  { label: '选+得知', text: '3 选 5 7 得知 1' },
  { label: '提名+票', text: '3 提 5 4票' },
  { label: '下毒', text: '2 毒 5' },
  { label: '声称', text: '3 跳 洗衣妇' },
  { label: '处决', text: '5 处决' },
  { label: '昨夜死活', text: '/昨夜' },
] as const

export function QuickShorthandBar({
  open,
  match,
  activePhasePlayers,
  phaseLabel,
  nominateVoterMode,
  onClose,
  onCommit,
}: QuickShorthandBarProps) {
  const [input, setInput] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => {
      inputRef.current?.focus()
    }, 10)
    return () => window.clearTimeout(timer)
  }, [open])

  const parsed = useMemo(
    () =>
      parseShorthandLogInput(input, match, {
        nominateVoterMode,
      }),
    [input, match, nominateVoterMode],
  )

  if (!open) return null

  async function handleSubmit() {
    if (!parsed || submitting) return
    setSubmitting(true)
    try {
      await onCommit(parsed)
      setInput('')
      if (parsed.kind === 'command') {
        onClose()
      } else {
        inputRef.current?.focus()
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      data-testid="quick-shorthand-backdrop"
      className="fixed inset-0 z-[42] flex items-start justify-center px-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:pt-20"
      style={{ background: 'var(--overlay)' }}
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="单行速记"
        data-testid="quick-shorthand-dialog"
        className="w-full max-w-xl rounded-xl border border-[var(--brass)]/70 bg-[var(--bg-panel)] p-3.5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="font-manuscript text-sm font-semibold text-[var(--accent)]">
              单行速记
            </span>
            <span className="truncate rounded border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-0.5 text-[11px] text-[var(--ink-muted)]">
              写入至「{phaseLabel}」
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-ghost min-h-8 shrink-0 px-2 py-1 text-xs"
            aria-label="关闭速记栏"
          >
            关闭 (Esc)
          </button>
        </div>

        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void handleSubmit()
          }}
        >
          <input
            ref={inputRef}
            type="text"
            data-testid="quick-shorthand-input"
            enterKeyHint="send"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                onClose()
              }
            }}
            placeholder="例：3 选 5 7 得知 1 · 三号提名五号四票 · 2 毒 5 · 或语音直说…"
            aria-label="单行速记输入框"
            className="min-h-11 min-w-0 flex-1 rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-3 py-2 text-base text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 focus:border-[var(--accent)] focus:outline-none sm:text-sm"
          />
          <button
            type="submit"
            data-testid="quick-shorthand-submit"
            disabled={!parsed || submitting}
            className="btn-primary min-h-11 shrink-0 px-3.5 py-2 text-sm"
          >
            {parsed?.kind === 'command' ? '执行' : '写入'}
          </button>
        </form>

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-[var(--ink-muted)]">示例：</span>
          {EXAMPLE_CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={() => {
                setInput(chip.text)
                inputRef.current?.focus()
              }}
              className="rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--ink-muted)] transition hover:border-[var(--brass)] hover:text-[var(--ink)] touch-manipulation"
            >
              {chip.label}
            </button>
          ))}
        </div>

        {parsed && (
          <div
            data-testid="quick-shorthand-preview"
            className="mt-2.5 rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/75 px-3 py-2"
          >
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="inline-flex items-center rounded border border-[var(--brass)]/45 bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--brass)]">
                {parsed.summary}
              </span>
              <span className="hidden text-[11px] text-[var(--ink-muted)] sm:inline">
                Enter 立即写入并继续下一条
              </span>
            </div>
            {parsed.kind === 'event' ? (
              <div className="text-sm leading-snug text-[var(--ink)]">
                <EventLogText
                  text={parsed.text}
                  roles={match.script.roles}
                  players={activePhasePlayers}
                />
              </div>
            ) : (
              <p className="text-xs text-[var(--ink-muted)]">
                按 Enter 触发「{parsed.summary.replace(/^快捷(?:生成|打开|执行)：/, '')}」
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
