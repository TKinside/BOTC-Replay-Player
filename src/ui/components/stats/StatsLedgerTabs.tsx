import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import {
  MOTION_EASE,
  MOTION_EASE_IN,
  MOTION_SPRINGS,
  motionSpring,
} from '../../lib/motionPrefs'

export type ObservatoryTheme = 'personal' | 'global'

const THEME_SPINE_COLOR: Record<ObservatoryTheme, string> = {
  personal: '#8E3B36',
  global: '#35536B',
}

export interface StatsLedgerTabItem<T extends string = string> {
  id: T
  label: string
  count?: number | null
  indexCode?: string
}

export interface StatsLedgerTabsProps<T extends string = string> {
  groupId: string
  ariaLabel: string
  items: ReadonlyArray<StatsLedgerTabItem<T>>
  activeTab: T
  onSelectTab: (tab: T) => void
  theme: ObservatoryTheme
  testIdPrefix: string
  pillTestId?: string
  trailing?: ReactNode
}

/**
 * Physical spine-bookmark ledger tab rail shared by `/stats` and `/stats/global`.
 * Features a 1px brass bottom rail, active 2px mineral spine strip, smooth shared-layout backing,
 * and ArrowLeft / ArrowRight / Home / End keyboard traversal.
 */
export function StatsLedgerTabs<T extends string>({
  groupId,
  ariaLabel,
  items,
  activeTab,
  onSelectTab,
  theme,
  testIdPrefix,
  pillTestId,
  trailing,
}: StatsLedgerTabsProps<T>) {
  const motionOn = useMotionEnabled()
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([])
  const spineColor = THEME_SPINE_COLOR[theme]

  function handleKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (items.length === 0) return
    let nextIndex: number | null = null
    if (e.key === 'ArrowRight') {
      nextIndex = (index + 1) % items.length
    } else if (e.key === 'ArrowLeft') {
      nextIndex = (index - 1 + items.length) % items.length
    } else if (e.key === 'Home') {
      nextIndex = 0
    } else if (e.key === 'End') {
      nextIndex = items.length - 1
    }
    if (nextIndex === null) return
    e.preventDefault()
    const target = items[nextIndex]
    if (!target) return
    onSelectTab(target.id)
    buttonRefs.current[nextIndex]?.focus()
  }

  return (
    <LayoutGroup id={groupId}>
      <div className="flex flex-wrap items-end justify-between gap-2 border-b border-[var(--brass)]/45">
        <div
          role="tablist"
          aria-label={ariaLabel}
          className="flex flex-wrap items-end gap-0.5 sm:flex-nowrap"
        >
          {items.map((item, idx) => {
            const active = item.id === activeTab
            return (
              <button
                key={item.id}
                ref={(el) => {
                  buttonRefs.current[idx] = el
                }}
                id={`${testIdPrefix}-${item.id}`}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                data-testid={`${testIdPrefix}-${item.id}`}
                onClick={() => onSelectTab(item.id)}
                onKeyDown={(e) => handleKeyDown(e, idx)}
                className={`relative -mb-px min-h-9 rounded-t-[2px] px-3 py-2 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--brass)] touch-manipulation sm:px-3.5 ${
                  active
                    ? 'font-semibold text-[var(--ink)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {active ? (
                  <motion.span
                    layoutId={`${groupId}-pill`}
                    data-testid={pillTestId}
                    aria-hidden="true"
                    transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                    className="pointer-events-none absolute inset-0 rounded-t-[2px] border border-b-0 border-[var(--brass)]/55 bg-[var(--bg-elevated)]"
                  >
                    <span
                      className="absolute inset-x-0 top-0 h-[2px]"
                      style={{ backgroundColor: spineColor }}
                    />
                    <span className="absolute inset-x-0 -bottom-px h-px bg-[var(--bg-elevated)]" />
                  </motion.span>
                ) : null}

                <span className="relative z-10 inline-flex items-center justify-center gap-1.5 whitespace-nowrap">
                  {item.indexCode ? (
                    <span
                      className="font-mono text-[10px] tracking-tight opacity-70"
                      style={active ? { color: spineColor, opacity: 1 } : undefined}
                    >
                      {item.indexCode}
                    </span>
                  ) : null}
                  <span>{item.label}</span>
                  {item.count !== undefined && item.count !== null ? (
                    <span className="rounded-[2px] border border-[var(--line)]/80 bg-[var(--bg-panel)]/90 px-1 py-0 text-[10px] text-[var(--ink-muted)] tabular-nums">
                      {item.count}
                    </span>
                  ) : null}
                </span>
              </button>
            )
          })}
        </div>

        {trailing ? (
          <div className="pb-1.5 text-[11px] text-[var(--ink-muted)]">
            {trailing}
          </div>
        ) : null}
      </div>
    </LayoutGroup>
  )
}

export interface StatsLedgerStageProps {
  activeKey: string
  direction: 1 | -1
  ariaLabelledBy?: string
  children: ReactNode
}

const LEDGER_STAGE_VARIANTS = {
  enter: (dir: 1 | -1) => ({ opacity: 0, x: dir * 16 }),
  center: { opacity: 1, x: 0 },
  exit: (dir: 1 | -1) => ({
    opacity: 0,
    x: dir * -16,
    pointerEvents: 'none' as const,
    transition: { duration: 0.14, ease: MOTION_EASE_IN },
  }),
}

/**
 * Directional archival page-turn stage (`±16px`, enter 220ms, exit 140ms) using
 * `AnimatePresence mode="popLayout"` so rapid tab switches interrupt cleanly.
 */
export function StatsLedgerStage({
  activeKey,
  direction,
  ariaLabelledBy,
  children,
}: StatsLedgerStageProps) {
  const motionOn = useMotionEnabled()

  return (
    <div className="relative overflow-x-clip">
      <AnimatePresence mode="popLayout" initial={false} custom={direction}>
        <motion.div
          key={activeKey}
          role="tabpanel"
          aria-labelledby={ariaLabelledBy}
          custom={direction}
          variants={motionOn ? LEDGER_STAGE_VARIANTS : undefined}
          initial={motionOn ? 'enter' : false}
          animate={motionOn ? 'center' : { opacity: 1, x: 0 }}
          exit={
            motionOn
              ? 'exit'
              : { opacity: 0, pointerEvents: 'none', transition: { duration: 0 } }
          }
          transition={
            motionOn
              ? { duration: 0.22, ease: MOTION_EASE }
              : { duration: 0 }
          }
        >
          {children}
        </motion.div>
      </AnimatePresence>
    </div>
  )
}

export interface CopperplateRankSealProps {
  rank: number
}

const RANK_SEAL_STYLES: Record<
  1 | 2 | 3,
  { stroke: string; bg: string; text: string }
> = {
  1: { stroke: '#9C7A3C', bg: 'rgba(156, 122, 60, 0.11)', text: '#7C5D24' },
  2: { stroke: '#35536B', bg: 'rgba(53, 83, 107, 0.10)', text: '#2A4357' },
  3: { stroke: '#8E3B36', bg: 'rgba(142, 59, 54, 0.10)', text: '#782F2B' },
}

/**
 * Crisp 1px copperplate geometric rank seal for top-3 ledger entries;
 * ranks 4+ render aligned monospace numerals.
 */
export function CopperplateRankSeal({ rank }: CopperplateRankSealProps) {
  if (rank === 1 || rank === 2 || rank === 3) {
    const palette = RANK_SEAL_STYLES[rank]
    return (
      <span
        data-testid={`copperplate-rank-seal-${rank}`}
        aria-label={`#${rank}`}
        className="relative inline-flex size-[22px] shrink-0 items-center justify-center select-none"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 22 22"
          className="pointer-events-none absolute inset-0 size-full"
          fill="none"
        >
          {rank === 1 ? (
            <>
              <polygon
                points="6,1.5 16,1.5 20.5,6 20.5,16 16,20.5 6,20.5 1.5,16 1.5,6"
                fill={palette.bg}
                stroke={palette.stroke}
                strokeWidth="1"
              />
              <polygon
                points="7.2,3.5 14.8,3.5 18.5,7.2 18.5,14.8 14.8,18.5 7.2,18.5 3.5,14.8 3.5,7.2"
                stroke={palette.stroke}
                strokeOpacity="0.4"
                strokeWidth="0.65"
              />
            </>
          ) : rank === 2 ? (
            <polygon
              points="11,1.5 20.5,11 11,20.5 1.5,11"
              fill={palette.bg}
              stroke={palette.stroke}
              strokeWidth="1"
            />
          ) : (
            <polygon
              points="4,2 18,2 20,4 20,18 18,20 4,20 2,18 2,4"
              fill={palette.bg}
              stroke={palette.stroke}
              strokeWidth="1"
            />
          )}
        </svg>
        <span
          className="relative z-10 font-manuscript text-[11px] leading-none font-semibold tabular-nums"
          style={{ color: palette.text }}
        >
          {rank}
        </span>
      </span>
    )
  }

  return (
    <span className="inline-flex w-[22px] shrink-0 items-center justify-center font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
      {rank}
    </span>
  )
}

export interface ObservatoryRateBarProps {
  ratio: number | null
  color: string
  secondaryColor?: string
  className?: string
}

/**
 * Pure GPU `scaleX` calibration bar (zero `width` animation).
 * In dual mode (`secondaryColor` provided), renders a full-width secondary base
 * overlaid by the primary `scaleX(ratio)` bar.
 */
export function ObservatoryRateBar({
  ratio,
  color,
  secondaryColor,
  className = 'h-[3px]',
}: ObservatoryRateBarProps) {
  const motionOn = useMotionEnabled()
  const hasRatio = ratio !== null && Number.isFinite(ratio)
  const clamped = hasRatio ? Math.max(0, Math.min(1, ratio)) : 0

  return (
    <div
      aria-hidden="true"
      className={`relative w-full overflow-hidden rounded-[1px] bg-[var(--line)]/50 ${className}`}
    >
      {hasRatio && secondaryColor ? (
        <span
          className="pointer-events-none absolute inset-0 block opacity-80"
          style={{ backgroundColor: secondaryColor }}
        />
      ) : null}
      {hasRatio ? (
        <motion.span
          initial={motionOn ? { scaleX: 0 } : false}
          animate={{ scaleX: clamped }}
          transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
          style={{
            transformOrigin: 'left center',
            backgroundColor: color,
          }}
          className="pointer-events-none absolute inset-0 block will-change-transform"
        />
      ) : null}
    </div>
  )
}
