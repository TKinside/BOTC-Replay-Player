import { useCallback, useEffect, useState, type JSX, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { useMotionLevel } from '../../hooks/useMotionLevel'
import { MOTION_EASE, MOTION_EASE_OUT_EXPO } from '../../lib/motionPrefs'
import type { FolioBindingPalette } from '../../lib/folioTheme'

export interface FolioBookStageProps {
  /** Stable key identifying the currently opened folio (e.g. storyteller handle). */
  folioKey: string
  binding: FolioBindingPalette
  coverTitle: string
  coverSubtitle?: string
  coverMeta?: string
  coverAvatar?: ReactNode
  children: ReactNode
}

const COVER_FLAP_DURATION_SEC = 0.48
const COVER_FLAP_SAFETY_UNMOUNT_MS = 680

interface FolioBookStageInnerProps {
  binding: FolioBindingPalette
  coverTitle: string
  coverSubtitle?: string
  coverMeta?: string
  coverAvatar?: ReactNode
  children: ReactNode
}

function BrassCornerMarks() {
  return (
    <>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-2 left-2 h-2 w-2 border-t border-l"
        style={{ borderColor: 'rgb(156 122 60 / 0.4)' }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-2 right-2 h-2 w-2 border-t border-r"
        style={{ borderColor: 'rgb(156 122 60 / 0.4)' }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-2 left-2 h-2 w-2 border-b border-l"
        style={{ borderColor: 'rgb(156 122 60 / 0.4)' }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-2 bottom-2 h-2 w-2 border-r border-b"
        style={{ borderColor: 'rgb(156 122 60 / 0.4)' }}
      />
    </>
  )
}

function DraftingCompassMark({ stroke }: { stroke: string }) {
  return (
    <svg
      aria-hidden="true"
      width="56"
      height="56"
      viewBox="0 0 56 56"
      fill="none"
      className="pointer-events-none shrink-0"
    >
      <circle cx="28" cy="28" r="24" stroke={stroke} strokeWidth="0.85" strokeOpacity="0.45" />
      <circle cx="28" cy="28" r="15" stroke={stroke} strokeWidth="0.75" strokeOpacity="0.32" />
      <path
        d="M28 1v8M28 47v8M1 28h8M47 28h8"
        stroke={stroke}
        strokeWidth="0.85"
        strokeOpacity="0.55"
      />
      <path
        d="M28 21v14M21 28h14"
        stroke={stroke}
        strokeWidth="0.75"
        strokeOpacity="0.4"
      />
      <circle cx="28" cy="28" r="1.5" fill={stroke} fillOpacity="0.65" />
    </svg>
  )
}

function FolioCoverFlap({
  binding,
  coverTitle,
  coverSubtitle,
  coverMeta,
  coverAvatar,
  onComplete,
}: {
  binding: FolioBindingPalette
  coverTitle: string
  coverSubtitle?: string
  coverMeta?: string
  coverAvatar?: ReactNode
  onComplete: () => void
}) {
  useEffect(() => {
    const timer = window.setTimeout(onComplete, COVER_FLAP_SAFETY_UNMOUNT_MS)
    return () => window.clearTimeout(timer)
  }, [onComplete])

  const faceFadeTransition = {
    opacity: {
      duration: COVER_FLAP_DURATION_SEC,
      times: [0, 0.72, 1],
      ease: 'linear' as const,
    },
  }

  return (
    <motion.div
      aria-hidden="true"
      data-testid="folio-cover-flap"
      data-motion-managed="true"
      initial={{ rotateY: 0 }}
      animate={{ rotateY: -162 }}
      transition={{
        duration: COVER_FLAP_DURATION_SEC,
        ease: MOTION_EASE_OUT_EXPO,
      }}
      onAnimationComplete={onComplete}
      style={{
        transformOrigin: 'left center',
        transformStyle: 'preserve-3d',
        willChange: 'transform',
      }}
      className="pointer-events-none absolute inset-0 z-20"
    >
      {/* Front architectural vellum cover */}
      <motion.div
        initial={{ opacity: 1, z: 0.5 }}
        animate={{ opacity: [1, 1, 0], z: 0.5 }}
        transition={faceFadeTransition}
        className="folio-cloth-texture absolute inset-0 flex flex-col items-center justify-center overflow-hidden rounded-[2px] border px-8 py-10 text-center"
        style={{
          backgroundColor: binding.coverBg,
          borderColor: binding.coverEdge,
          backfaceVisibility: 'hidden',
          WebkitBackfaceVisibility: 'hidden',
          boxShadow:
            'inset 0 0 0 1px rgb(251 248 240 / 0.8), 8px 14px 28px -14px rgb(43 36 29 / 0.18)',
        }}
      >
        {/* Thin 3px left mineral spine accent bar */}
        <div
          className="pointer-events-none absolute inset-y-0 left-0 w-[3px]"
          style={{ backgroundColor: binding.spineBg }}
        />

        {/* Quiet 1px inset architectural drafting border */}
        <div
          className="pointer-events-none absolute inset-4 left-6 rounded-[1px] border"
          style={{ borderColor: binding.foilBorder }}
        />

        {/* Cover plate */}
        <div className="relative z-10 flex max-w-md flex-col items-center gap-2.5 pl-2">
          <DraftingCompassMark stroke={binding.foilInk} />

          {coverAvatar ? (
            <div
              className="rounded-full border p-0.5"
              style={{ borderColor: binding.foilBorder }}
            >
              {coverAvatar}
            </div>
          ) : null}

          <div
            className="font-manuscript text-2xl font-semibold tracking-wide"
            style={{ color: binding.coverText }}
          >
            {coverTitle}
          </div>

          <span
            className="h-px w-16"
            style={{ backgroundColor: binding.foilBorder }}
          />

          {coverSubtitle ? (
            <div
              className="text-xs tracking-wide"
              style={{ color: binding.coverMuted }}
            >
              {coverSubtitle}
            </div>
          ) : null}

          {coverMeta ? (
            <div
              className="text-[11px] tracking-wider"
              style={{ color: binding.foilInk }}
            >
              {coverMeta}
            </div>
          ) : null}
        </div>
      </motion.div>

      {/* Back face: warm cream endpaper lining */}
      <motion.div
        initial={{ opacity: 1, rotateY: 180, z: 0.5 }}
        animate={{ opacity: [1, 1, 0], rotateY: 180, z: 0.5 }}
        transition={faceFadeTransition}
        className="absolute inset-0 overflow-hidden rounded-[2px] border"
        style={{
          backgroundColor: '#EFE8D8',
          borderColor: 'var(--line)',
          backfaceVisibility: 'hidden',
          WebkitBackfaceVisibility: 'hidden',
          backgroundImage:
            'repeating-linear-gradient(180deg, transparent 0, transparent 27px, rgb(191 169 138 / 0.24) 27px, rgb(191 169 138 / 0.24) 28px)',
          boxShadow: 'inset -18px 0 24px -16px rgb(43 36 29 / 0.14)',
        }}
      >
        <div
          className="pointer-events-none absolute inset-4 rounded-[1px] border"
          style={{ borderColor: 'rgb(191 169 138 / 0.55)' }}
        />
      </motion.div>
    </motion.div>
  )
}

function FolioBookStageInner({
  binding,
  coverTitle,
  coverSubtitle,
  coverMeta,
  coverAvatar,
  children,
}: FolioBookStageInnerProps) {
  const motionLevel = useMotionLevel()
  const [flapDone, setFlapDone] = useState(false)
  const handleFlapComplete = useCallback(() => setFlapDone(true), [])
  const showFlap = motionLevel === 'immersive' && !flapDone

  const spreadMotion =
    motionLevel === 'immersive'
      ? {
          initial: { rotateX: 3.5, scale: 0.965, opacity: 0 },
          animate: { rotateX: 0, scale: 1, opacity: 1 },
          transition: {
            duration: COVER_FLAP_DURATION_SEC,
            ease: MOTION_EASE_OUT_EXPO,
          },
        }
      : motionLevel === 'narrative'
        ? {
            initial: { opacity: 0, scale: 0.985, y: 10 },
            animate: { opacity: 1, scale: 1, y: 0 },
            transition: { duration: 0.24, ease: MOTION_EASE },
          }
        : {
            initial: false as const,
            animate: { opacity: 1, scale: 1, y: 0, rotateX: 0 },
            transition: { duration: 0 },
          }

  return (
    <div
      style={{ perspective: '1400px', perspectiveOrigin: '50% 42%' }}
      className="relative"
    >
      <motion.div
        data-motion-managed="true"
        initial={spreadMotion.initial}
        animate={spreadMotion.animate}
        transition={spreadMotion.transition}
        style={{
          transformOrigin: '50% 18%',
          borderLeftColor: binding.spineBg,
        }}
        className="folio-open-spread relative border-l-[3px]"
      >
        {/* Quiet architectural center crease tick */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-2 left-1/2 hidden h-2 w-px -translate-x-1/2 lg:block"
          style={{ backgroundColor: 'rgb(156 122 60 / 0.36)' }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-2 left-1/2 hidden h-2 w-px -translate-x-1/2 lg:block"
          style={{ backgroundColor: 'rgb(156 122 60 / 0.36)' }}
        />
        <BrassCornerMarks />

        <div className="relative z-10">{children}</div>
      </motion.div>

      {showFlap ? (
        <FolioCoverFlap
          binding={binding}
          coverTitle={coverTitle}
          coverSubtitle={coverSubtitle}
          coverMeta={coverMeta}
          coverAvatar={coverAvatar}
          onComplete={handleFlapComplete}
        />
      ) : null}
    </div>
  )
}

export function FolioBookStage({
  folioKey,
  binding,
  coverTitle,
  coverSubtitle,
  coverMeta,
  coverAvatar,
  children,
}: FolioBookStageProps): JSX.Element {
  return (
    <div data-testid="folio-book-stage" className="relative">
      <FolioBookStageInner
        key={folioKey}
        binding={binding}
        coverTitle={coverTitle}
        coverSubtitle={coverSubtitle}
        coverMeta={coverMeta}
        coverAvatar={coverAvatar}
      >
        {children}
      </FolioBookStageInner>
    </div>
  )
}
