import { useState, type CSSProperties } from 'react'
import type { NightOrderKind } from '@/lib/nightOrder'

const FIRST_NIGHT_CREST = `${import.meta.env.BASE_URL}icons/first-night-crest.webp?v=2`
const OTHER_NIGHT_CREST = `${import.meta.env.BASE_URL}icons/other-night-crest.webp?v=3`

interface NightOrderBadgeProps {
  kind: NightOrderKind
  rank: number
  /** Outer medallion diameter in px (defaults to 24). */
  size?: number
  /** Extra glow highlight when this night is focused. */
  emphasized?: boolean
  /** Attach standard data-testid for seating cards. */
  withTestId?: boolean
  className?: string
}

/**
 * Bright cloisonné enamel medallion for night action order, harmonized with the warm parchment role discs:
 * - First Night: luminous ruby-coral enamel framed in warm champagne-gold filigree.
 * - Other Nights: luminous jade-emerald enamel framed in matching warm champagne-gold filigree.
 */
export function NightOrderBadge({
  kind,
  rank,
  size = 24,
  emphasized = false,
  withTestId = true,
  className = '',
}: NightOrderBadgeProps) {
  const [imgFailed, setImgFailed] = useState(false)
  const isFirst = kind === 'first'
  const src = isFirst ? FIRST_NIGHT_CREST : OTHER_NIGHT_CREST
  const label = isFirst ? `首夜第${rank}` : `次夜第${rank}`
  const title = isFirst ? `首夜行动顺位：第 ${rank}` : `次夜行动顺位：第 ${rank}`

  // Keep 2-digit ranks (10+) neatly centered inside the inner enamel jewel
  const isTwoDigit = rank >= 10
  const fontSize = Math.max(
    9,
    Math.round(size * (isTwoDigit ? 0.37 : 0.44)),
  )

  const fallbackBg: CSSProperties = isFirst
    ? {
        background:
          'radial-gradient(circle at 38% 30%, #fb7185 0%, #e11d48 64%, #be123c 100%)',
        boxShadow:
          'inset 0 0 0 2px #f5e2ba, 0 1px 3px rgba(0,0,0,0.28)',
      }
    : {
        background:
          'radial-gradient(circle at 38% 30%, #34d399 0%, #10b981 64%, #059669 100%)',
        boxShadow:
          'inset 0 0 0 2px #f5e2ba, 0 1px 3px rgba(0,0,0,0.28)',
      }

  const ringClass = isFirst
    ? emphasized
      ? 'ring-1 ring-rose-400/90 shadow-[0_0_9px_rgba(244,63,94,0.45)]'
      : 'ring-1 ring-[#d8be89]/65 shadow-[0_1px_3px_rgba(0,0,0,0.28)]'
    : emphasized
      ? 'ring-1 ring-emerald-400/90 shadow-[0_0_9px_rgba(16,185,129,0.45)]'
      : 'ring-1 ring-[#d8be89]/65 shadow-[0_1px_3px_rgba(0,0,0,0.28)]'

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
      className={`relative inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full ${ringClass} ${className}`}
      style={{
        width: size,
        height: size,
        ...(imgFailed ? fallbackBg : {}),
      }}
    >
      {!imgFailed && (
        <img
          src={src}
          alt=""
          aria-hidden="true"
          width={size}
          height={size}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="pointer-events-none absolute inset-0 size-full scale-[1.03] rounded-full object-cover"
        />
      )}
      <span
        className="relative z-10 font-bold leading-none tabular-nums text-white"
        style={{
          fontSize,
          textShadow: isFirst
            ? '0 1px 2px rgba(120, 14, 34, 0.9), 0 0 3px rgba(120, 14, 34, 0.55)'
            : '0 1px 2px rgba(4, 78, 56, 0.92), 0 0 3px rgba(4, 78, 56, 0.55)',
        }}
      >
        {rank}
      </span>
    </span>
  )
}

/** Miniature bright crest icon used inside the interactive 首夜/次夜 focus switcher. */
export function NightOrderCrestIcon({
  kind,
  size = 15,
}: {
  kind: NightOrderKind
  size?: number
}) {
  const [imgFailed, setImgFailed] = useState(false)
  const isFirst = kind === 'first'
  const src = isFirst ? FIRST_NIGHT_CREST : OTHER_NIGHT_CREST

  return (
    <span
      aria-hidden="true"
      className="relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full shadow-[0_1px_2px_rgba(0,0,0,0.28)]"
      style={{
        width: size,
        height: size,
        background: isFirst
          ? 'radial-gradient(circle, #fb7185 0%, #e11d48 100%)'
          : 'radial-gradient(circle, #34d399 0%, #059669 100%)',
      }}
    >
      {!imgFailed && (
        <img
          src={src}
          alt=""
          width={size}
          height={size}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="size-full scale-[1.03] rounded-full object-cover"
        />
      )}
    </span>
  )
}
