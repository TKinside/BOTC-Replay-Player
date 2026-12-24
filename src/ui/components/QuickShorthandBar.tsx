import { useEffect, useMemo, useRef, useState } from 'react'
import type { Match } from '@/domain'
import type { PlayerStatusSyncResult } from '@/lib/playerStatusSync'
import type { EffectivePlayer, PlayerTimeline } from '@/lib/playerTimeline'
import {
  parseShorthandLogInput,
  type ShorthandNominateVoterMode,
  type ShorthandParseResult,
} from '@/lib/shorthandLogParser'
import { useLocale } from '../hooks/useLocale'
import { EventLogText } from './EventLogText'
import { GrimoireDialog } from './motion/GrimoireDialog'

interface QuickShorthandBarProps {
  open: boolean
  match: Match
  activePhasePlayers: readonly EffectivePlayer[]
  phaseId?: string
  liveStatusSync?: PlayerStatusSyncResult
  timeline?: PlayerTimeline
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

const EXAMPLE_CHIPS_EN = [
  { label: 'Choose+Learn', text: '3 choose 5 7 learn 1' },
  { label: 'Nom+Votes', text: '3 nom 5 4 votes' },
  { label: 'Poison', text: '2 poison 5' },
  { label: 'Claim', text: '3 claim Washerwoman' },
  { label: 'Execute', text: '5 exec' },
  { label: 'Last Night', text: '/lastnight' },
] as const

export function QuickShorthandBar({
  open,
  match,
  activePhasePlayers,
  phaseId,
  liveStatusSync,
  timeline,
  phaseLabel,
  nominateVoterMode,
  onClose,
  onCommit,
}: QuickShorthandBarProps) {
  const { locale, isEn, t } = useLocale()
  const [input, setInput] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const exampleChips = isEn ? EXAMPLE_CHIPS_EN : EXAMPLE_CHIPS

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
        locale,
        phaseId,
        effectivePlayers: activePhasePlayers,
        liveStatusSync,
        timeline,
      }),
    [
      input,
      locale,
      match,
      nominateVoterMode,
      phaseId,
      activePhasePlayers,
      liveStatusSync,
      timeline,
    ],
  )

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
    <GrimoireDialog
      open={open}
      dialogKey="quick-shorthand-dialog"
      variant="top"
      zIndexClass="z-[42]"
      backdropTestId="quick-shorthand-backdrop"
      testId="quick-shorthand-dialog"
      ariaLabel={t('composer:shorthand.ariaLabel')}
      onBackdropClick={onClose}
      panelClassName="w-full max-w-xl border-[var(--brass)]/70 p-3.5"
    >
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="font-manuscript text-sm font-semibold text-[var(--accent)]">
              {t('composer:shorthand.title')}
            </span>
            <span className="truncate rounded border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-0.5 text-[11px] text-[var(--ink-muted)]">
              {t('composer:shorthand.writeToPhase', { phase: phaseLabel })}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-ghost min-h-8 shrink-0 px-2 py-1 text-xs"
            aria-label={t('composer:shorthand.closeAria')}
          >
            {t('composer:shorthand.closeEsc')}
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
            placeholder={t('composer:shorthand.placeholder')}
            aria-label={t('composer:shorthand.inputAria')}
            className="min-h-11 min-w-0 flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-3 py-2 text-base text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 focus:border-[var(--accent)] focus:outline-none sm:text-sm"
          />
          <button
            type="submit"
            data-testid="quick-shorthand-submit"
            disabled={!parsed || submitting}
            className="btn-primary min-h-11 shrink-0 px-3.5 py-2 text-sm"
          >
            {parsed?.kind === 'command'
              ? t('composer:shorthand.exec')
              : t('composer:shorthand.write')}
          </button>
        </form>

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-[var(--ink-muted)]">
            {t('composer:shorthand.examples')}
          </span>
          {exampleChips.map((chip) => (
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
            className="mt-2.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/75 px-3 py-2"
          >
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="inline-flex items-center rounded border border-[var(--brass)]/45 bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--brass)]">
                {parsed.summary}
              </span>
              <span className="hidden text-[11px] text-[var(--ink-muted)] sm:inline">
                {t('composer:shorthand.enterSubmitHint')}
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
                {t('composer:shorthand.enterCommandHint', {
                  summary: parsed.summary.replace(
                    /^(?:快捷(?:生成|打开|执行)|Quick(?:\s+command)?)[：:]\s*/i,
                    '',
                  ),
                })}
              </p>
            )}
          </div>
        )}
    </GrimoireDialog>
  )
}
