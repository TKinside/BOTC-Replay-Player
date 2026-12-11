import { useLocale } from '../hooks/useLocale'

/**
 * Pure-vector Gothic swallowtail death shroud badge inspired by Townsquare's
 * classic draped black shroud, scaled cleanly for both status cards and seating tokens.
 */
export function ShroudBadge({
  size = 'sm',
  className = '',
  title,
}: {
  size?: 'inline' | 'sm' | 'md' | 'xs'
  className?: string
  title?: string
}) {
  const { locale } = useLocale()
  const resolvedTitle =
    title ?? (locale === 'en' ? 'Dead (Shroud)' : '已死亡（帷幕标记）')
  const dims =
    size === 'inline'
      ? { w: 11, h: 16 }
      : size === 'xs'
        ? { w: 12, h: 18 }
        : size === 'md'
          ? { w: 24, h: 35 }
          : { w: 18, h: 26 }

  const shadowClass =
    size === 'inline'
      ? 'drop-shadow-[0_1px_1.5px_rgb(20_16_12_/_0.32)]'
      : 'drop-shadow-[0_2px_3px_rgb(20_16_12_/_0.42)]'

  return (
    <svg
      data-testid="shroud-badge"
      role="img"
      aria-label={resolvedTitle}
      width={dims.w}
      height={dims.h}
      viewBox="0 0 36 52"
      fill="none"
      className={`pointer-events-none select-none ${shadowClass} ${className}`}
    >
      {/* Top folded header band */}
      <path
        d="M3 1.5h30l1 9.5H2L3 1.5Z"
        fill="#444246"
        stroke="#151417"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path d="M4.5 4h27" stroke="#6d696f" strokeWidth="0.9" strokeOpacity="0.7" />
      {/* Draped swallowtail body */}
      <path
        d="M2.5 11h31v38.5L18 37.8 2.5 49.5V11Z"
        fill="#1b191d"
        stroke="#0e0d10"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Engraved Gothic filigree scroll */}
      <path
        d="M8.5 15.5c5.8-1.4 13.4-1.2 19 0.8M25 24.8a8.2 8.2 0 1 1-11.8-6.4c3.4-1.5 7.4 0.3 8.1 3.7 0.5 2.7-1.6 5.1-4.3 4.8-2.1-0.2-3.4-2.1-2.8-4.1"
        stroke="#8d8992"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeOpacity="0.82"
      />
      <path
        d="M7.5 31.5c2.1 2.2 4.4 4.2 5.4 7.8M28.5 31.2c-2 2.4-4 4.4-5 7.9"
        stroke="#78747d"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeOpacity="0.68"
      />
    </svg>
  )
}
