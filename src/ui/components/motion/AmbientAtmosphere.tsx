import { useEffect, useRef } from 'react'
import { motion } from 'motion/react'
import { useAmbientRuntime } from '../../hooks/useAmbientRuntime'
import {
  AMBIENT_DUST_COUNT,
  AMBIENT_DUST_MAX_DPR,
  createDustMotes,
  stepDustMote,
  type DustMote,
} from '../../lib/ambientMotion'

/**
 * Full-viewport desktop-only ambient atmosphere:
 * 1. A sparse Canvas layer of drifting warm-gold dust motes.
 * 2. A soft warm candlelight vignette along the four corners.
 * Automatically unmounts below 1024px or in narrative/off modes, and pauses when
 * modals open or the tab becomes hidden.
 */
export function AmbientAtmosphere() {
  const flags = useAmbientRuntime()
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const motesRef = useRef<DustMote[]>([])

  useEffect(() => {
    if (!flags.showDesktopAtmosphere) return
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let width = window.innerWidth
    let height = window.innerHeight

    const syncCanvasSize = () => {
      const nextW = window.innerWidth
      const nextH = window.innerHeight
      const dpr = Math.min(window.devicePixelRatio || 1, AMBIENT_DUST_MAX_DPR)
      width = Math.max(1, nextW)
      height = Math.max(1, nextH)
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      if (motesRef.current.length === 0) {
        motesRef.current = createDustMotes(AMBIENT_DUST_COUNT, width, height)
      }
    }

    const drawMotes = () => {
      ctx.clearRect(0, 0, width, height)
      for (const mote of motesRef.current) {
        const twinkle = 0.72 + 0.28 * Math.sin(mote.phase)
        const alpha = mote.baseAlpha * twinkle
        const grad = ctx.createRadialGradient(
          mote.x,
          mote.y,
          0,
          mote.x,
          mote.y,
          mote.radius * 2.2,
        )
        grad.addColorStop(0, `rgba(224, 190, 122, ${alpha.toFixed(3)})`)
        grad.addColorStop(0.55, `rgba(196, 158, 86, ${(alpha * 0.55).toFixed(3)})`)
        grad.addColorStop(1, 'rgba(196, 158, 86, 0)')
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.arc(mote.x, mote.y, mote.radius * 2.2, 0, Math.PI * 2)
        ctx.fill()
      }
    }

    syncCanvasSize()
    drawMotes()

    window.addEventListener('resize', syncCanvasSize, { passive: true })

    if (!flags.runDustCanvas) {
      return () => {
        window.removeEventListener('resize', syncCanvasSize)
      }
    }

    let rafId = 0
    let lastTime = performance.now()

    const tick = (now: number) => {
      const dtSec = (now - lastTime) / 1000
      lastTime = now
      motesRef.current = motesRef.current.map((mote) =>
        stepDustMote(mote, dtSec, width, height),
      )
      drawMotes()
      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)

    return () => {
      window.cancelAnimationFrame(rafId)
      window.removeEventListener('resize', syncCanvasSize)
    }
  }, [flags.showDesktopAtmosphere, flags.runDustCanvas])

  if (!flags.showDesktopAtmosphere) {
    return null
  }

  return (
    <div
      data-testid="ambient-atmosphere"
      data-ambient-paused={flags.paused ? 'true' : 'false'}
      aria-hidden="true"
      className="pointer-events-none select-none"
    >
      <canvas
        ref={canvasRef}
        data-testid="ambient-dust-canvas"
        className="pointer-events-none fixed inset-0 z-[1] h-full w-full"
      />
      <motion.div
        data-testid="ambient-candle-vignette"
        className="pointer-events-none fixed inset-0 z-[25]"
        style={{
          background:
            'radial-gradient(ellipse 84% 78% at 50% 48%, transparent 56%, rgba(92, 62, 30, 0.075) 84%, rgba(48, 32, 18, 0.13) 100%)',
        }}
        initial={{ opacity: 0.72 }}
        animate={
          flags.runCandleVignette
            ? { opacity: [0.68, 1, 0.76, 0.94, 0.68] }
            : { opacity: 0.72 }
        }
        transition={
          flags.runCandleVignette
            ? { duration: 7.5, repeat: Infinity, ease: 'easeInOut' }
            : { duration: 0.25 }
        }
      />
    </div>
  )
}
