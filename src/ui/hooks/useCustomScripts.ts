import { useCallback, useEffect, useState } from 'react'
import type {
  CustomRoleQuickAction,
  SavedCustomScript,
  ScriptCustomRoleActionsMap,
  ScriptSnapshot,
} from '@/domain'
import {
  getCustomScriptService,
  type UpsertCustomScriptResult,
} from '@/application'
import type { TownsquareParseOutcome } from '@/adapters/script'
import type { OfficialScriptQuickActionsStore } from '@/lib/customRoleQuickActions'
import type { MatchImportConflictMode } from '@/lib/matchBackup'

export interface UseCustomScriptsResult {
  scripts: SavedCustomScript[]
  officialRoleActions: OfficialScriptQuickActionsStore
  loading: boolean
  refresh: () => Promise<void>
  importFromJsonText: (text: string) => Promise<
    Partial<UpsertCustomScriptResult> & { parse: TownsquareParseOutcome }
  >
  saveFromSnapshot: (
    snapshot: ScriptSnapshot,
    customName?: string,
  ) => Promise<UpsertCustomScriptResult>
  renameScript: (
    id: string,
    nextName: string,
  ) => Promise<SavedCustomScript | undefined>
  updateScriptMetadata: (
    id: string,
    patch: { name?: string; version?: string | null },
  ) => Promise<SavedCustomScript | undefined>
  setPrimaryVersion: (id: string) => Promise<SavedCustomScript | undefined>
  togglePin: (id: string) => Promise<SavedCustomScript | undefined>
  markUsed: (id: string) => Promise<void>
  updateRoleQuickActions: (
    scriptId: string,
    roleId: string,
    actions: readonly CustomRoleQuickAction[],
  ) => Promise<SavedCustomScript | undefined>
  updateOfficialRoleQuickActions: (
    editionId: string,
    roleId: string,
    actions: readonly CustomRoleQuickAction[],
  ) => OfficialScriptQuickActionsStore
  importRoleQuickActionsMap: (
    scriptId: string,
    incomingMap: ScriptCustomRoleActionsMap,
    mode?: 'merge' | 'replace',
  ) => Promise<SavedCustomScript | undefined>
  importOfficialRoleQuickActionsMap: (
    editionId: string,
    incomingMap: ScriptCustomRoleActionsMap,
    mode?: 'merge' | 'replace',
  ) => OfficialScriptQuickActionsStore
  saveRoleQuickActionsForMatchScript: (
    script: ScriptSnapshot,
    roleId: string,
    actions: readonly CustomRoleQuickAction[],
  ) => Promise<void>
  importOfficialRoleQuickActions: (
    incoming: OfficialScriptQuickActionsStore,
    mode: MatchImportConflictMode,
  ) => OfficialScriptQuickActionsStore
  deleteScript: (id: string) => Promise<void>
}

/**
 * Subscribe to the personal custom script library and stay synced across pages.
 */
export function useCustomScripts(): UseCustomScriptsResult {
  const service = getCustomScriptService()
  const [scripts, setScripts] = useState<SavedCustomScript[]>([])
  const [officialRoleActions, setOfficialRoleActions] =
    useState<OfficialScriptQuickActionsStore>(() =>
      service.getOfficialRoleQuickActions(),
    )
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    const list = await service.list()
    setScripts(list)
    setOfficialRoleActions(service.getOfficialRoleQuickActions())
    setLoading(false)
  }, [service])

  useEffect(() => {
    let cancelled = false
    const sync = async () => {
      const list = await service.list()
      if (!cancelled) {
        setScripts(list)
        setOfficialRoleActions(service.getOfficialRoleQuickActions())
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
  const updateScriptMetadata = useCallback(
    (id: string, patch: { name?: string; version?: string | null }) =>
      service.updateMetadata(id, patch),
    [service],
  )
  const setPrimaryVersion = useCallback(
    (id: string) => service.setPrimaryVersion(id),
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
  const updateRoleQuickActions = useCallback(
    (scriptId: string, roleId: string, actions: readonly CustomRoleQuickAction[]) =>
      service.updateRoleQuickActions(scriptId, roleId, actions),
    [service],
  )
  const updateOfficialRoleQuickActions = useCallback(
    (editionId: string, roleId: string, actions: readonly CustomRoleQuickAction[]) =>
      service.updateOfficialRoleQuickActions(editionId, roleId, actions),
    [service],
  )
  const saveRoleQuickActionsForMatchScript = useCallback(
    (script: ScriptSnapshot, roleId: string, actions: readonly CustomRoleQuickAction[]) =>
      service.saveRoleQuickActionsForMatchScript(script, roleId, actions),
    [service],
  )
  const importOfficialRoleQuickActions = useCallback(
    (incoming: OfficialScriptQuickActionsStore, mode: MatchImportConflictMode) =>
      service.importOfficialRoleQuickActions(incoming, mode),
    [service],
  )
  const importRoleQuickActionsMap = useCallback(
    (
      scriptId: string,
      incomingMap: ScriptCustomRoleActionsMap,
      mode?: 'merge' | 'replace',
    ) => service.importRoleQuickActionsMap(scriptId, incomingMap, mode),
    [service],
  )
  const importOfficialRoleQuickActionsMap = useCallback(
    (
      editionId: string,
      incomingMap: ScriptCustomRoleActionsMap,
      mode?: 'merge' | 'replace',
    ) =>
      service.importOfficialRoleQuickActionsMap(editionId, incomingMap, mode),
    [service],
  )
  const deleteScript = useCallback(
    (id: string) => service.delete(id),
    [service],
  )

  return {
    scripts,
    officialRoleActions,
    loading,
    refresh,
    importFromJsonText,
    saveFromSnapshot,
    renameScript,
    updateScriptMetadata,
    setPrimaryVersion,
    togglePin,
    markUsed,
    updateRoleQuickActions,
    updateOfficialRoleQuickActions,
    saveRoleQuickActionsForMatchScript,
    importOfficialRoleQuickActions,
    importRoleQuickActionsMap,
    importOfficialRoleQuickActionsMap,
    deleteScript,
  }
}
