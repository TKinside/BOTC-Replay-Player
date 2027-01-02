import { useLocale } from '../hooks/useLocale'

export type ShroudBadgeVariant = 'dead' | 'fake-dead' | 'living-corpse'

/**
 * Pure-vector Gothic swallowtail death shroud badge inspired by Townsquare's
 * classic draped black shroud, scaled cleanly for both status cards and seating tokens.
 * Supports three visually distinct states:
 * - `dead`: solid charcoal draped shroud (true death)
 * - `fake-dead`: dashed hollow smoked-sapphire/bronze shroud (really alive, appears dead)
 * - `living-corpse`: matte carmine & twilight-violet double-ring inverted shroud (really dead, appears alive)
 */
export function ShroudBadge({
  size = 'sm',
  variant = 'dead',
  className = '',
  title,
}: {
  size?: 'inline' | 'sm' | 'md' | 'xs'
  variant?: ShroudBadgeVariant
  className?: string
  title?: string
}) {
  const { locale } = useLocale()
  const resolvedTitle =
    title ??
    (variant === 'fake-dead'
      ? locale === 'en'
        ? 'Fake Dead (Really Alive · Appears Dead)'
        : '假死（真实存活 · 广场显死）'
      : variant === 'living-corpse'
        ? locale === 'en'
          ? 'Living Corpse (Really Dead · Appears Alive)'
          : '活尸（真实死亡 · 广场显活）'
        : locale === 'en'
          ? 'Dead (Shroud)'
          : '已死亡（帷幕标记）')
  const dims =
    size === 'inline'
      ? { w: 11, h: 16 }
      : size === 'xs'
        ? { w: 12, h: 18 }
        : size === 'md'
          ? { w: 24, h: 35 }
          : { w: 18, h: 26 }

  if (variant === 'fake-dead') {
    const shadowClass =
      size === 'inline'
        ? 'drop-shadow-[0_1px_1.5px_rgb(53_83_107_/_0.25)]'
        : 'drop-shadow-[0_1.5px_2.5px_rgb(53_83_107_/_0.32)]'
    return (
      <svg
        data-testid="shroud-badge"
        data-shroud-variant="fake-dead"
        role="img"
        aria-label={resolvedTitle}
        width={dims.w}
        height={dims.h}
        viewBox="0 0 36 52"
        fill="none"
        className={`pointer-events-none select-none ${shadowClass} ${className}`}
      >
        {/* Dashed hollow header band (smoked sapphire + bronze) */}
        <path
          d="M3 1.5h30l1 9.5H2L3 1.5Z"
          fill="rgba(53, 83, 107, 0.16)"
          stroke="#35536B"
          strokeWidth="1.9"
          strokeDasharray="4 2.5"
          strokeLinejoin="round"
        />
        {/* Hollow dashed swallowtail body */}
        <path
          d="M2.5 11h31v38.5L18 37.8 2.5 49.5V11Z"
          fill="rgba(246, 241, 229, 0.58)"
          stroke="#35536B"
          strokeWidth="2.1"
          strokeDasharray="4.5 2.8"
          strokeLinejoin="round"
        />
        {/* Inner bronze ghost ring signaling truly alive */}
        <circle
          cx="18"
          cy="24.5"
          r="5.6"
          fill="rgba(156, 122, 60, 0.12)"
          stroke="#9C7A3C"
          strokeWidth="1.9"
          strokeDasharray="3.2 2"
        />
        <circle cx="18" cy="24.5" r="1.8" fill="#35536B" fillOpacity="0.82" />
      </svg>
    )
  }

  if (variant === 'living-corpse') {
    const shadowClass =
      size === 'inline'
        ? 'drop-shadow-[0_1px_1.5px_rgb(90_32_63_/_0.35)]'
        : 'drop-shadow-[0_2px_3px_rgb(90_32_63_/_0.45)]'
    return (
      <svg
        data-testid="shroud-badge"
        data-shroud-variant="living-corpse"
        role="img"
        aria-label={resolvedTitle}
        width={dims.w}
        height={dims.h}
        viewBox="0 0 36 52"
        fill="none"
        className={`pointer-events-none select-none ${shadowClass} ${className}`}
      >
        {/* Crimson-violet inverted header band */}
        <path
          d="M3 1.5h30l1 9.5H2L3 1.5Z"
          fill="#6C2243"
          stroke="#3E1126"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path d="M4.5 4.2h27" stroke="#D9A3B8" strokeWidth="0.9" strokeOpacity="0.7" />
        {/* Deep plum-carmine inverted swallowtail body */}
        <path
          d="M2.5 11h31v38.5L18 37.8 2.5 49.5V11Z"
          fill="#4A1A36"
          stroke="#8E3B36"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
        {/* Double-ring crest & inverted mark */}
        <circle
          cx="18"
          cy="24.2"
          r="8.2"
          stroke="#E5B7C8"
          strokeWidth="1.35"
          strokeOpacity="0.88"
        />
        <circle
          cx="18"
          cy="24.2"
          r="4.6"
          stroke="#D67B75"
          strokeWidth="1.35"
          strokeDasharray="2.5 1.8"
        />
        <path
          d="M14.5 20.8 21.5 27.6M21.5 20.8 14.5 27.6"
          stroke="#FBF8F0"
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeOpacity="0.92"
        />
      </svg>
    )
  }

  const shadowClass =
    size === 'inline'
      ? 'drop-shadow-[0_1px_1.5px_rgb(20_16_12_/_0.32)]'
      : 'drop-shadow-[0_2px_3px_rgb(20_16_12_/_0.42)]'

  return (
    <svg
      data-testid="shroud-badge"
      data-shroud-variant="dead"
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
