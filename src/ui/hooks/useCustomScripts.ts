import { useCallback, useEffect, useState } from 'react'
import type { SavedCustomScript, ScriptSnapshot } from '@/domain'
import { getCustomScriptService } from '@/application'
import type { TownsquareParseOutcome } from '@/adapters/script'

export interface UseCustomScriptsResult {
  scripts: SavedCustomScript[]
  loading: boolean
  refresh: () => Promise<void>
  importFromJsonText: (text: string) => Promise<{
    script?: SavedCustomScript
    replaced?: boolean
    parse: TownsquareParseOutcome
  }>
  saveFromSnapshot: (
    snapshot: ScriptSnapshot,
    customName?: string,
  ) => Promise<{ script: SavedCustomScript; replaced: boolean }>
  renameScript: (
    id: string,
    nextName: string,
  ) => Promise<SavedCustomScript | undefined>
  togglePin: (id: string) => Promise<SavedCustomScript | undefined>
  markUsed: (id: string) => Promise<void>
  deleteScript: (id: string) => Promise<void>
}

/**
 * Subscribe to the personal custom script library and stay synced across pages.
 */
export function useCustomScripts(): UseCustomScriptsResult {
  const service = getCustomScriptService()
  const [scripts, setScripts] = useState<SavedCustomScript[]>([])
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    const list = await service.list()
    setScripts(list)
    setLoading(false)
  }, [service])

  useEffect(() => {
    let cancelled = false
    const sync = async () => {
      const list = await service.list()
      if (!cancelled) {
        setScripts(list)
        setLoading(false)
      }
    }
    void sync()
    const unsubscribe = service.subscribe(() => {
      void sync()
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [service])

  const importFromJsonText = useCallback(
    (text: string) => service.importFromJsonText(text),
    [service],
  )
  const saveFromSnapshot = useCallback(
    (snapshot: ScriptSnapshot, customName?: string) =>
      service.saveFromSnapshot(snapshot, customName),
    [service],
  )
  const renameScript = useCallback(
    (id: string, nextName: string) => service.rename(id, nextName),
    [service],
  )
  const togglePin = useCallback(
    (id: string) => service.togglePin(id),
    [service],
  )
  const markUsed = useCallback(
    (id: string) => service.markUsed(id),
    [service],
  )
  const deleteScript = useCallback(
    (id: string) => service.delete(id),
    [service],
  )

  return {
    scripts,
    loading,
    refresh,
    importFromJsonText,
    saveFromSnapshot,
    renameScript,
    togglePin,
    markUsed,
    deleteScript,
  }
}
