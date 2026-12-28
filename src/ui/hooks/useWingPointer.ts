import { useEffect, useState, type RefObject } from 'react'
import { useMotionValue, type MotionValue } from 'motion/react'

export type WingSide = 'left' | 'right'

export interface WingPointerState {
  side: WingSide | null
  leftX: MotionValue<number>
  leftY: MotionValue<number>
  rightX: MotionValue<number>
  rightY: MotionValue<number>
}

const OFF_STAGE_POS = -999

function hitTestCachedRect(
  rect: DOMRect | null,
  clientX: number,
  clientY: number,
): { x: number; y: number } | null {
  if (!rect || rect.width <= 0 || rect.height <= 0) return null
  if (
    clientX < rect.left ||
    clientX > rect.right ||
    clientY < rect.top ||
    clientY > rect.bottom
  ) {
    return null
  }
  return { x: clientX - rect.left, y: clientY - rect.top }
}

/**
 * Tracks fine-pointer hover coordinates inside the left/right etching wings
 * via cached DOMRects (updated via ResizeObserver + passive resize/scroll) and
 * a single rAF-coalesced passive pointermove listener — zero layout reads on pointermove.
 */
export function useWingPointer(
  leftRef: RefObject<HTMLDivElement | null>,
  rightRef: RefObject<HTMLDivElement | null>,
  enabled: boolean,
): WingPointerState {
  const [side, setSide] = useState<WingSide | null>(null)
  const leftX = useMotionValue(OFF_STAGE_POS)
  const leftY = useMotionValue(OFF_STAGE_POS)
  const rightX = useMotionValue(OFF_STAGE_POS)
  const rightY = useMotionValue(OFF_STAGE_POS)

  useEffect(() => {
    if (!enabled) {
      const clearId = window.requestAnimationFrame(() => setSide(null))
      return () => window.cancelAnimationFrame(clearId)
    }
    const fineHover =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(hover: hover) and (pointer: fine)').matches
    if (!fineHover) return

    let leftRect: DOMRect | null = null
    let rightRect: DOMRect | null = null
    let measureRafId = 0
    let rafId = 0
    let latestX = 0
    let latestY = 0

    const measureRects = () => {
      measureRafId = 0
      leftRect = leftRef.current ? leftRef.current.getBoundingClientRect() : null
      rightRect = rightRef.current ? rightRef.current.getBoundingClientRect() : null
    }

    const scheduleMeasure = () => {
      if (!measureRafId) {
        measureRafId = window.requestAnimationFrame(measureRects)
      }
    }

    // Initial rect capture outside pointermove hot path.
    measureRects()

    let resizeObserver: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(scheduleMeasure)
      if (leftRef.current) resizeObserver.observe(leftRef.current)
      if (rightRef.current) resizeObserver.observe(rightRef.current)
    }

    const flush = () => {
      rafId = 0
      const leftHit = hitTestCachedRect(leftRect, latestX, latestY)
      if (leftHit) {
        leftX.set(leftHit.x)
        leftY.set(leftHit.y)
        setSide((prev) => (prev === 'left' ? prev : 'left'))
        return
      }
      const rightHit = hitTestCachedRect(rightRect, latestX, latestY)
      if (rightHit) {
        rightX.set(rightHit.x)
        rightY.set(rightHit.y)
        setSide((prev) => (prev === 'right' ? prev : 'right'))
        return
      }
      setSide((prev) => (prev === null ? prev : null))
    }

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return
      latestX = e.clientX
      latestY = e.clientY
      if (!rafId) rafId = window.requestAnimationFrame(flush)
    }

    const clearHover = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId)
        rafId = 0
      }
      setSide((prev) => (prev === null ? prev : null))
    }

    window.addEventListener('pointermove', onPointerMove, { passive: true })
    window.addEventListener('resize', scheduleMeasure, { passive: true })
    window.addEventListener('scroll', scheduleMeasure, { passive: true, capture: true })
    document.documentElement.addEventListener('pointerleave', clearHover)
    window.addEventListener('blur', clearHover)
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId)
      if (measureRafId) window.cancelAnimationFrame(measureRafId)
      resizeObserver?.disconnect()
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('resize', scheduleMeasure)
      window.removeEventListener('scroll', scheduleMeasure, true)
      document.documentElement.removeEventListener('pointerleave', clearHover)
      window.removeEventListener('blur', clearHover)
    }
  }, [enabled, leftRef, leftX, leftY, rightRef, rightX, rightY])

  return { side: enabled ? side : null, leftX, leftY, rightX, rightY }
}
