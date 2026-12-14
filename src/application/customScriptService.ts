import type {
  CustomRoleQuickAction,
  SavedCustomScript,
  ScriptCustomRoleActionsMap,
  ScriptSnapshot,
} from '@/domain'
import type { CustomScriptRepository } from '@/ports'
import {
  parseTownsquareScriptText,
  type TownsquareParseOutcome,
} from '@/adapters/script'
import {
  extractMetaQuickActions,
  loadOfficialScriptQuickActions,
  mergeOfficialScriptQuickActions,
  mergeScriptCustomRoleActionsMap,
  resolveOfficialEditionIdFromScript,
  sanitizeScriptCustomRoleActionsMap,
  saveOfficialScriptQuickActions,
  setRoleQuickActionsInMap,
  type OfficialScriptQuickActionsStore,
} from '@/lib/customRoleQuickActions'
import {
  normalizeScriptNameKey,
  planCustomScriptImport,
  sortSavedCustomScripts,
} from '@/lib/customScriptLibrary'
import type { MatchImportConflictMode } from '@/lib/matchBackup'
import { newId, nowIso } from './ids'

export class CustomScriptService {
  private readonly listeners = new Set<() => void>()

  constructor(private readonly repo: CustomScriptRepository) {}

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private emitChange() {
    for (const listener of this.listeners) {
      listener()
    }
  }

  async list(): Promise<SavedCustomScript[]> {
    const all = await this.repo.listScripts()
    return sortSavedCustomScripts(all)
  }

  async importFromJsonText(text: string): Promise<{
    script?: SavedCustomScript
    replaced?: boolean
    parse: TownsquareParseOutcome
  }> {
    const parse = parseTownsquareScriptText(text)
    if (!parse.ok) return { parse }
    const { script, replaced } = await this.upsertSnapshot(parse.snapshot, {
      rawJson: text,
    })
    return { script, replaced, parse }
  }

  async saveFromSnapshot(
    snapshot: ScriptSnapshot,
    customName?: string,
  ): Promise<{ script: SavedCustomScript; replaced: boolean }> {
    const trimmed = customName?.trim()
    const nextSnapshot: ScriptSnapshot = trimmed
      ? { ...snapshot, name: trimmed }
      : snapshot
    return this.upsertSnapshot(nextSnapshot)
  }

  private async upsertSnapshot(
    snapshot: ScriptSnapshot,
    options?: { rawJson?: string },
  ): Promise<{ script: SavedCustomScript; replaced: boolean }> {
    const all = await this.repo.listScripts()
    const nameKey = normalizeScriptNameKey(snapshot.name)
    const existing = nameKey
      ? all.find((s) => normalizeScriptNameKey(s.name) === nameKey)
      : undefined
    const at = nowIso()
    const cleanName = snapshot.name.trim() || '未命名剧本'
    const normalizedSnapshot: ScriptSnapshot = {
      ...snapshot,
      origin:
        snapshot.origin.kind === 'official-library'
          ? { kind: 'townsquare-json' }
          : snapshot.origin,
      name: cleanName,
    }

    const metaActions = extractMetaQuickActions(snapshot.meta)
    const mergedActions = mergeScriptCustomRoleActionsMap(
      existing?.customRoleActions,
      metaActions,
    )

    const record: SavedCustomScript = existing
      ? {
          ...existing,
          name: cleanName,
          updatedAt: at,
          rawJson: options?.rawJson ?? existing.rawJson,
          ...(mergedActions ? { customRoleActions: mergedActions } : {}),
          snapshot: normalizedSnapshot,
        }
      : {
          id: newId('script'),
          name: cleanName,
          pinned: false,
          createdAt: at,
          updatedAt: at,
          rawJson: options?.rawJson,
          ...(mergedActions ? { customRoleActions: mergedActions } : {}),
          snapshot: normalizedSnapshot,
        }

    await this.repo.saveScript(record)
    this.emitChange()
    return { script: record, replaced: Boolean(existing) }
  }

  async rename(id: string, nextName: string): Promise<SavedCustomScript | undefined> {
    const existing = await this.repo.getScript(id)
    const trimmed = nextName.trim()
    if (!existing || !trimmed) return existing
    const updated: SavedCustomScript = {
      ...existing,
      name: trimmed,
      updatedAt: nowIso(),
      snapshot: {
        ...existing.snapshot,
        name: trimmed,
      },
    }
    await this.repo.saveScript(updated)
    this.emitChange()
    return updated
  }

  async togglePin(id: string): Promise<SavedCustomScript | undefined> {
    const existing = await this.repo.getScript(id)
    if (!existing) return undefined
    const updated: SavedCustomScript = {
      ...existing,
      pinned: !existing.pinned,
      updatedAt: nowIso(),
    }
    await this.repo.saveScript(updated)
    this.emitChange()
    return updated
  }

  async markUsed(id: string): Promise<void> {
    const existing = await this.repo.getScript(id)
    if (!existing) return
    const updated: SavedCustomScript = {
      ...existing,
      lastUsedAt: nowIso(),
    }
    await this.repo.saveScript(updated)
    this.emitChange()
  }

  async updateRoleQuickActions(
    scriptId: string,
    roleId: string,
    actions: readonly CustomRoleQuickAction[],
  ): Promise<SavedCustomScript | undefined> {
    const existing = await this.repo.getScript(scriptId)
    if (!existing) return undefined
    const nextMap = setRoleQuickActionsInMap(
      existing.customRoleActions,
      roleId,
      actions,
    )
    const updated: SavedCustomScript = {
      ...existing,
      updatedAt: nowIso(),
    }
    if (nextMap) {
      updated.customRoleActions = nextMap
    } else {
      delete updated.customRoleActions
    }
    await this.repo.saveScript(updated)
    this.emitChange()
    return updated
  }

  async importRoleQuickActionsMap(
    scriptId: string,
    incomingMap: ScriptCustomRoleActionsMap,
    mode: 'merge' | 'replace' = 'merge',
  ): Promise<SavedCustomScript | undefined> {
    const existing = await this.repo.getScript(scriptId)
    if (!existing) return undefined
    const cleanIncoming = sanitizeScriptCustomRoleActionsMap(incomingMap)
    if (!cleanIncoming) return existing
    const nextMap =
      mode === 'replace'
        ? cleanIncoming
        : mergeScriptCustomRoleActionsMap(existing.customRoleActions, cleanIncoming)
    const updated: SavedCustomScript = {
      ...existing,
      updatedAt: nowIso(),
    }
    if (nextMap) {
      updated.customRoleActions = nextMap
    } else {
      delete updated.customRoleActions
    }
    await this.repo.saveScript(updated)
    this.emitChange()
    return updated
  }

  getOfficialRoleQuickActions(): OfficialScriptQuickActionsStore {
    return loadOfficialScriptQuickActions()
  }

  updateOfficialRoleQuickActions(
    editionId: string,
    roleId: string,
    actions: readonly CustomRoleQuickAction[],
  ): OfficialScriptQuickActionsStore {
    const current = loadOfficialScriptQuickActions()
    const nextMap = setRoleQuickActionsInMap(current[editionId], roleId, actions)
    const nextStore: OfficialScriptQuickActionsStore = { ...current }
    if (nextMap) {
      nextStore[editionId] = nextMap
    } else {
      delete nextStore[editionId]
    }
    const saved = saveOfficialScriptQuickActions(nextStore)
    this.emitChange()
    return saved
  }

  importOfficialRoleQuickActionsMap(
    editionId: string,
    incomingMap: ScriptCustomRoleActionsMap,
    mode: 'merge' | 'replace' = 'merge',
  ): OfficialScriptQuickActionsStore {
    const cleanIncoming = sanitizeScriptCustomRoleActionsMap(incomingMap)
    if (!cleanIncoming) return loadOfficialScriptQuickActions()
    const current = loadOfficialScriptQuickActions()
    const nextMap =
      mode === 'replace'
        ? cleanIncoming
        : mergeScriptCustomRoleActionsMap(current[editionId], cleanIncoming)
    const nextStore: OfficialScriptQuickActionsStore = { ...current }
    if (nextMap) {
      nextStore[editionId] = nextMap
    } else {
      delete nextStore[editionId]
    }
    const saved = saveOfficialScriptQuickActions(nextStore)
    this.emitChange()
    return saved
  }

  importOfficialRoleQuickActions(
    incoming: OfficialScriptQuickActionsStore,
    mode: MatchImportConflictMode,
  ): OfficialScriptQuickActionsStore {
    const current = loadOfficialScriptQuickActions()
    const merged = mergeOfficialScriptQuickActions(current, incoming, mode)
    const saved = saveOfficialScriptQuickActions(merged)
    this.emitChange()
    return saved
  }

  async saveRoleQuickActionsForMatchScript(
    script: ScriptSnapshot,
    roleId: string,
    actions: readonly CustomRoleQuickAction[],
  ): Promise<void> {
    const officialEditionId = resolveOfficialEditionIdFromScript(script)
    if (officialEditionId) {
      this.updateOfficialRoleQuickActions(officialEditionId, roleId, actions)
      return
    }
    const all = await this.repo.listScripts()
    const savedId =
      typeof script.meta?.savedScriptId === 'string'
        ? script.meta.savedScriptId
        : undefined
    const nameKey = normalizeScriptNameKey(script.name)
    const target =
      (savedId ? all.find((s) => s.id === savedId) : undefined) ??
      (nameKey
        ? all.find((s) => normalizeScriptNameKey(s.name) === nameKey)
        : undefined)
    if (target) {
      await this.updateRoleQuickActions(target.id, roleId, actions)
      return
    }
    const { script: created } = await this.upsertSnapshot(script)
    await this.updateRoleQuickActions(created.id, roleId, actions)
  }

  async delete(id: string): Promise<void> {
    await this.repo.deleteScript(id)
    this.emitChange()
  }

  async importBackupScripts(
    scripts: readonly SavedCustomScript[],
    mode: MatchImportConflictMode,
  ): Promise<{
    addedCount: number
    overwrittenCount: number
    skippedCount: number
  }> {
    const existing = await this.repo.listScripts()
    const plan = planCustomScriptImport(existing, scripts, mode)
    for (const item of plan.toSave) {
      await this.repo.saveScript(item)
    }
    if (plan.toSave.length > 0) {
      this.emitChange()
    }
    return {
      addedCount: plan.addedCount,
      overwrittenCount: plan.overwrittenCount,
      skippedCount: plan.skippedCount,
    }
  }
}
