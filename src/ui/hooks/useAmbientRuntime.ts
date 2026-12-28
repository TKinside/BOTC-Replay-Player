import { useMemo, useSyncExternalStore } from 'react'
import {
  resolveAmbientFlags,
  type AmbientActiveFlags,
} from '../lib/ambientMotion'
import {
  getAmbientRuntimeServerSnapshot,
  getAmbientRuntimeSnapshot,
  subscribeAmbientRuntime,
} from '../lib/ambientRuntimeStore'
import { isAmbientMotionEnabled } from '../lib/motionPrefs'
import { useMotionLevel } from './useMotionLevel'

function noopSubscribe(): () => void {
  return () => {}
}

/**
 * Subscribes to the shared ambient runtime store (page visibility, active modal count,
 * and viewport width) when ambient motion is enabled (`immersive`), returning resolved
 * feature flags with zero `MutationObserver` overhead.
 */
export function useAmbientRuntime(): AmbientActiveFlags {
  const motionLevel = useMotionLevel()
  const ambientEnabled = isAmbientMotionEnabled(motionLevel)

  const runtime = useSyncExternalStore(
    ambientEnabled ? subscribeAmbientRuntime : noopSubscribe,
    ambientEnabled ? getAmbientRuntimeSnapshot : getAmbientRuntimeServerSnapshot,
    getAmbientRuntimeServerSnapshot,
  )

  return useMemo(
    () =>
      resolveAmbientFlags({
        motionLevel,
        pageHidden: runtime.pageHidden,
        modalOpen: runtime.modalOpen,
        viewportWidth: runtime.viewportWidth,
      }),
    [motionLevel, runtime.pageHidden, runtime.modalOpen, runtime.viewportWidth],
  )
}
