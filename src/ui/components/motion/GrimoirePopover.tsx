import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, useIsPresent } from 'motion/react'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import {
  MOTION_SPRINGS,
  motionExitTransition,
  motionSpring,
} from '../../lib/motionPrefs'
import {
  computePopoverPosition,
  type PopoverAlign,
  type PopoverPositionResult,
} from '../../lib/popoverPosition'

export interface GrimoirePopoverProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  triggerRef: RefObject<HTMLElement | null>
  align?: PopoverAlign
  offsetPx?: number
  widthClassName?: string
  panelClassName?: string
  zIndexClass?: string
  role?: 'menu' | 'dialog'
  ariaLabel: string
  testId?: string
  children: ReactNode
}

function usePopoverPosition(
  triggerRef: RefObject<HTMLElement | null>,
  panelRef: RefObject<HTMLDivElement | null>,
  align: PopoverAlign,
  offsetPx: number,
): PopoverPositionResult {
  const [pos, setPos] = useState<PopoverPositionResult>(() => ({
    top: -9999,
    left: -9999,
    placement: 'bottom',
    transformOrigin: align === 'left' ? 'top left' : 'top right',
  }))

  const measure = useCallback(() => {
    const triggerEl = triggerRef.current
    const panelEl = panelRef.current
    if (!triggerEl || !panelEl) return
    const anchor = triggerEl.getBoundingClientRect()
    const next = computePopoverPosition(
      anchor,
      { width: panelEl.offsetWidth, height: panelEl.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
      { align, offsetPx },
    )
    setPos((prev) =>
      prev.top === next.top &&
      prev.left === next.left &&
      prev.placement === next.placement &&
      prev.transformOrigin === next.transformOrigin
        ? prev
        : next,
    )
  }, [triggerRef, panelRef, align, offsetPx])

  useLayoutEffect(() => {
    measure()
    const onViewportChange = () => measure()
    window.addEventListener('resize', onViewportChange)
    window.addEventListener('scroll', onViewportChange, {
      capture: true,
      passive: true,
    })
    const ro =
      typeof ResizeObserver !== 'undefined' && panelRef.current
        ? new ResizeObserver(onViewportChange)
        : null
    if (ro && panelRef.current) ro.observe(panelRef.current)
    return () => {
      window.removeEventListener('resize', onViewportChange)
      window.removeEventListener('scroll', onViewportChange, true)
      ro?.disconnect()
    }
  }, [measure, panelRef])

  return pos
}

function GrimoirePopoverSurface({
  onOpenChange,
  triggerRef,
  align = 'right',
  offsetPx = 6,
  widthClassName = 'w-56',
  panelClassName = '',
  zIndexClass = 'z-50',
  role = 'menu',
  ariaLabel,
  testId,
  children,
}: Omit<GrimoirePopoverProps, 'open'>) {
  const isPresent = useIsPresent()
  const motionOn = useMotionEnabled()
  const panelRef = useRef<HTMLDivElement | null>(null)
  const onOpenChangeRef = useRef(onOpenChange)
  const pos = usePopoverPosition(triggerRef, panelRef, align, offsetPx)

  useEffect(() => {
    onOpenChangeRef.current = onOpenChange
  }, [onOpenChange])

  useEffect(() => {
    if (!isPresent) return
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null
      if (!target) return
      if (
        panelRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return
      }
      onOpenChangeRef.current(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      onOpenChangeRef.current(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [isPresent, triggerRef])

  const enterOffsetY = pos.placement === 'bottom' ? -4 : 4
  const exitOffsetY = pos.placement === 'bottom' ? -3 : 3

  return (
    <motion.div
      ref={panelRef}
      data-motion-managed="true"
      data-testid={testId}
      role={role}
      aria-label={ariaLabel}
      style={{
        position: 'fixed',
        top: pos.top,
        left: pos.left,
        transformOrigin: pos.transformOrigin,
      }}
      initial={
        motionOn ? { opacity: 0, scale: 0.96, y: enterOffsetY } : false
      }
      animate={{ opacity: 1, scale: 1, y: 0, pointerEvents: 'auto' }}
      exit={
        motionOn
          ? {
              opacity: 0,
              scale: 0.97,
              y: exitOffsetY,
              pointerEvents: 'none',
              transition: motionExitTransition(true, 0.14),
            }
          : { opacity: 0, pointerEvents: 'none' }
      }
      transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
      className={`${zIndexClass} ${widthClassName} rounded-[2px] border border-[var(--brass)]/70 bg-[var(--bg-elevated)] p-1.5 shadow-[inset_0_0_0_1px_rgba(251,248,240,0.72),0_10px_24px_rgba(32,24,16,0.14)] outline-none ${panelClassName}`.trim()}
    >
      {children}
    </motion.div>
  )
}

/**
 * Portal-mounted 1px copperplate popover anchored to its trigger corner,
 * with snappy GPU entrance, accelerated exit, and outside/Escape dismissal.
 */
export function GrimoirePopover({ open, ...rest }: GrimoirePopoverProps) {
  if (typeof document === 'undefined') return null
  return createPortal(
    <AnimatePresence>
      {open ? <GrimoirePopoverSurface key="popover-surface" {...rest} /> : null}
    </AnimatePresence>,
    document.body,
  )
}
