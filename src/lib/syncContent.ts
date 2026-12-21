import type { CustomAwardDef, Match, SavedCustomScript } from '@/domain'
import { mergeCustomAwardDefs } from './customAwards'
import {
  mergeOfficialScriptQuickActions,
  type OfficialScriptQuickActionsStore,
} from './customRoleQuickActions'
import type { BackupAppSettings } from './matchBackup'
import { isSampleMatch } from './sampleMatch'

export type CloudSyncStatus =
  | 'idle'
  | 'syncing'
  | 'synced'
  | 'offline'
  | 'conflict'
  | 'error'
  | 'awaiting-merge'

export type SnapshotReason = 'auto' | 'pre_restore' | 'pre_overwrite' | 'manual'
export type SyncTrashKind = 'matches' | 'scripts'
export type InitialMergeStrategy = 'smart-merge' | 'cloud-wins' | 'local-wins'
export type InitialMergeMode =
  | 'empty-both'
  | 'pull-cloud-only'
  | 'prompt-upload-local'
  | 'prompt-merge-both'

export interface CloudUsageSummary {
  usedMatches: number
  quotaMatches: number
  usedScripts: number
  quotaScripts: number
  trashMatches: number
  trashScripts: number
}

export interface CloudMatchEnvelope {
  clientId: string
  version: number
  serverUpdatedAt: string
  deletedAt: string | null
  match: Match | null
}

export interface CloudScriptEnvelope {
  clientId: string
  version: number
  serverUpdatedAt: string
  deletedAt: string | null
  script: SavedCustomScript | null
}

export interface CloudPreferencesPayload {
  appSettings?: BackupAppSettings
  customAwards?: CustomAwardDef[]
  playerAliases?: Record<string, string>
  officialScriptRoleActions?: OfficialScriptQuickActionsStore
}

export interface CloudPreferencesEnvelope {
  version: number
  serverUpdatedAt: string
  preferences: CloudPreferencesPayload
}

export interface SyncBootstrapResponse {
  incremental: boolean
  hasCloudData: boolean
  cursor: string
  serverTime: string
  trashCount: number
  usage: CloudUsageSummary
  matches: CloudMatchEnvelope[]
  scripts: CloudScriptEnvelope[]
  preferences: CloudPreferencesEnvelope | null
}

export interface CloudTrashItem {
  kind: SyncTrashKind
  clientId: string
  version: number
  title: string
  subtitle: string | null
  playerCount?: number
  eventCount?: number
  deletedAt: string
  expiresAt: string
}

export interface MatchSnapshotSummary {
  id: string
  matchVersion: number
  title: string | null
  scriptName: string
  playerCount: number
  eventCount: number
  reason: SnapshotReason
  createdAt: string
}

export type SyncConflictItem =
  | {
      conflictId: string
      kind: 'match'
      clientId: string
      localUpdatedAt: string
      serverUpdatedAt: string
      serverVersion: number
      deletedOnServer: boolean
      localMatch: Match
      serverMatch: Match
    }
  | {
      conflictId: string
      kind: 'script'
      clientId: string
      localUpdatedAt: string
      serverUpdatedAt: string
      serverVersion: number
      deletedOnServer: boolean
      localScript: SavedCustomScript
      serverScript: SavedCustomScript
    }

export interface InitialMergePlan {
  matchesToPush: Array<{ match: Match; baseVersion: number | null; force: boolean }>
  matchesToPull: Array<{ match: Match; version: number; serverUpdatedAt: string }>
  localMatchIdsToDelete: string[]
  cloudMatchIdsToTrash: string[]
  scriptsToPush: Array<{ script: SavedCustomScript; baseVersion: number | null; force: boolean }>
  scriptsToPull: Array<{ script: SavedCustomScript; version: number; serverUpdatedAt: string }>
  localScriptIdsToDelete: string[]
  cloudScriptIdsToTrash: string[]
  mergedPreferences: CloudPreferencesPayload
  pushPreferences: boolean
}

function toTimestampMs(iso: string | undefined | null): number {
  if (!iso) return 0
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : 0
}

/** Decide how to greet a user during their first cloud sync session. */
export function shouldPromptInitialMerge(
  localMatches: readonly Match[],
  localScripts: readonly SavedCustomScript[],
  cloudMatches: readonly CloudMatchEnvelope[],
  cloudScripts: readonly CloudScriptEnvelope[],
): InitialMergeMode {
  const realLocalMatches = localMatches.filter((m) => !isSampleMatch(m))
  const hasLocal = realLocalMatches.length > 0 || localScripts.length > 0
  const activeCloudMatches = cloudMatches.filter((m) => !m.deletedAt && m.match)
  const activeCloudScripts = cloudScripts.filter((s) => !s.deletedAt && s.script)
  const hasCloud = activeCloudMatches.length > 0 || activeCloudScripts.length > 0

  if (!hasLocal && !hasCloud) return 'empty-both'
  if (!hasLocal && hasCloud) return 'pull-cloud-only'
  if (hasLocal && !hasCloud) return 'prompt-upload-local'
  return 'prompt-merge-both'
}

function mergeAliases(
  localAliases: Readonly<Record<string, string>> | undefined,
  cloudAliases: Readonly<Record<string, string>> | undefined,
  prefer: 'local' | 'cloud',
): Record<string, string> {
  if (prefer === 'local') {
    return { ...(cloudAliases ?? {}), ...(localAliases ?? {}) }
  }
  return { ...(localAliases ?? {}), ...(cloudAliases ?? {}) }
}

/** Compute deterministic merge actions for first-login local ↔ cloud reconciliation. */
export function planInitialCloudMerge(params: {
  strategy: InitialMergeStrategy
  localMatches: readonly Match[]
  localScripts: readonly SavedCustomScript[]
  cloudMatches: readonly CloudMatchEnvelope[]
  cloudScripts: readonly CloudScriptEnvelope[]
  localPrefs: CloudPreferencesPayload
  cloudPrefs: CloudPreferencesPayload | null
  cloudPrefsUpdatedAt?: string | null
}): InitialMergePlan {
  const { strategy, localMatches, localScripts, localPrefs } = params
  const cloudPrefs = params.cloudPrefs

  const cloudMatchMap = new Map<string, CloudMatchEnvelope>()
  for (const env of params.cloudMatches) {
    if (!env.deletedAt && env.match) {
      cloudMatchMap.set(env.clientId, env)
    }
  }
  const localMatchMap = new Map<string, Match>()
  for (const m of localMatches) {
    localMatchMap.set(m.id, m)
  }

  const cloudScriptMap = new Map<string, CloudScriptEnvelope>()
  for (const env of params.cloudScripts) {
    if (!env.deletedAt && env.script) {
      cloudScriptMap.set(env.clientId, env)
    }
  }
  const localScriptMap = new Map<string, SavedCustomScript>()
  for (const s of localScripts) {
    localScriptMap.set(s.id, s)
  }

  const plan: InitialMergePlan = {
    matchesToPush: [],
    matchesToPull: [],
    localMatchIdsToDelete: [],
    cloudMatchIdsToTrash: [],
    scriptsToPush: [],
    scriptsToPull: [],
    localScriptIdsToDelete: [],
    cloudScriptIdsToTrash: [],
    mergedPreferences: {},
    pushPreferences: false,
  }

  const allMatchIds = new Set([...localMatchMap.keys(), ...cloudMatchMap.keys()])
  for (const id of allMatchIds) {
    const local = localMatchMap.get(id)
    const cloudEnv = cloudMatchMap.get(id)
    const cloud = cloudEnv?.match ?? null

    if (strategy === 'smart-merge') {
      if (local && !cloud) {
        plan.matchesToPush.push({ match: local, baseVersion: null, force: false })
      } else if (!local && cloud && cloudEnv) {
        plan.matchesToPull.push({
          match: cloud,
          version: cloudEnv.version,
          serverUpdatedAt: cloudEnv.serverUpdatedAt,
        })
      } else if (local && cloud && cloudEnv) {
        if (toTimestampMs(local.updatedAt) > toTimestampMs(cloud.updatedAt)) {
          plan.matchesToPush.push({
            match: local,
            baseVersion: cloudEnv.version,
            force: true,
          })
        } else {
          plan.matchesToPull.push({
            match: cloud,
            version: cloudEnv.version,
            serverUpdatedAt: cloudEnv.serverUpdatedAt,
          })
        }
      }
      continue
    }

    if (strategy === 'cloud-wins') {
      if (cloud && cloudEnv) {
        plan.matchesToPull.push({
          match: cloud,
          version: cloudEnv.version,
          serverUpdatedAt: cloudEnv.serverUpdatedAt,
        })
      } else if (local) {
        plan.localMatchIdsToDelete.push(local.id)
      }
      continue
    }

    // local-wins
    if (local) {
      plan.matchesToPush.push({
        match: local,
        baseVersion: cloudEnv?.version ?? null,
        force: Boolean(cloudEnv),
      })
    } else if (cloudEnv) {
      plan.cloudMatchIdsToTrash.push(cloudEnv.clientId)
    }
  }

  const allScriptIds = new Set([...localScriptMap.keys(), ...cloudScriptMap.keys()])
  for (const id of allScriptIds) {
    const local = localScriptMap.get(id)
    const cloudEnv = cloudScriptMap.get(id)
    const cloud = cloudEnv?.script ?? null

    if (strategy === 'smart-merge') {
      if (local && !cloud) {
        plan.scriptsToPush.push({ script: local, baseVersion: null, force: false })
      } else if (!local && cloud && cloudEnv) {
        plan.scriptsToPull.push({
          script: cloud,
          version: cloudEnv.version,
          serverUpdatedAt: cloudEnv.serverUpdatedAt,
        })
      } else if (local && cloud && cloudEnv) {
        if (toTimestampMs(local.updatedAt) > toTimestampMs(cloud.updatedAt)) {
          plan.scriptsToPush.push({
            script: local,
            baseVersion: cloudEnv.version,
            force: true,
          })
        } else {
          plan.scriptsToPull.push({
            script: cloud,
            version: cloudEnv.version,
            serverUpdatedAt: cloudEnv.serverUpdatedAt,
          })
        }
      }
      continue
    }

    if (strategy === 'cloud-wins') {
      if (cloud && cloudEnv) {
        plan.scriptsToPull.push({
          script: cloud,
          version: cloudEnv.version,
          serverUpdatedAt: cloudEnv.serverUpdatedAt,
        })
      } else if (local) {
        plan.localScriptIdsToDelete.push(local.id)
      }
      continue
    }

    // local-wins
    if (local) {
      plan.scriptsToPush.push({
        script: local,
        baseVersion: cloudEnv?.version ?? null,
        force: Boolean(cloudEnv),
      })
    } else if (cloudEnv) {
      plan.cloudScriptIdsToTrash.push(cloudEnv.clientId)
    }
  }

  if (strategy === 'cloud-wins' && cloudPrefs) {
    plan.mergedPreferences = { ...cloudPrefs }
    plan.pushPreferences = false
  } else if (strategy === 'local-wins' || !cloudPrefs) {
    plan.mergedPreferences = { ...localPrefs }
    plan.pushPreferences = true
  } else {
    plan.mergedPreferences = {
      appSettings: localPrefs.appSettings ?? cloudPrefs.appSettings,
      customAwards: mergeCustomAwardDefs(
        cloudPrefs.customAwards ?? [],
        localPrefs.customAwards ?? [],
        'overwrite',
      ).merged,
      playerAliases: mergeAliases(
        localPrefs.playerAliases,
        cloudPrefs.playerAliases,
        'local',
      ),
      officialScriptRoleActions: mergeOfficialScriptQuickActions(
        cloudPrefs.officialScriptRoleActions ?? {},
        localPrefs.officialScriptRoleActions ?? {},
        'overwrite',
      ),
    }
    plan.pushPreferences = true
  }

  return plan
}

/** Calculate whole remaining days before a soft-deleted item expires. */
export function computeTrashRemainingDays(
  expiresAtIso: string,
  nowMs = Date.now(),
): number {
  const expMs = Date.parse(expiresAtIso)
  if (!Number.isFinite(expMs)) return 0
  const diffMs = expMs - nowMs
  if (diffMs <= 0) return 0
  return Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000)))
}
