import { useEffect, useRef } from 'react'
import { motion } from 'motion/react'
import { useAmbientRuntime } from '../../hooks/useAmbientRuntime'
import {
  AMBIENT_DUST_COUNT,
  AMBIENT_DUST_MAX_DPR,
  createDustMotes,
  type DustMote,
} from '../../lib/ambientMotion'

/** Pre-rendered offscreen radial dust mote sprite size in CSS pixels. */
const MOTE_SPRITE_SIZE = 64
/** Target ~28fps redraw cadence for serene warm-gold drifting dust motes. */
const TARGET_FRAME_INTERVAL_MS = 36

let cachedMoteSprite: HTMLCanvasElement | null = null

function getMoteSprite(): HTMLCanvasElement | null {
  if (cachedMoteSprite) return cachedMoteSprite
  if (typeof document === 'undefined') return null
  const sprite = document.createElement('canvas')
  sprite.width = MOTE_SPRITE_SIZE
  sprite.height = MOTE_SPRITE_SIZE
  const sctx = sprite.getContext('2d')
  if (!sctx) return null
  const half = MOTE_SPRITE_SIZE / 2
  const grad = sctx.createRadialGradient(half, half, 0, half, half, half)
  grad.addColorStop(0, 'rgba(224, 190, 122, 1)')
  grad.addColorStop(0.55, 'rgba(196, 158, 86, 0.55)')
  grad.addColorStop(1, 'rgba(196, 158, 86, 0)')
  sctx.fillStyle = grad
  sctx.beginPath()
  sctx.arc(half, half, half, 0, Math.PI * 2)
  sctx.fill()
  cachedMoteSprite = sprite
  return sprite
}

function advanceDustMoteInPlace(
  mote: DustMote,
  dtSec: number,
  width: number,
  height: number,
): void {
  const safeDt = Number.isFinite(dtSec) ? Math.min(0.05, Math.max(0, dtSec)) : 0
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  const margin = mote.radius * 2 + 4

  let x = mote.x + mote.vx * safeDt
  let y = mote.y + mote.vy * safeDt
  const phase = (mote.phase + mote.twinkleSpeed * safeDt) % (Math.PI * 2)

  if (x < -margin) x = w + margin
  else if (x > w + margin) x = -margin

  if (y < -margin) y = h + margin
  else if (y > h + margin) y = -margin

  mote.x = x
  mote.y = y
  mote.phase = phase
}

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
    const sprite = getMoteSprite()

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
      if (!sprite) return
      const motes = motesRef.current
      for (let i = 0; i < motes.length; i += 1) {
        const mote = motes[i]!
        const twinkle = 0.72 + 0.28 * Math.sin(mote.phase)
        const alpha = mote.baseAlpha * twinkle
        const r = mote.radius * 2.2
        ctx.globalAlpha = alpha
        ctx.drawImage(sprite, mote.x - r, mote.y - r, r * 2, r * 2)
      }
      ctx.globalAlpha = 1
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
    let lastDrawTime = performance.now()

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick)
      const elapsedMs = now - lastDrawTime
      if (elapsedMs < TARGET_FRAME_INTERVAL_MS) return
      lastDrawTime = now
      const dtSec = elapsedMs / 1000
      const motes = motesRef.current
      for (let i = 0; i < motes.length; i += 1) {
        advanceDustMoteInPlace(motes[i]!, dtSec, width, height)
      }
      drawMotes()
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
