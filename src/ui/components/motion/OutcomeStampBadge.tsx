import { motion } from 'motion/react'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import type { MatchStatusBadge } from '../../lib/matchStatusBadge'
import { MOTION_EASE } from '../../lib/motionPrefs'
import {
  getOutcomeStampTheme,
  isConcludedOutcomeKind,
  NARRATIVE_DURATION,
} from '../../lib/narrativeMotion'

const FLECK_OFFSETS = [
  { x: -12, y: -9 },
  { x: 13, y: -8 },
  { x: -10, y: 10 },
  { x: 12, y: 9 },
] as const

interface OutcomeStampBadgeProps {
  status: MatchStatusBadge
}

/**
 * Displays the match status pill in the editor header, stamping a double-bordered
 * mineral wax seal with concentric press ripple and flecks upon outcome conclusion.
 */
export function OutcomeStampBadge({ status }: OutcomeStampBadgeProps) {
  const motionOn = useMotionEnabled()

  if (!isConcludedOutcomeKind(status.kind)) {
    return (
      <span
        data-testid="match-status-badge"
        className={`shrink-0 rounded border px-2 py-0.5 text-[11px] font-medium ${status.className}`}
      >
        {status.label}
      </span>
    )
  }

  const theme = getOutcomeStampTheme(status.kind)
  const stampKey = `${status.kind}:${status.label}`

  return (
    <span className="relative inline-flex shrink-0 items-center">
      {motionOn && (
        <motion.span
          key={`ripple-${stampKey}`}
          aria-hidden="true"
          className="pointer-events-none absolute -inset-1 rounded border-2"
          style={{ borderColor: theme.rippleColor }}
          initial={{ scale: 0.85, opacity: 0 }}
          animate={{ scale: [0.85, 1.28, 1.48], opacity: [0, 0.65, 0] }}
          transition={{ duration: 0.58, delay: 0.16, ease: MOTION_EASE }}
        />
      )}

      {motionOn &&
        FLECK_OFFSETS.map((pos, idx) => (
          <motion.span
            key={`fleck-${stampKey}-${idx}`}
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-1/2 size-1 -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{ backgroundColor: theme.fleckColor }}
            initial={{ x: 0, y: 0, opacity: 0, scale: 0.5 }}
            animate={{
              x: [0, pos.x * 0.7, pos.x],
              y: [0, pos.y * 0.7, pos.y],
              opacity: [0, 0.85, 0],
              scale: [0.5, 1, 0.4],
            }}
            transition={{ duration: 0.52, delay: 0.18, ease: MOTION_EASE }}
          />
        ))}

      <motion.span
        key={stampKey}
        data-testid="match-status-badge"
        data-outcome-stamp={status.kind}
        className={`relative inline-flex items-center gap-1 rounded border-2 border-double px-2 py-0.5 text-[11px] font-semibold tracking-[0.03em] ${theme.badgeClass}`}
        initial={
          motionOn ? { opacity: 0, scale: 1.65, rotate: -11, y: -4 } : false
        }
        animate={{
          opacity: [0, 1, 1, 1],
          scale: [1.65, 0.93, 1.03, 1],
          rotate: [-11, -2.5, 0.8, 0],
          y: [-4, 1, 0, 0],
        }}
        transition={
          motionOn
            ? {
                duration: NARRATIVE_DURATION.outcomeStamp,
                times: [0, 0.45, 0.72, 1],
                ease: MOTION_EASE,
              }
            : { duration: 0 }
        }
      >
        <svg
          width="11"
          height="11"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
          style={{ color: theme.iconColor }}
          className="shrink-0"
        >
          <circle
            cx="8"
            cy="8"
            r="6.2"
            fill="currentColor"
            fillOpacity="0.16"
            stroke="currentColor"
            strokeWidth="1.2"
          />
          <path
            d="M8 3.6l1.1 3.1L12.2 8l-3.1 1.3L8 12.4 6.9 9.3 3.8 8l3.1-1.3L8 3.6Z"
            fill="currentColor"
          />
        </svg>
        <span>{status.label}</span>
      </motion.span>
    </span>
  )
}
