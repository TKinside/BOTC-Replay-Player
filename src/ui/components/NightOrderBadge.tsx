import type { NightOrderKind } from '@/lib/nightOrder'
import { useLocale } from '../hooks/useLocale'

interface NightOrderBadgeProps {
  kind: NightOrderKind
  rank: number
  /** Outer medallion diameter in px (defaults to 24). */
  size?: number
  /** Extra ring highlight when this night is focused. */
  emphasized?: boolean
  /** Mark actor as already logged in the current night phase. */
  logged?: boolean
  /** Mark once-per-game ability as exhausted (dimmed with slash, no longer wakes). */
  exhausted?: boolean
  /** Mark ability as dynamically gained (stacked below main role badge with '+' seal). */
  gained?: boolean
  /** Optional localized role name for tooltip/aria-label. */
  roleLabel?: string
  /** Attach standard data-testid for seating cards. */
  withTestId?: boolean
  className?: string
}

/**
 * Clocktower Leaf-Diamond & Astrolabe Star-Diamond Brass Badges:
 * - First Night: carmine (#8E3B36) convex gothic ogive diamond with upturned gold crescent blade.
 * - Other Nights: smoked-sapphire (#35536B) 4-point astrolabe star-diamond with cardinal brass finials.
 * Zero gradients, zero colored glows, zero subpixel dashed fuzz.
 */
export function NightOrderBadge({
  kind,
  rank,
  size = 24,
  emphasized = false,
  logged = false,
  exhausted = false,
  gained = false,
  roleLabel,
  withTestId = true,
  className = '',
}: NightOrderBadgeProps) {
  const isFirst = kind === 'first'
  const bodyFill = isFirst
    ? emphasized
      ? '#862F2A'
      : '#8E3B36'
    : emphasized
      ? '#2B465D'
      : '#35536B'
  const rimStroke = emphasized ? '#E5C585' : '#C5A263'
  const ornamentFill = emphasized
    ? '#FBF6EC'
    : isFirst
      ? '#F2DCBA'
      : '#EED6A8'

  const { locale } = useLocale()
  const isEn = locale === 'en'
  const showLogged = logged && !exhausted
  const statusSuffix = exhausted
    ? isEn
      ? ' (Once-per-game used — will not wake)'
      : '（限次已用，不再唤醒）'
    : showLogged
      ? isEn
        ? ' (Logged)'
        : '（已记录）'
      : ''
  const roleSuffix = roleLabel
    ? isEn
      ? ` · ${gained ? 'Gained ' : ''}${roleLabel}`
      : ` · ${gained ? '获能 ' : ''}${roleLabel}`
    : gained
      ? isEn
        ? ' · Gained ability'
        : ' · 获得能力'
      : ''
  const label = `${
    isFirst
      ? isEn
        ? `First Night #${rank}`
        : `首夜第${rank}`
      : isEn
        ? `Other Night #${rank}`
        : `次夜第${rank}`
  }${roleSuffix}${statusSuffix}`
  const title = `${
    isFirst
      ? isEn
        ? `First Night Order: #${rank}`
        : `首夜行动顺位：第 ${rank}`
      : isEn
        ? `Other Nights Order: #${rank}`
        : `次夜行动顺位：第 ${rank}`
  }${roleSuffix}${statusSuffix}`

  const isTwoDigit = rank >= 10
  const fontSize = Math.max(
    9,
    Math.round(size * (isTwoDigit ? 0.37 : 0.44)),
  )

  const dropShadowClass = emphasized
    ? 'drop-shadow-[0_2px_4px_rgb(43_36_29_/_0.34)]'
    : 'drop-shadow-[0_1px_1.5px_rgb(43_36_29_/_0.26)]'

  return (
    <span
      data-testid={
        withTestId
          ? isFirst
            ? 'first-night-rank'
            : 'other-night-rank'
          : undefined
      }
      data-logged={showLogged ? 'true' : undefined}
      data-exhausted={exhausted ? 'true' : undefined}
      data-gained={gained ? 'true' : undefined}
      title={title}
      aria-label={label}
      className={`relative inline-flex shrink-0 select-none items-center justify-center ${className}`}
      style={{ width: size, height: size }}
    >
      <span
        className={`relative inline-flex size-full items-center justify-center ${
          exhausted
            ? 'opacity-40 grayscale'
            : showLogged
              ? 'opacity-55 saturate-75'
              : ''
        }`}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 36 36"
          className={`pointer-events-none absolute inset-0 size-full overflow-visible ${dropShadowClass}`}
        >
          {isFirst ? (
            <>
              <path
                d="M18 1.8 Q28.8 7.2 34.2 18 Q28.8 28.8 18 34.2 Q7.2 28.8 1.8 18 Q7.2 7.2 18 1.8 Z"
                fill={bodyFill}
                stroke={rimStroke}
                strokeWidth={emphasized ? 2.1 : 1.75}
                strokeLinejoin="miter"
                strokeMiterlimit={3}
              />
              <path
                d="M18 5.0 Q26.6 9.4 31.0 18 Q26.6 26.6 18 31.0 Q9.4 26.6 5.0 18 Q9.4 9.4 18 5.0 Z"
                fill="none"
                stroke="#E8CFA0"
                strokeWidth="0.7"
                strokeOpacity="0.42"
              />
              <path
                d="M12.6 6.8 Q18 12.8 23.4 6.8 Q18 9.4 12.6 6.8 Z"
                fill={ornamentFill}
              />
              <path
                d="M18 28.8 L19.1 29.9 L18 31.0 L16.9 29.9 Z"
                fill={ornamentFill}
                fillOpacity="0.82"
              />
            </>
          ) : (
            <>
              <path
                d="M18 1.0 L21.8 6.4 Q28.2 7.8 29.6 14.2 L35.0 18 L29.6 21.8 Q28.2 28.2 21.8 29.6 L18 35.0 L14.2 29.6 Q7.8 28.2 6.4 21.8 L1.0 18 L6.4 14.2 Q7.8 7.8 14.2 6.4 Z"
                fill={bodyFill}
                stroke={rimStroke}
                strokeWidth={emphasized ? 2.1 : 1.75}
                strokeLinejoin="miter"
                strokeMiterlimit={3}
              />
              <path
                d="M18 5.2 Q26.4 9.6 30.8 18 Q26.4 26.4 18 30.8 Q9.6 26.4 5.2 18 Q9.6 9.6 18 5.2 Z"
                fill="none"
                stroke="#DFC492"
                strokeWidth="0.7"
                strokeOpacity="0.45"
              />
              <path
                d="M18 3.6 L18.9 5.4 L18 6.3 L17.1 5.4 Z M18 32.4 L18.9 30.6 L18 29.7 L17.1 30.6 Z M3.6 18 L5.4 17.1 L6.3 18 L5.4 18.9 Z M32.4 18 L30.6 17.1 L29.7 18 L30.6 18.9 Z"
                fill={ornamentFill}
                fillOpacity="0.9"
              />
            </>
          )}
          {exhausted && (
            <g aria-hidden="true">
              <line
                x1="7"
                y1="29"
                x2="29"
                y2="7"
                stroke="#2B241D"
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeOpacity="0.65"
              />
              <line
                x1="7"
                y1="29"
                x2="29"
                y2="7"
                stroke="#FBF6EC"
                strokeWidth="1.45"
                strokeLinecap="round"
                strokeOpacity="0.95"
              />
            </g>
          )}
        </svg>
        <span
          className={`font-manuscript relative z-10 font-semibold leading-none tabular-nums ${
            isFirst ? 'translate-y-[1.5px]' : ''
          }`}
          style={{
            fontSize,
            color: emphasized && !exhausted ? '#FFFFFF' : '#FBF6EC',
          }}
        >
          {rank}
        </span>
      </span>
      {gained && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute -bottom-0.5 z-20 flex size-[10px] items-center justify-center rounded-full border border-[#FBF8F0] bg-[var(--brass)] text-[8px] font-bold leading-none text-[#FBF8F0] ${
            showLogged ? '-left-0.5' : '-right-0.5'
          }`}
        >
          +
        </span>
      )}
      {showLogged && (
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

/** Pure currentColor Gothic celestial glyph used inside 首夜/次夜 filter switcher buttons. */
export function NightOrderCrestIcon({
  kind,
  size = 14,
  className = '',
}: {
  kind: NightOrderKind
  size?: number
  className?: string
}) {
  const isFirst = kind === 'first'
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      className={`shrink-0 ${className}`}
    >
      {isFirst ? (
        <>
          <path
            d="M10.8 2.4 A5.6 5.6 0 1 0 13.6 11.2 A4.6 4.6 0 0 1 10.8 2.4 Z"
            fill="currentColor"
          />
          <path
            d="M12.3 3.3 L12.9 4.5 L14.1 5.1 L12.9 5.7 L12.3 6.9 L11.7 5.7 L10.5 5.1 L11.7 4.5 Z"
            fill="currentColor"
          />
        </>
      ) : (
        <path
          d="M8 1.2 L9.7 6.3 L14.8 8 L9.7 9.7 L8 14.8 L6.3 9.7 L1.2 8 L6.3 6.3 Z"
          fill="currentColor"
        />
      )}
    </svg>
  )
}
