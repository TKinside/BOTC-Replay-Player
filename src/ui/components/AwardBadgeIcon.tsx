import type { CSSProperties } from 'react'
import type { AwardIconId } from '@/domain'
import { AWARD_ICON_PATHS, normalizeAwardIcon } from '@/lib/awardIcons'

export interface AwardBadgeIconProps {
  icon?: AwardIconId
  size?: number
  className?: string
  style?: CSSProperties
}

/** Copperplate line SVG icon for custom awards, sharing vector paths with Canvas export. */
export function AwardBadgeIcon({
  icon,
  size = 14,
  className = '',
  style,
}: AwardBadgeIconProps) {
  const paths = AWARD_ICON_PATHS[normalizeAwardIcon(icon)]
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`.trim()}
      style={style}
    >
      {paths.map((d, idx) => (
        <path key={idx} d={d} />
      ))}
    </svg>
  )
}
