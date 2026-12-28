import { useEffect, type CSSProperties, type KeyboardEventHandler, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, useIsPresent } from 'motion/react'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { registerOpenModal } from '../../lib/ambientRuntimeStore'
import { MOTION_EASE, motionExitTransition } from '../../lib/motionPrefs'
import {
  DIALOG_MOTION_TOKENS,
  type DialogMotionVariant,
} from '../../lib/dialogMotion'

export interface GrimoireDialogSurfaceProps {
  variant?: DialogMotionVariant
  zIndexClass?: string
  backdropClassName?: string
  backdropStyle?: CSSProperties
  backdropTestId?: string
  panelClassName?: string
  panelRef?: Ref<HTMLDivElement>
  panelId?: string
  testId?: string
  ariaLabel?: string
  ariaLabelledBy?: string
  tabIndex?: number
  onBackdropClick?: () => void
  onPanelKeyDown?: KeyboardEventHandler<HTMLDivElement>
  barePanel?: boolean
  children: ReactNode
}

const BACKDROP_ALIGNMENT: Record<DialogMotionVariant, string> = {
  center: 'fixed inset-0 flex items-center justify-center p-3',
  sheet:
    'fixed inset-0 flex items-end justify-center p-0 sm:items-center sm:p-3',
  top: 'fixed inset-0 flex items-start justify-center px-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:pt-20',
  lightbox: 'fixed inset-0 flex items-center justify-center p-4',
}

function resolvePanelMotion(variant: DialogMotionVariant, motionOn: boolean) {
  if (!motionOn) {
    return {
      initial: false as const,
      animate: { opacity: 1, scale: 1, y: 0, rotateX: 0 },
      exit: undefined,
      transition: { duration: 0 },
    }
  }

  const exitTransition = motionExitTransition(
    true,
    DIALOG_MOTION_TOKENS.panelExit[variant],
  )
  const enterTransition = {
    duration: DIALOG_MOTION_TOKENS.panelEnter[variant],
    ease: MOTION_EASE,
  }

  if (variant === 'sheet') {
    return {
      initial: {
        opacity: 0,
        scale: 0.985,
        y: 14,
        rotateX: DIALOG_MOTION_TOKENS.unfoldRotateXDeg,
      },
      animate: { opacity: 1, scale: 1, y: 0, rotateX: 0 },
      exit: {
        opacity: 0,
        scale: 0.99,
        y: 10,
        rotateX: DIALOG_MOTION_TOKENS.exitRotateXDeg,
        pointerEvents: 'none' as const,
        transition: exitTransition,
      },
      transition: enterTransition,
    }
  }
  if (variant === 'top') {
    return {
      initial: { opacity: 0, scale: 0.985, y: -8 },
      animate: { opacity: 1, scale: 1, y: 0 },
      exit: {
        opacity: 0,
        scale: 0.99,
        y: -6,
        pointerEvents: 'none' as const,
        transition: exitTransition,
      },
      transition: enterTransition,
    }
  }
  if (variant === 'lightbox') {
    return {
      initial: { opacity: 0, scale: 0.96, y: 0 },
      animate: { opacity: 1, scale: 1, y: 0 },
      exit: {
        opacity: 0,
        scale: 0.97,
        y: 0,
        pointerEvents: 'none' as const,
        transition: exitTransition,
      },
      transition: enterTransition,
    }
  }
  return {
    initial: {
      opacity: 0,
      scale: 0.975,
      y: 6,
      rotateX: DIALOG_MOTION_TOKENS.unfoldRotateXDeg,
    },
    animate: { opacity: 1, scale: 1, y: 0, rotateX: 0 },
    exit: {
      opacity: 0,
      scale: 0.985,
      y: 4,
      rotateX: DIALOG_MOTION_TOKENS.exitRotateXDeg,
      pointerEvents: 'none' as const,
      transition: exitTransition,
    },
    transition: enterTransition,
  }
}

/**
 * Motion-managed dialog backdrop + surface for use inside an outer `<AnimatePresence>`.
 * Marks both elements with `data-motion-managed="true"` to avoid duplicate CSS keyframes.
 */
export function GrimoireDialogSurface({
  variant = 'center',
  zIndexClass = 'z-40',
  backdropClassName = '',
  backdropStyle,
  backdropTestId,
  panelClassName = '',
  panelRef,
  panelId,
  testId,
  ariaLabel,
  ariaLabelledBy,
  tabIndex,
  onBackdropClick,
  onPanelKeyDown,
  barePanel = false,
  children,
}: GrimoireDialogSurfaceProps) {
  const isPresent = useIsPresent()
  const motionOn = useMotionEnabled()
  useEffect(() => {
    if (!isPresent) return
    return registerOpenModal()
  }, [isPresent])
  const panelMotion = resolvePanelMotion(variant, motionOn)
  const resolvedBackdropStyle: CSSProperties = {
    perspective: `${DIALOG_MOTION_TOKENS.perspectivePx}px`,
    ...(backdropStyle ?? {
      background:
        variant === 'lightbox' ? 'rgba(15, 17, 21, 0.82)' : 'var(--overlay)',
    }),
  }
  const panelStyle: CSSProperties | undefined =
    motionOn && (variant === 'center' || variant === 'sheet')
      ? { transformOrigin: variant === 'sheet' ? '50% 85%' : '50% 30%' }
      : undefined

  const content = (
    <motion.div
      data-motion-managed="true"
      data-testid={backdropTestId}
      role="presentation"
      initial={{ opacity: 0, pointerEvents: 'auto' }}
      animate={{ opacity: 1, pointerEvents: 'auto' }}
      exit={{
        opacity: 0,
        pointerEvents: 'none',
        transition: motionExitTransition(
          motionOn,
          DIALOG_MOTION_TOKENS.backdropExit,
        ),
      }}
      transition={{
        duration: motionOn ? DIALOG_MOTION_TOKENS.backdropEnter : 0,
        ease: MOTION_EASE,
      }}
      style={resolvedBackdropStyle}
      onClick={() => {
        if (isPresent) onBackdropClick?.()
      }}
      className={`${BACKDROP_ALIGNMENT[variant]} ${zIndexClass} ${backdropClassName}`.trim()}
    >
      <motion.div
        ref={panelRef}
        id={panelId}
        data-motion-managed="true"
        data-testid={testId}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        tabIndex={tabIndex}
        initial={panelMotion.initial}
        animate={panelMotion.animate}
        exit={panelMotion.exit}
        transition={panelMotion.transition}
        style={panelStyle}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (isPresent) onPanelKeyDown?.(e)
        }}
        className={`${barePanel ? '' : 'grimoire-sheet shadow-lg outline-none'} ${panelClassName}`.trim()}
      >
        {children}
      </motion.div>
    </motion.div>
  )
  return typeof document !== 'undefined' ? createPortal(content, document.body) : content
}

export interface GrimoireDialogProps extends GrimoireDialogSurfaceProps {
  open: boolean
  dialogKey: string
}

/**
 * Self-contained `<AnimatePresence>` wrapper around `GrimoireDialogSurface`
 * for inline modals controlled by a boolean `open` prop.
 */
export function GrimoireDialog({
  open,
  dialogKey,
  ...rest
}: GrimoireDialogProps) {
  return (
    <AnimatePresence>
      {open ? <GrimoireDialogSurface key={dialogKey} {...rest} /> : null}
    </AnimatePresence>
  )
}
