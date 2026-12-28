import type { CSSProperties } from 'react'
import { DEFAULT_LOADING_DELAY_MS } from '../hooks/useMinimumLoadingDuration'
import { TarotCornerBrackets } from './GrimoireOrnaments'
import { AstrolabeLoader } from './motion/AstrolabeLoader'

export type GrimoireSkeletonVariant = 'home' | 'editor' | 'stats' | 'panel'

const HOME_DISC_SLOTS = [0, 1, 2, 3, 4, 5] as const
const STATS_KPI_SLOTS = [0, 1, 2, 3] as const
const STATS_BAR_HEIGHTS = ['h-24', 'h-36', 'h-28', 'h-44', 'h-32', 'h-20'] as const

function HomeSkeletonBody() {
  return (
    <div className="flex flex-col gap-4">
      <div className="grimoire-sheet relative overflow-hidden p-4 sm:p-5">
        <TarotCornerBrackets />
        <div className="relative z-10 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="grimoire-skeleton-bar h-3.5 w-16" />
              <div className="grimoire-skeleton-bar h-5 w-14" />
            </div>
            <div className="grimoire-skeleton-bar h-3 w-24" />
          </div>
          <div className="grimoire-skeleton-bar h-6 w-48 max-w-full" />
          <div className="border border-[var(--line)]/60 bg-[var(--bg-deep)]/40 px-3 py-2.5">
            <div className="grimoire-skeleton-bar h-3 w-full" />
            <div className="grimoire-skeleton-bar mt-2 h-3 w-3/4" />
          </div>
          <div className="flex items-center gap-2">
            {HOME_DISC_SLOTS.map((slot) => (
              <div
                key={slot}
                className="grimoire-skeleton-bar size-7 rounded-full border border-[var(--line)]/70"
              />
            ))}
          </div>
          <div className="flex items-center justify-between border-t border-[var(--line)]/55 pt-3">
            <div className="flex items-center gap-2">
              <div className="grimoire-skeleton-bar h-7 w-14" />
              <div className="grimoire-skeleton-bar h-7 w-16" />
              <div className="grimoire-skeleton-bar h-7 w-16" />
            </div>
            <div className="grimoire-skeleton-bar h-7 w-10" />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {[0, 1].map((card) => (
          <div key={card} className="grimoire-sheet p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="grimoire-skeleton-bar h-5 w-32" />
              <div className="grimoire-skeleton-bar h-4 w-12" />
            </div>
            <div className="grimoire-skeleton-bar mt-2.5 h-3 w-44 max-w-full" />
            <div className="mt-3 flex items-center gap-1.5">
              {HOME_DISC_SLOTS.slice(0, 5).map((slot) => (
                <div
                  key={slot}
                  className="grimoire-skeleton-bar size-6 rounded-full border border-[var(--line)]/70"
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function EditorSkeletonBody() {
  return (
    <div className="flex flex-col gap-3">
      <div className="grimoire-sheet px-3 py-2.5 sm:px-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="grimoire-skeleton-bar h-4 w-20" />
            <div className="grimoire-skeleton-bar h-5 w-36" />
          </div>
          <div className="flex items-center gap-2">
            <div className="grimoire-skeleton-bar h-7 w-14" />
            <div className="grimoire-skeleton-bar h-7 w-18" />
            <div className="grimoire-skeleton-bar h-7 w-18" />
          </div>
          <div className="grimoire-skeleton-bar h-7 w-28" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grimoire-sheet relative overflow-hidden p-5 sm:p-6">
          <TarotCornerBrackets />
          <div className="mx-auto flex aspect-square max-w-[320px] items-center justify-center rounded-full border border-[var(--line)]/75 bg-[var(--bg-deep)]/25">
            <div className="grimoire-skeleton-bar size-24 rounded-full border border-[var(--line)]/80" />
          </div>
        </div>

        <div className="grimoire-sheet flex flex-col gap-3 p-4">
          <div className="grimoire-skeleton-bar h-5 w-28" />
          <div className="grimoire-skeleton-bar h-9 w-full" />
          <div className="grimoire-skeleton-bar h-20 w-full" />
          <div className="grimoire-skeleton-bar h-16 w-full" />
          <div className="grimoire-skeleton-bar h-9 w-3/4" />
        </div>
      </div>
    </div>
  )
}

function StatsSkeletonBody() {
  return (
    <div className="flex flex-col gap-4">
      <div className="grimoire-sheet flex flex-wrap items-center gap-2.5 px-3 py-2.5 sm:px-4 sm:py-3">
        <div className="grimoire-skeleton-bar h-8 w-32" />
        <div className="grimoire-skeleton-bar h-8 w-28" />
        <div className="grimoire-skeleton-bar h-8 w-28" />
      </div>

      <div className="grimoire-sheet grid grid-cols-2 divide-x divide-y divide-[var(--line)]/65 sm:grid-cols-4 sm:divide-y-0">
        {STATS_KPI_SLOTS.map((slot) => (
          <div key={slot} className="flex flex-col gap-2 px-4 py-3">
            <div className="grimoire-skeleton-bar h-3 w-16" />
            <div className="grimoire-skeleton-bar h-6 w-14" />
          </div>
        ))}
      </div>

      <div className="grimoire-sheet relative overflow-hidden p-4 sm:p-5">
        <TarotCornerBrackets />
        <div className="grimoire-skeleton-bar h-5 w-36" />
        <div className="mt-4 flex h-56 items-end gap-4 border-b border-l border-[var(--line)]/75 px-4 pb-3">
          {STATS_BAR_HEIGHTS.map((heightClass, idx) => (
            <div
              key={idx}
              className={`grimoire-skeleton-bar flex-1 ${heightClass}`}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function PanelSkeletonBody() {
  return (
    <div className="grimoire-sheet relative overflow-hidden px-5 py-6">
      <TarotCornerBrackets />
      <div className="relative z-10 flex flex-col gap-3">
        <div className="grimoire-skeleton-bar h-5 w-40" />
        <div className="grimoire-skeleton-bar h-3.5 w-full" />
        <div className="grimoire-skeleton-bar h-3.5 w-5/6" />
        <div className="grimoire-skeleton-bar h-3.5 w-2/3" />
      </div>
    </div>
  )
}

/**
 * 1px copperplate structural skeleton shown while local IndexedDB or lazy route chunks resolve.
 * Visually defers reveal by `delayMs` (150ms default) via GPU CSS keyframes so fast local reads
 * never flash a skeleton while preserving `role="status"` and `sr-only` accessibility immediately.
 */
export function GrimoireSkeleton({
  variant,
  label,
  delayMs = DEFAULT_LOADING_DELAY_MS,
}: {
  variant: GrimoireSkeletonVariant
  label: string
  delayMs?: number
}) {
  const delayed = Number.isFinite(delayMs) && delayMs > 0
  const revealStyle =
    delayed && delayMs !== DEFAULT_LOADING_DELAY_MS
      ? ({ '--skeleton-delay': `${delayMs}ms` } as CSSProperties)
      : undefined

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      data-testid={`grimoire-skeleton-${variant}`}
      className="relative w-full"
    >
      <span className="sr-only">{label}</span>
      <div
        className={delayed ? 'grimoire-skeleton-reveal relative w-full' : 'relative w-full'}
        style={revealStyle}
      >
        <div aria-hidden="true" className="opacity-55">
          {variant === 'home' ? <HomeSkeletonBody /> : null}
          {variant === 'editor' ? <EditorSkeletonBody /> : null}
          {variant === 'stats' ? <StatsSkeletonBody /> : null}
          {variant === 'panel' ? <PanelSkeletonBody /> : null}
        </div>
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center p-4">
          <AstrolabeLoader label={label} delayMs={0} framed />
        </div>
      </div>
    </div>
  )
}
