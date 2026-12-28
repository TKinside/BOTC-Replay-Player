import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useIsPresent } from 'motion/react'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import {
  MOTION_EASE,
  MOTION_EASE_IN,
  MOTION_EASE_OUT_EXPO,
} from '../../lib/motionPrefs'

const CURTAIN_AUTO_DISMISS_MS = 480

export interface ChapterOpeningCurtainProps {
  open: boolean
  title: string
  logoUrl?: string
  onDone: () => void
}

function CurtainFallbackEmblem() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 64 64"
      fill="none"
      className="size-11 text-[var(--brass)]"
    >
      <circle cx="32" cy="32" r="26" stroke="currentColor" strokeOpacity="0.65" strokeWidth="1" />
      <circle
        cx="32"
        cy="32"
        r="20"
        stroke="currentColor"
        strokeOpacity="0.45"
        strokeWidth="0.8"
        strokeDasharray="2 3"
      />
      <line x1="32" y1="6" x2="32" y2="58" stroke="currentColor" strokeOpacity="0.38" strokeWidth="0.75" />
      <line x1="6" y1="32" x2="58" y2="32" stroke="currentColor" strokeOpacity="0.38" strokeWidth="0.75" />
      <polygon
        points="32,14 36,32 32,50 28,32"
        stroke="#2B241D"
        strokeOpacity="0.72"
        strokeWidth="0.9"
      />
      <circle cx="32" cy="32" r="2.2" fill="#8E3B36" />
    </svg>
  )
}

function CurtainOverlay({
  title,
  logoUrl,
  showLogo,
  onLogoError,
  onSkipClick,
  eyebrowText,
  skipHintText,
}: {
  title: string
  logoUrl?: string
  showLogo: boolean
  onLogoError: () => void
  onSkipClick: () => void
  eyebrowText: string
  skipHintText: string
}) {
  const isPresent = useIsPresent()
  const [dismissed, setDismissed] = useState(false)
  const interactive = isPresent && !dismissed

  const handleClick = () => {
    if (!interactive) return
    setDismissed(true)
    onSkipClick()
  }

  return (
    <motion.div
      data-testid="chapter-opening-curtain"
      role="presentation"
      onClick={handleClick}
      initial={{ opacity: 1 }}
      animate={{ opacity: 1 }}
      exit={{
        opacity: 0,
        pointerEvents: 'none',
        transition: { duration: 0.16, ease: MOTION_EASE_IN },
      }}
      style={{ pointerEvents: interactive ? 'auto' : 'none' }}
      className={`fixed inset-0 z-[70] flex items-center justify-center overflow-hidden bg-[#F6F1E5]/92 ${
        interactive ? 'cursor-pointer' : 'pointer-events-none'
      }`}
    >
      {/* Twin parting vellum leaves */}
      <motion.div
        aria-hidden="true"
        initial={{ x: '0%', opacity: 0.96 }}
        animate={{ x: '-100%', opacity: 0.72 }}
        transition={{
          duration: 0.44,
          delay: 0.04,
          ease: MOTION_EASE_OUT_EXPO,
        }}
        className="pointer-events-none absolute inset-y-0 left-0 w-1/2 border-r border-[var(--brass)]/45 bg-[#EFE8D8]/95"
      />
      <motion.div
        aria-hidden="true"
        initial={{ x: '0%', opacity: 0.96 }}
        animate={{ x: '100%', opacity: 0.72 }}
        transition={{
          duration: 0.44,
          delay: 0.04,
          ease: MOTION_EASE_OUT_EXPO,
        }}
        className="pointer-events-none absolute inset-y-0 right-0 w-1/2 border-l border-[var(--brass)]/45 bg-[#EFE8D8]/95"
      />

      {/* Centered 1px brass double-hairline emblem frame */}
      <motion.div
        initial={{ opacity: 0, scale: 0.94 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{
          opacity: 0,
          scale: 1.03,
          transition: { duration: 0.14, ease: MOTION_EASE_IN },
        }}
        transition={{ duration: 0.24, ease: MOTION_EASE }}
        className="relative z-10 mx-4 flex w-full max-w-[300px] flex-col items-center rounded-[2px] border border-[var(--brass)]/75 bg-[var(--bg-elevated)]/95 px-6 py-5 text-center shadow-[0_12px_28px_-16px_rgb(43_36_29_/_0.28)]"
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-1.5 border border-[var(--brass)]/35"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-2.5 left-2.5 size-1.5 border-t border-l border-[var(--ink)]/55"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-2.5 right-2.5 size-1.5 border-t border-r border-[var(--ink)]/55"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-2.5 left-2.5 size-1.5 border-b border-l border-[var(--ink)]/55"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-2.5 bottom-2.5 size-1.5 border-r border-b border-[var(--ink)]/55"
        />

        <div className="mb-2.5 flex size-12 items-center justify-center">
          {showLogo && logoUrl ? (
            <img
              src={logoUrl}
              alt=""
              referrerPolicy="no-referrer"
              onError={onLogoError}
              className="max-h-12 max-w-12 object-contain"
            />
          ) : (
            <CurtainFallbackEmblem />
          )}
        </div>

        <p className="font-manuscript text-[10px] font-medium tracking-[0.28em] text-[var(--brass)] uppercase">
          {eyebrowText}
        </p>
        <h2 className="font-manuscript mt-1 line-clamp-2 text-lg font-semibold text-[var(--ink)]">
          {title}
        </h2>

        <div className="mt-3 flex w-full items-center gap-2" aria-hidden="true">
          <span className="h-px flex-1 bg-[var(--line)]" />
          <span className="size-1.5 rotate-45 bg-[var(--brass)]/80" />
          <span className="h-px flex-1 bg-[var(--line)]" />
        </div>

        <p className="mt-2 text-[10.5px] tracking-[0.14em] text-[var(--ink-muted)]">
          {skipHintText}
        </p>
      </motion.div>
    </motion.div>
  )
}

/**
 * Brief 480ms architectural vellum chapter-unveil curtain shown once when
 * entering a freshly created match. Immediately skippable via click or Escape,
 * and skipped entirely when motion is disabled.
 */
export function ChapterOpeningCurtain({
  open,
  title,
  logoUrl,
  onDone,
}: ChapterOpeningCurtainProps) {
  const { t } = useLocale()
  const motionOn = useMotionEnabled()
  const [failedLogoUrl, setFailedLogoUrl] = useState<string | null>(null)
  const doneRef = useRef(false)
  const onDoneRef = useRef(onDone)

  useEffect(() => {
    onDoneRef.current = onDone
  }, [onDone])

  useEffect(() => {
    if (!open) {
      doneRef.current = false
      return
    }

    const finish = () => {
      if (doneRef.current) return
      doneRef.current = true
      onDoneRef.current()
    }

    if (!motionOn) {
      finish()
      return
    }

    const timer = window.setTimeout(finish, CURTAIN_AUTO_DISMISS_MS)
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        finish()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, motionOn])

  const showLogo = Boolean(logoUrl && failedLogoUrl !== logoUrl)

  function handleSkipClick() {
    if (doneRef.current) return
    doneRef.current = true
    onDoneRef.current()
  }

  return (
    <AnimatePresence>
      {open && motionOn ? (
        <CurtainOverlay
          key="chapter-opening-curtain"
          title={title}
          logoUrl={logoUrl}
          showLogo={showLogo}
          onLogoError={() => {
            if (logoUrl) setFailedLogoUrl(logoUrl)
          }}
          onSkipClick={handleSkipClick}
          eyebrowText={t('editor:page.chapterCurtainEyebrow')}
          skipHintText={t('editor:page.chapterCurtainSkipHint')}
        />
      ) : null}
    </AnimatePresence>
  )
}
