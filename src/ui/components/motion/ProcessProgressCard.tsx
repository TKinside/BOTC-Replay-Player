import { motion } from 'motion/react'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { motionTransition } from '../../lib/motionPrefs'

export interface ProcessStageItem {
  id: string
  label: string
}

export interface ProcessProgressCardProps {
  title: string
  detail?: string
  stages: readonly ProcessStageItem[]
  activeStageIndex: number
  ratio?: number
  accent?: 'accent' | 'brass' | 'crystal'
  onCancel?: () => void
  cancelLabel?: string
  testId?: string
  compact?: boolean
}

const ACCENT_HEX: Record<NonNullable<ProcessProgressCardProps['accent']>, string> = {
  accent: '#8E3B36',
  brass: '#9C7A3C',
  crystal: '#35536B',
}

function CalibrationGearIcon({
  color,
  motionOn,
}: {
  color: string
  motionOn: boolean
}) {
  return (
    <svg
      aria-hidden="true"
      width="28"
      height="28"
      viewBox="0 0 28 28"
      fill="none"
      className="shrink-0"
    >
      <circle
        cx="14"
        cy="14"
        r="12.5"
        stroke={color}
        strokeWidth="0.85"
        strokeOpacity="0.32"
      />
      <motion.g
        style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
        animate={motionOn ? { rotate: 360 } : { rotate: 0 }}
        transition={
          motionOn
            ? { duration: 6, repeat: Infinity, ease: 'linear' }
            : { duration: 0 }
        }
      >
        <circle cx="14" cy="14" r="11" fill="none" stroke="none" />
        <circle
          cx="14"
          cy="14"
          r="9"
          stroke={color}
          strokeWidth="0.9"
          strokeDasharray="2.4 2.4"
          strokeOpacity="0.72"
        />
        <path
          d="M14 3.5v2.2M14 22.3v2.2M3.5 14h2.2M22.3 14h2.2M6.6 6.6l1.55 1.55M19.85 19.85l1.55 1.55M21.4 6.6l-1.55 1.55M8.15 19.85L6.6 21.4"
          stroke={color}
          strokeWidth="0.95"
          strokeLinecap="square"
          strokeOpacity="0.85"
        />
      </motion.g>
      <circle
        cx="14"
        cy="14"
        r="4.2"
        stroke={color}
        strokeWidth="0.9"
        strokeOpacity="0.75"
      />
      <circle cx="14" cy="14" r="1.4" fill={color} />
    </svg>
  )
}

export function ProcessProgressCard({
  title,
  detail,
  stages,
  activeStageIndex,
  ratio,
  accent = 'brass',
  onCancel,
  cancelLabel = '取消',
  testId,
  compact = false,
}: ProcessProgressCardProps) {
  const motionOn = useMotionEnabled()
  const accentHex = ACCENT_HEX[accent]
  const hasDeterminateRatio =
    typeof ratio === 'number' && Number.isFinite(ratio)
  const clampedRatio = hasDeterminateRatio
    ? Math.max(0, Math.min(1, ratio))
    : 0
  const pctLabel = hasDeterminateRatio
    ? `${Math.round(clampedRatio * 100)}%`
    : null

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid={testId}
      className={`grimoire-sheet relative overflow-hidden ${
        compact ? 'py-2.5 pr-3 pl-4' : 'py-3.5 pr-4 pl-5'
      }`}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-[3px]"
        style={{ backgroundColor: accentHex }}
      />

      <div className={`flex flex-col ${compact ? 'gap-2' : 'gap-2.5'}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <CalibrationGearIcon color={accentHex} motionOn={motionOn} />
            <div className="min-w-0 flex-1">
              <p
                className={`font-manuscript truncate font-semibold text-[var(--ink)] ${
                  compact ? 'text-xs' : 'text-sm'
                }`}
              >
                {title}
              </p>
              {detail ? (
                <p className="mt-0.5 truncate text-[11px] text-[var(--ink-muted)]">
                  {detail}
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {pctLabel ? (
              <span
                className="text-xs font-semibold tabular-nums"
                style={{ color: accentHex }}
              >
                {pctLabel}
              </span>
            ) : null}
            {onCancel ? (
              <button
                type="button"
                onClick={onCancel}
                className="btn-ghost min-h-7 border border-[var(--line)]/80 px-2 py-0.5 text-[11px] whitespace-nowrap"
              >
                {cancelLabel}
              </button>
            ) : null}
          </div>
        </div>

        {stages.length > 0 ? (
          <ol className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[11px]">
            {stages.map((stage, idx) => {
              const isDone = idx < activeStageIndex
              const isActive = idx === activeStageIndex
              return (
                <li key={stage.id} className="inline-flex items-center gap-1.5">
                  {idx > 0 ? (
                    <span
                      aria-hidden="true"
                      className="h-px w-3 bg-[var(--line)]"
                    />
                  ) : null}
                  <span
                    aria-hidden="true"
                    className="inline-flex size-2 shrink-0 rotate-45 items-center justify-center border"
                    style={
                      isDone
                        ? {
                            backgroundColor: accentHex,
                            borderColor: accentHex,
                          }
                        : isActive
                          ? {
                              backgroundColor: 'var(--bg-elevated)',
                              borderColor: accentHex,
                            }
                          : {
                              backgroundColor: 'transparent',
                              borderColor: 'var(--line)',
                            }
                    }
                  />
                  <span
                    className={
                      isActive
                        ? 'font-medium text-[var(--ink)]'
                        : isDone
                          ? 'text-[var(--ink)]/80'
                          : 'text-[var(--ink-muted)]'
                    }
                  >
                    {stage.label}
                  </span>
                </li>
              )
            })}
          </ol>
        ) : null}

        <div className="relative h-[2px] w-full overflow-hidden bg-[var(--line)]/60">
          {hasDeterminateRatio ? (
            <motion.div
              initial={false}
              animate={{ scaleX: clampedRatio }}
              transition={motionTransition(motionOn, 0.22)}
              style={{
                transformOrigin: 'left center',
                backgroundColor: accentHex,
              }}
              className="absolute inset-0 w-full"
            />
          ) : (
            <span
              aria-hidden="true"
              className="grimoire-indeterminate-sweep absolute inset-y-0 left-0 w-2/5"
              style={{ backgroundColor: accentHex }}
            />
          )}
        </div>
      </div>
    </div>
  )
}
