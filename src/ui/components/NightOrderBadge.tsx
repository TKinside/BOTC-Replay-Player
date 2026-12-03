import { useId } from 'react'
import type { NightOrderKind } from '@/lib/nightOrder'

interface NightOrderBadgeProps {
  kind: NightOrderKind
  rank: number
  /** Outer medallion diameter in px (defaults to 24). */
  size?: number
  /** Extra ring highlight when this night is focused. */
  emphasized?: boolean
  /** Attach standard data-testid for seating cards. */
  withTestId?: boolean
  className?: string
}

/**
 * Option A — Engraved Mineral Manuscript Seals for night action order:
 * - First Night: muted wax-seal carmine (#8E3B36) with antique-brass hairline rim (#C9A96E) & crescent notch.
 * - Other Nights: muted smoked-sapphire (#35536B) with antique-brass hairline rim (#C9A96E) & 4-point star notch.
 */
export function NightOrderBadge({
  kind,
  rank,
  size = 24,
  emphasized = false,
  withTestId = true,
  className = '',
}: NightOrderBadgeProps) {
  const gradId = useId()
  const isFirst = kind === 'first'
  const label = isFirst ? `首夜第${rank}` : `次夜第${rank}`
  const title = isFirst ? `首夜行动顺位：第 ${rank}` : `次夜行动顺位：第 ${rank}`

  const isTwoDigit = rank >= 10
  const fontSize = Math.max(
    9,
    Math.round(size * (isTwoDigit ? 0.39 : 0.46)),
  )

  const ringClass = isFirst
    ? emphasized
      ? 'ring-2 ring-[#8e3b36]/45 shadow-[0_1px_5px_rgb(142_59_54_/_0.32)]'
      : 'shadow-[0_1px_2px_rgb(43_36_29_/_0.22)]'
    : emphasized
      ? 'ring-2 ring-[#35536b]/45 shadow-[0_1px_5px_rgb(53_83_107_/_0.32)]'
      : 'shadow-[0_1px_2px_rgb(43_36_29_/_0.22)]'

  return (
    <span
      data-testid={
        withTestId
          ? isFirst
            ? 'first-night-rank'
            : 'other-night-rank'
          : undefined
      }
      title={title}
      aria-label={label}
      className={`relative inline-flex shrink-0 select-none items-center justify-center rounded-full ${ringClass} ${className}`}
      style={{ width: size, height: size }}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 32 32"
        className="pointer-events-none absolute inset-0 size-full"
      >
        <defs>
          <radialGradient id={gradId} cx="35%" cy="30%" r="72%">
            <stop
              offset="0%"
              stopColor={isFirst ? '#a34842' : '#456782'}
            />
            <stop
              offset="70%"
              stopColor={isFirst ? '#8e3b36' : '#35536b'}
            />
            <stop
              offset="100%"
              stopColor={isFirst ? '#6e2a26' : '#253c4f'}
            />
          </radialGradient>
        </defs>
        <circle cx="16" cy="16" r="15.2" fill={`url(#${gradId})`} />
        <circle
          cx="16"
          cy="16"
          r="14.2"
          fill="none"
          stroke="#c9a96e"
          strokeWidth="1.2"
        />
        <circle
          cx="16"
          cy="16"
          r="11.8"
          fill="none"
          stroke="#e8d3a8"
          strokeWidth="0.45"
          strokeOpacity="0.45"
        />
        {isFirst ? (
          <path
            d="M16.9 3.6a2.3 2.3 0 1 0 0 4.2 1.85 1.85 0 1 1 0-4.2Z"
            fill="#f3dfba"
            fillOpacity="0.92"
          />
        ) : (
          <path
            d="M16 3.3l.75 1.55 1.55.75-1.55.75-.75 1.55-.75-1.55-1.55-.75 1.55-.75Z"
            fill="#f3dfba"
            fillOpacity="0.92"
          />
        )}
      </svg>
      <span
        className="relative z-10 translate-y-[1px] font-bold leading-none text-[#fbf6ec] tabular-nums"
        style={{
          fontSize,
          textShadow: '0 1px 1px rgb(28 18 14 / 0.45)',
        }}
      >
        {rank}
      </span>
    </span>
  )
}

/** Miniature vector manuscript seal icon used inside the interactive 首夜/次夜 filter switcher. */
export function NightOrderCrestIcon({
  kind,
  size = 15,
}: {
  kind: NightOrderKind
  size?: number
}) {
  const isFirst = kind === 'first'
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 20 20"
      className="shrink-0"
    >
      <circle
        cx="10"
        cy="10"
        r="9"
        fill={isFirst ? '#8e3b36' : '#35536b'}
        stroke="#c9a96e"
        strokeWidth="1.2"
      />
      {isFirst ? (
        <path
          d="M11.2 5.4a4.6 4.6 0 1 0 0 9.2 3.7 3.7 0 1 1 0-9.2Z"
          fill="#fbf6ec"
        />
      ) : (
        <path
          d="M10 4.8l1.25 3.95L15.2 10l-3.95 1.25L10 15.2l-1.25-3.95L4.8 10l3.95-1.25Z"
          fill="#fbf6ec"
        />
      )}
    </svg>
  )
}
