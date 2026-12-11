import { motion } from 'motion/react'
import { motionTransition } from '../lib/motionPrefs'

/** Crisp 1.5px geometric 5-point star used for pinned scripts and library favorites. */
export function PinStarIcon({
  filled = false,
  className = 'size-3.5 shrink-0',
}: {
  filled?: boolean
  className?: string
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className={className}
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinejoin="round"
    >
      <path d="M8 1.6L9.9 5.5L14.2 6.1L11.1 9.1L11.8 13.4L8 11.4L4.2 13.4L4.9 9.1L1.8 6.1L6.1 5.5Z" />
    </svg>
  )
}

/** Smooth 90-degree rotating chevron for collapsible sections and accordion rows. */
export function DisclosureChevronIcon({
  open,
  motionOn,
  className = 'size-3 shrink-0',
}: {
  open: boolean
  motionOn: boolean
  className?: string
}) {
  return (
    <motion.svg
      aria-hidden="true"
      viewBox="0 0 12 12"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      initial={false}
      animate={{ rotate: open ? 90 : 0 }}
      transition={motionTransition(motionOn, 0.16)}
      style={{ transformOrigin: 'center' }}
    >
      <path d="M4.25 2.5L7.75 6L4.25 9.5" />
    </motion.svg>
  )
}

/** Crisp 6-dot vertical drafting grip handle for draggable timeline rows. */
export function DragGripIcon({
  className = 'size-3.5 shrink-0',
}: {
  className?: string
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 12 16"
      className={className}
      fill="currentColor"
    >
      <circle cx="4" cy="3.5" r="1.05" />
      <circle cx="8" cy="3.5" r="1.05" />
      <circle cx="4" cy="8" r="1.05" />
      <circle cx="8" cy="8" r="1.05" />
      <circle cx="4" cy="12.5" r="1.05" />
      <circle cx="8" cy="12.5" r="1.05" />
    </svg>
  )
}

/** Crisp 1.5px geometric warning triangle for impairment and alert banners. */
export function AlertTriangleIcon({
  className = 'size-3.5 shrink-0',
}: {
  className?: string
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M8 2.2L14.2 13.2H1.8L8 2.2Z" />
      <path d="M8 6.4V9.4" />
      <circle cx="8" cy="11.4" r="0.6" fill="currentColor" stroke="none" />
    </svg>
  )
}
