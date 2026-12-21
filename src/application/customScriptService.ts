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
  inheritQuickActionsForNewVersion,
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
import {
  compareScriptSnapshots,
  computeScriptContentFingerprint,
  findBestMatchingSavedScript,
  getSavedScriptContentHash,
  groupSavedCustomScripts,
  normalizeScriptVersion,
  resolveScriptVersion,
  suggestNextVersionLabel,
  type ScriptVersionDiff,
} from '@/lib/scriptVersioning'
import type { MatchImportConflictMode } from '@/lib/matchBackup'
import { newId, nowIso } from './ids'

export type UpsertCustomScriptOutcome =
  | 'created-new'
  | 'created-version'
  | 'updated-same'

export interface UpsertCustomScriptResult {
  script: SavedCustomScript
  replaced: boolean
  outcome: UpsertCustomScriptOutcome
  diff?: ScriptVersionDiff
  inheritedQuickActionCount?: number
  previousVersionLabel?: string
}

function stripScriptLinkMeta(
  meta: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!meta || !('savedScriptId' in meta)) return meta
  const next = { ...meta }
  delete next.savedScriptId
  return Object.keys(next).length > 0 ? next : undefined
}

export type ScriptChangeEvent =
  | { kind: 'upsert'; scriptId: string; script: SavedCustomScript; source: 'local' | 'remote' }
  | { kind: 'delete'; scriptId: string; source: 'local' | 'remote' }
  | { kind: 'official-actions'; source: 'local' | 'remote' }

export class CustomScriptService {
  private readonly listeners = new Set<() => void>()
  private readonly syncListeners = new Set<(event: ScriptChangeEvent) => void>()

  constructor(private readonly repo: CustomScriptRepository) {}

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  subscribeSync(listener: (event: ScriptChangeEvent) => void): () => void {
    this.syncListeners.add(listener)
    return () => {
      this.syncListeners.delete(listener)
    }
  }

  private emitChange(event?: ScriptChangeEvent) {
    for (const listener of this.listeners) {
      listener()
    }
    if (event) {
      for (const listener of this.syncListeners) {
        listener(event)
      }
    }
  }

  private async saveLocal(script: SavedCustomScript): Promise<void> {
    await this.repo.saveScript(script)
    this.emitChange({ kind: 'upsert', scriptId: script.id, script, source: 'local' })
  }

  /** Apply a cloud-pulled script without re-queuing push. */
  async applyRemoteScript(script: SavedCustomScript): Promise<void> {
    await this.repo.saveScript(script)
    this.emitChange({ kind: 'upsert', scriptId: script.id, script, source: 'remote' })
  }

  /** Remove a script deleted remotely without re-queuing delete. */
  async deleteRemoteScript(id: string): Promise<void> {
    await this.repo.deleteScript(id)
    this.emitChange({ kind: 'delete', scriptId: id, source: 'remote' })
  }

  /** Apply remote official script role quick actions without re-queuing preferences push. */
  applyRemoteOfficialRoleQuickActions(store: OfficialScriptQuickActionsStore): OfficialScriptQuickActionsStore {
    const saved = saveOfficialScriptQuickActions(store)
    this.emitChange({ kind: 'official-actions', source: 'remote' })
    return saved
  }

  async list(): Promise<SavedCustomScript[]> {
    const all = await this.repo.listScripts()
    return sortSavedCustomScripts(all)
  }

  async importFromJsonText(text: string): Promise<
    Partial<UpsertCustomScriptResult> & { parse: TownsquareParseOutcome }
  > {
    const parse = parseTownsquareScriptText(text)
    if (!parse.ok) return { parse }
    const res = await this.upsertSnapshot(parse.snapshot, {
      rawJson: text,
    })
    return { ...res, parse }
  }

  async saveFromSnapshot(
    snapshot: ScriptSnapshot,
    customName?: string,
  ): Promise<UpsertCustomScriptResult> {
    const trimmed = customName?.trim()
    const nextSnapshot: ScriptSnapshot = trimmed
      ? { ...snapshot, name: trimmed }
      : snapshot
    return this.upsertSnapshot(nextSnapshot)
  }

  private async upsertSnapshot(
    snapshot: ScriptSnapshot,
    options?: { rawJson?: string },
  ): Promise<UpsertCustomScriptResult> {
    const all = await this.repo.listScripts()
    const nameKey = normalizeScriptNameKey(snapshot.name)
    const siblings = nameKey
      ? all.filter((s) => normalizeScriptNameKey(s.name) === nameKey)
      : []
    const at = nowIso()
    const cleanName = snapshot.name.trim() || '未命名剧本'
    const incomingHash = computeScriptContentFingerprint(snapshot)
    const incomingVersion = resolveScriptVersion(snapshot)
    const baseSnapshot: ScriptSnapshot = {
      ...snapshot,
      origin:
        snapshot.origin.kind === 'official-library'
          ? { kind: 'townsquare-json' }
          : snapshot.origin,
      name: cleanName,
      meta: stripScriptLinkMeta(snapshot.meta),
    }

    const metaActions = extractMetaQuickActions(baseSnapshot.meta)
    const sameContent = siblings.find(
      (s) => getSavedScriptContentHash(s) === incomingHash,
    )

    if (sameContent) {
      const mergedActions = mergeScriptCustomRoleActionsMap(
        sameContent.customRoleActions,
        metaActions,
      )
      const nextVersion =
        incomingVersion ??
        normalizeScriptVersion(sameContent.version ?? sameContent.snapshot.version)
      const nextSnapshot: ScriptSnapshot = {
        ...baseSnapshot,
        ...(nextVersion ? { version: nextVersion } : {}),
      }
      if (!nextVersion) delete nextSnapshot.version
      const record: SavedCustomScript = {
        ...sameContent,
        name: cleanName,
        ...(nextVersion ? { version: nextVersion } : {}),
        contentHash: incomingHash,
        updatedAt: at,
        rawJson: options?.rawJson ?? sameContent.rawJson,
        ...(mergedActions ? { customRoleActions: mergedActions } : {}),
        snapshot: nextSnapshot,
      }
      if (!nextVersion) delete record.version
      await this.saveLocal(record)
      return { script: record, replaced: true, outcome: 'updated-same' }
    }

    if (siblings.length > 0) {
      const latestSibling = groupSavedCustomScripts(siblings)[0]!.primary
      const nextVersion = suggestNextVersionLabel(siblings, incomingVersion)
      const diff = compareScriptSnapshots(latestSibling.snapshot, baseSnapshot)
      const inherited = inheritQuickActionsForNewVersion(
        latestSibling.customRoleActions,
        baseSnapshot.roles,
      )
      const mergedActions = mergeScriptCustomRoleActionsMap(
        inherited.actions,
        metaActions,
      )
      const nextSnapshot: ScriptSnapshot = {
        ...baseSnapshot,
        version: nextVersion,
      }
      const record: SavedCustomScript = {
        id: newId('script'),
        name: cleanName,
        version: nextVersion,
        contentHash: incomingHash,
        pinned: false,
        createdAt: at,
        updatedAt: at,
        rawJson: options?.rawJson,
        ...(mergedActions ? { customRoleActions: mergedActions } : {}),
        snapshot: nextSnapshot,
      }
      await this.saveLocal(record)
      return {
        script: record,
        replaced: false,
        outcome: 'created-version',
        diff,
        inheritedQuickActionCount: inherited.inheritedCount,
        previousVersionLabel:
          normalizeScriptVersion(
            latestSibling.version ?? latestSibling.snapshot.version,
          ) ?? latestSibling.name,
      }
    }

    const nextSnapshot: ScriptSnapshot = {
      ...baseSnapshot,
      ...(incomingVersion ? { version: incomingVersion } : {}),
    }
    if (!incomingVersion) delete nextSnapshot.version
    const record: SavedCustomScript = {
      id: newId('script'),
      name: cleanName,
      ...(incomingVersion ? { version: incomingVersion } : {}),
      contentHash: incomingHash,
      pinned: false,
      createdAt: at,
      updatedAt: at,
      rawJson: options?.rawJson,
      ...(metaActions ? { customRoleActions: metaActions } : {}),
      snapshot: nextSnapshot,
    }
    await this.saveLocal(record)
    return { script: record, replaced: false, outcome: 'created-new' }
  }

  async updateMetadata(
    id: string,
    patch: { name?: string; version?: string | null },
  ): Promise<SavedCustomScript | undefined> {
    const existing = await this.repo.getScript(id)
    if (!existing) return undefined
    const nextName =
      patch.name !== undefined && patch.name.trim()
        ? patch.name.trim()
        : existing.name
    const nextVersion =
      patch.version === undefined
        ? normalizeScriptVersion(existing.version ?? existing.snapshot.version)
        : normalizeScriptVersion(patch.version)
    const nextSnapshot: ScriptSnapshot = {
      ...existing.snapshot,
      name: nextName,
    }
    if (nextVersion) {
      nextSnapshot.version = nextVersion
    } else {
      delete nextSnapshot.version
    }
    const updated: SavedCustomScript = {
      ...existing,
      name: nextName,
      updatedAt: nowIso(),
      snapshot: nextSnapshot,
    }
    if (nextVersion) {
      updated.version = nextVersion
    } else {
      delete updated.version
    }
    await this.saveLocal(updated)
    return updated
  }

  async rename(id: string, nextName: string): Promise<SavedCustomScript | undefined> {
    return this.updateMetadata(id, { name: nextName })
  }

  async setPrimaryVersion(id: string): Promise<SavedCustomScript | undefined> {
    const existing = await this.repo.getScript(id)
    if (!existing) return undefined
    const all = await this.repo.listScripts()
    const nameKey = normalizeScriptNameKey(existing.name)
    const siblings = all.filter(
      (s) => s.id !== existing.id && normalizeScriptNameKey(s.name) === nameKey,
    )
    const at = nowIso()
    let shouldPin = Boolean(existing.pinned)
    for (const sib of siblings) {
      if (sib.pinned) {
        shouldPin = true
        await this.saveLocal({ ...sib, pinned: false })
      }
    }
    const updated: SavedCustomScript = {
      ...existing,
      pinned: shouldPin,
      lastUsedAt: at,
      updatedAt: at,
    }
    await this.saveLocal(updated)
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
    await this.saveLocal(updated)
    return updated
  }

  async markUsed(id: string): Promise<void> {
    const existing = await this.repo.getScript(id)
    if (!existing) return
    const updated: SavedCustomScript = {
      ...existing,
      lastUsedAt: nowIso(),
    }
    await this.saveLocal(updated)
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
    await this.saveLocal(updated)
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
    await this.saveLocal(updated)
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
    this.emitChange({ kind: 'official-actions', source: 'local' })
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
    this.emitChange({ kind: 'official-actions', source: 'local' })
    return saved
  }

  importOfficialRoleQuickActions(
    incoming: OfficialScriptQuickActionsStore,
    mode: MatchImportConflictMode,
  ): OfficialScriptQuickActionsStore {
    const current = loadOfficialScriptQuickActions()
    const merged = mergeOfficialScriptQuickActions(current, incoming, mode)
    const saved = saveOfficialScriptQuickActions(merged)
    this.emitChange({ kind: 'official-actions', source: 'local' })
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
    const target = findBestMatchingSavedScript(script, all)
    if (target) {
      await this.updateRoleQuickActions(target.id, roleId, actions)
      return
    }
    const { script: created } = await this.upsertSnapshot(script)
    await this.updateRoleQuickActions(created.id, roleId, actions)
  }

  async delete(id: string): Promise<void> {
    await this.repo.deleteScript(id)
    this.emitChange({ kind: 'delete', scriptId: id, source: 'local' })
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
      await this.saveLocal(item)
    }
    return {
      addedCount: plan.addedCount,
      overwrittenCount: plan.overwrittenCount,
      skippedCount: plan.skippedCount,
    }
  }
}
