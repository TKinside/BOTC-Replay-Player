import type { NightOrderKind } from '@/lib/nightOrder'

interface NightOrderBadgeProps {
  kind: NightOrderKind
  rank: number
  /** Outer medallion diameter in px (defaults to 24). */
  size?: number
  /** Extra ring highlight when this night is focused. */
  emphasized?: boolean
  /** Mark actor as already logged in the current night phase. */
  logged?: boolean
  /** Attach standard data-testid for seating cards. */
  withTestId?: boolean
  className?: string
}

/**
 * Option A — 双环星月刻环 (Dual-Ring Celestial Engraved Seals):
 * Pale ivory parchment medallion (#FBF8F0) with fine antique-brass outer ring (#9C7A3C),
 * dashed mineral inner ring & top notch crescent/4-point star
 * (carmine #8E3B36 for First Night, smoked-sapphire #35536B for Other Nights).
 */
export function NightOrderBadge({
  kind,
  rank,
  size = 24,
  emphasized = false,
  logged = false,
  withTestId = true,
  className = '',
}: NightOrderBadgeProps) {
  const isFirst = kind === 'first'
  const ink = isFirst ? '#8E3B36' : '#35536B'
  const darkInk = isFirst ? '#6E2A26' : '#243A4D'
  const brass = '#9C7A3C'
  const paper = '#FBF8F0'
  const loggedSuffix = logged ? '（已记录）' : ''
  const label = `${isFirst ? `首夜第${rank}` : `次夜第${rank}`}${loggedSuffix}`
  const title = `${isFirst ? `首夜行动顺位：第 ${rank}` : `次夜行动顺位：第 ${rank}`}${loggedSuffix}`

  const isTwoDigit = rank >= 10
  const fontSize = Math.max(
    9,
    Math.round(size * (isTwoDigit ? 0.41 : 0.48)),
  )

  const ringClass = emphasized
    ? isFirst
      ? 'ring-2 ring-[#8e3b36]/35 shadow-[0_2px_6px_rgb(43_36_29_/_0.22)]'
      : 'ring-2 ring-[#35536b]/35 shadow-[0_2px_6px_rgb(43_36_29_/_0.22)]'
    : 'shadow-[0_1px_2px_rgb(43_36_29_/_0.14)]'

  return (
    <span
      data-testid={
        withTestId
          ? isFirst
            ? 'first-night-rank'
            : 'other-night-rank'
          : undefined
      }
      data-logged={logged ? 'true' : undefined}
      title={title}
      aria-label={label}
      className={`relative inline-flex shrink-0 select-none items-center justify-center rounded-full bg-[#FBF8F0] ${ringClass} ${className}`}
      style={{ width: size, height: size }}
    >
      <span
        className={`relative inline-flex size-full items-center justify-center ${
          logged ? 'opacity-55' : ''
        }`}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 32 32"
          className="pointer-events-none absolute inset-0 size-full"
        >
          <circle
            cx="16"
            cy="16"
            r="14.7"
            fill={paper}
            stroke={emphasized ? ink : brass}
            strokeWidth={emphasized ? 1.5 : 1.15}
          />
          <circle
            cx="16"
            cy="16"
            r="12.1"
            fill="none"
            stroke={ink}
            strokeWidth="0.85"
            strokeOpacity="0.6"
            strokeDasharray="2.2 1.8"
          />
          <circle cx="16" cy="4.3" r="3.4" fill={paper} />
          {isFirst ? (
            <path
              d="M17.1 2.2a2.5 2.5 0 1 0 0 4.5 2.0 2.0 0 1 1 0-4.5Z"
              fill={ink}
            />
          ) : (
            <path
              d="M16 1.7l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7Z"
              fill={ink}
            />
          )}
        </svg>
        <span
          className="font-manuscript relative z-10 translate-y-[1px] font-bold leading-none tabular-nums"
          style={{
            fontSize,
            color: darkInk,
          }}
        >
          {rank}
        </span>
      </span>
      {logged && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-0.5 -bottom-0.5 z-20 flex size-[11px] items-center justify-center rounded-full border border-[#FBF8F0] bg-[var(--good)] text-[7px] font-bold leading-none text-white"
        >
          ✓
        </span>
      )}
    </span>
  )
}

/** Miniature vector Option A seal icon used inside the interactive 首夜/次夜 filter switcher. */
export function NightOrderCrestIcon({
  kind,
  size = 15,
}: {
  kind: NightOrderKind
  size?: number
}) {
  const isFirst = kind === 'first'
  const ink = isFirst ? '#8E3B36' : '#35536B'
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
        fill="#FBF8F0"
        stroke="#C9A96E"
        strokeWidth="1.25"
      />
      <circle
        cx="10"
        cy="10"
        r="7.1"
        fill="none"
        stroke={ink}
        strokeWidth="0.65"
        strokeOpacity="0.55"
        strokeDasharray="1.8 1.5"
      />
      {isFirst ? (
        <path
          d="M11.2 5.4a4.6 4.6 0 1 0 0 9.2 3.7 3.7 0 1 1 0-9.2Z"
          fill={ink}
        />
      ) : (
        <path
          d="M10 4.8l1.25 3.95L15.2 10l-3.95 1.25L10 15.2l-1.25-3.95L4.8 10l3.95-1.25Z"
          fill={ink}
        />
      )}
    </svg>
  )
}
