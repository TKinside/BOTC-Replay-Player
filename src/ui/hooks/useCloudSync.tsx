import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { Match, SavedCustomScript } from '@/domain'
import { getCustomScriptService, getMatchService } from '@/application'
import {
  planInitialCloudMerge,
  shouldPromptInitialMerge,
  type CloudPreferencesPayload,
  type CloudSyncStatus,
  type CloudTrashItem,
  type CloudUsageSummary,
  type InitialMergeMode,
  type InitialMergeStrategy,
  type MatchSnapshotSummary,
  type SyncBootstrapResponse,
  type SyncConflictItem,
  type SyncTrashKind,
} from '@/lib/syncContent'
import { useAuth } from './useAuth'
import { useLocale } from './useLocale'
import {
  APP_SETTINGS_CHANGE_EVENT,
  loadAppSettings,
  saveAppSettings,
  type AppSettings,
} from '../lib/appSettings'
import {
  CUSTOM_AWARDS_CHANGE_EVENT,
  loadCustomAwards,
  saveCustomAwards,
} from '../lib/customAwardsStorage'
import {
  loadPlayerAliases,
  PLAYER_ALIAS_CHANGE_EVENT,
  savePlayerAliases,
} from '../lib/playerAliasStorage'
import {
  createManualMatchSnapshot,
  deleteCloudMatch,
  deleteCloudScript,
  emptyCloudTrash,
  fetchCloudTrash,
  fetchMatchSnapshots,
  fetchSyncBootstrap,
  purgeCloudTrashItem,
  pushCloudMatch,
  pushCloudPreferences,
  pushCloudScript,
  restoreCloudTrashItem,
  restoreMatchSnapshot,
  SyncConflictError,
} from '../lib/syncApi'
import {
  clearMatchQueued,
  clearPreferencesDirty,
  clearScriptQueued,
  countPendingSyncItems,
  loadUserSyncMeta,
  markMatchDeleted,
  markMatchDirty,
  markPreferencesDirty,
  markScriptDeleted,
  markScriptDirty,
  saveUserSyncMeta,
  type UserSyncMeta,
} from '../lib/syncStateStorage'

export type ConflictResolution = 'keep-cloud' | 'overwrite-cloud' | 'save-copy'

export interface MergeWizardState {
  open: boolean
  mode: InitialMergeMode
  localMatchCount: number
  localScriptCount: number
  cloudMatchCount: number
  cloudScriptCount: number
  overlapMatchCount: number
  overlapScriptCount: number
  busy: boolean
  error: string | null
}

export interface CloudSyncContextValue {
  syncEnabled: boolean
  status: CloudSyncStatus
  lastSyncedAt: string | null
  pendingCount: number
  errorMessage: string | null
  usage: CloudUsageSummary | null
  trashCount: number
  conflicts: SyncConflictItem[]
  mergeWizard: MergeWizardState | null
  trashModalOpen: boolean
  conflictModalOpen: boolean
  setTrashModalOpen: (open: boolean) => void
  setConflictModalOpen: (open: boolean) => void
  reopenMergeWizard: () => void
  deferMergeWizard: () => void
  triggerSyncNow: () => Promise<void>
  executeInitialMerge: (strategy: InitialMergeStrategy) => Promise<void>
  resolveConflict: (conflictId: string, resolution: ConflictResolution) => Promise<void>
  listTrash: () => Promise<CloudTrashItem[]>
  restoreTrash: (kind: SyncTrashKind, clientId: string) => Promise<void>
  purgeTrash: (kind: SyncTrashKind, clientId: string) => Promise<void>
  emptyTrash: () => Promise<void>
  listSnapshots: (clientId: string) => Promise<MatchSnapshotSummary[]>
  createManualSnapshot: (clientId: string) => Promise<MatchSnapshotSummary[]>
  restoreSnapshot: (clientId: string, snapshotId: string) => Promise<MatchSnapshotSummary[]>
}

const DEFAULT_CONTEXT: CloudSyncContextValue = {
  syncEnabled: false,
  status: 'idle',
  lastSyncedAt: null,
  pendingCount: 0,
  errorMessage: null,
  usage: null,
  trashCount: 0,
  conflicts: [],
  mergeWizard: null,
  trashModalOpen: false,
  conflictModalOpen: false,
  setTrashModalOpen: () => {},
  setConflictModalOpen: () => {},
  reopenMergeWizard: () => {},
  deferMergeWizard: () => {},
  triggerSyncNow: async () => {},
  executeInitialMerge: async () => {},
  resolveConflict: async () => {},
  listTrash: async () => [],
  restoreTrash: async () => {},
  purgeTrash: async () => {},
  emptyTrash: async () => {},
  listSnapshots: async () => [],
  createManualSnapshot: async () => [],
  restoreSnapshot: async () => [],
}

const CloudSyncContext = createContext<CloudSyncContextValue>(DEFAULT_CONTEXT)

const PUSH_DEBOUNCE_MS = 2500
const VISIBILITY_PULL_THROTTLE_MS = 30_000
const MATCH_PUSH_CONCURRENCY = 3

function maxCursorIso(a: string, b?: string | null): string {
  if (!b) return a
  return b > a ? b : a
}

async function runWithConcurrency<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0) return
  let nextIndex = 0
  let firstError: unknown = null
  const workerCount = Math.min(Math.max(1, concurrency), items.length)
  const runners = Array.from({ length: workerCount }, async () => {
    while (firstError === null) {
      const idx = nextIndex
      if (idx >= items.length) return
      nextIndex = idx + 1
      try {
        await worker(items[idx]!)
      } catch (err) {
        if (firstError === null) firstError = err
        return
      }
    }
  })
  await Promise.all(runners)
  if (firstError !== null) throw firstError
}

function collectLocalPreferences(): CloudPreferencesPayload {
  return {
    appSettings: loadAppSettings(),
    customAwards: loadCustomAwards(),
    playerAliases: loadPlayerAliases(),
    officialScriptRoleActions: getCustomScriptService().getOfficialRoleQuickActions(),
  }
}

function applyRemotePreferences(
  prefs: CloudPreferencesPayload,
  guardRef: { current: boolean },
): void {
  guardRef.current = true
  try {
    if (prefs.appSettings && typeof prefs.appSettings === 'object') {
      const merged = { ...loadAppSettings(), ...prefs.appSettings } as AppSettings
      saveAppSettings(merged)
    }
    if (Array.isArray(prefs.customAwards)) {
      saveCustomAwards(prefs.customAwards)
    }
    if (prefs.playerAliases && typeof prefs.playerAliases === 'object') {
      savePlayerAliases(prefs.playerAliases)
    }
    if (
      prefs.officialScriptRoleActions &&
      typeof prefs.officialScriptRoleActions === 'object'
    ) {
      getCustomScriptService().applyRemoteOfficialRoleQuickActions(
        prefs.officialScriptRoleActions,
      )
    }
  } finally {
    guardRef.current = false
  }
}

function buildCopyId(prefix: 'match' | 'script'): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10)
  return `${prefix}-copy-${rand}`
}

/** Local-first cloud sync provider running quietly only when authenticated on a sync-enabled server. */
export function CloudSyncProvider({ children }: { children: ReactNode }) {
  const auth = useAuth()
  const { syncUser } = auth
  const { locale } = useLocale()
  const syncEnabled = Boolean(
    auth.authAvailable && auth.capabilities.sync && auth.user,
  )
  const userId = syncEnabled ? auth.user!.id : null

  const [status, setStatus] = useState<CloudSyncStatus>('idle')
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null)
  const [pendingCount, setPendingCount] = useState(0)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [usage, setUsage] = useState<CloudUsageSummary | null>(null)
  const [trashCount, setTrashCount] = useState(0)
  const [conflicts, setConflicts] = useState<SyncConflictItem[]>([])
  const [mergeWizard, setMergeWizard] = useState<MergeWizardState | null>(null)
  const [trashModalOpen, setTrashModalOpen] = useState(false)
  const [conflictModalOpen, setConflictModalOpen] = useState(false)

  const metaRef = useRef<UserSyncMeta | null>(null)
  const pendingBootstrapRef = useRef<SyncBootstrapResponse | null>(null)
  const inFlightRef = useRef(false)
  const retriggerRef = useRef(false)
  const applyingRemotePrefsRef = useRef(false)
  const debounceTimerRef = useRef<number | null>(null)
  const lastPullMsRef = useRef(0)
  const flushRef = useRef<((options?: { forcePull?: boolean }) => Promise<void>) | null>(null)
  const maintenanceBlockingRef = useRef(auth.maintenanceBlocking)
  const prevMaintenanceBlockingRef = useRef(auth.maintenanceBlocking)

  useEffect(() => {
    maintenanceBlockingRef.current = auth.maintenanceBlocking
  }, [auth.maintenanceBlocking])

  const commitMeta = useCallback(
    (next: UserSyncMeta) => {
      if (!userId) return
      metaRef.current = saveUserSyncMeta(userId, next)
      setPendingCount(countPendingSyncItems(next))
      if (next.lastSyncedAt) {
        setLastSyncedAt(next.lastSyncedAt)
      }
    },
    [userId],
  )

  const upsertConflict = useCallback((item: SyncConflictItem) => {
    setConflicts((prev) => {
      const filtered = prev.filter((c) => c.conflictId !== item.conflictId)
      return [...filtered, item]
    })
  }, [])

  const removeConflict = useCallback((conflictId: string) => {
    setConflicts((prev) => prev.filter((c) => c.conflictId !== conflictId))
  }, [])

  const clearDebounce = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = null
    }
  }, [])

  const flushAndPullInternal = useCallback(
    async (options?: { forcePull?: boolean }) => {
      if (!userId || !metaRef.current) return
      if (!metaRef.current.initialized) return
      if (maintenanceBlockingRef.current) return
      if (inFlightRef.current) {
        retriggerRef.current = true
        return
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setStatus('offline')
        return
      }

      inFlightRef.current = true
      retriggerRef.current = false
      setStatus('syncing')
      setErrorMessage(null)

      const matchService = getMatchService()
      const scriptService = getCustomScriptService()
      let foundConflict = false
      let latestUsage: CloudUsageSummary | null = null

      try {
        // 1. Flush queued match deletes
        for (const id of [...metaRef.current.deletedMatchIds]) {
          const res = await deleteCloudMatch(id)
          latestUsage = res.usage
          commitMeta(clearMatchQueued(metaRef.current, id, 0))
        }

        // 2. Flush queued match upserts with bounded concurrency (3)
        await runWithConcurrency(
          [...metaRef.current.dirtyMatchIds],
          MATCH_PUSH_CONCURRENCY,
          async (id) => {
            if (!metaRef.current) return
            const localMatch = await matchService.get(id)
            if (!localMatch) {
              if (metaRef.current) {
                commitMeta(clearMatchQueued(metaRef.current, id))
              }
              return
            }
            try {
              const baseVersion = metaRef.current?.matchVersions[id] ?? null
              const res = await pushCloudMatch({
                match: localMatch,
                baseVersion,
              })
              latestUsage = res.usage
              if (metaRef.current) {
                commitMeta(clearMatchQueued(metaRef.current, id, res.version))
              }
              removeConflict(`match:${id}`)
            } catch (err) {
              if (err instanceof SyncConflictError && err.serverMatch) {
                foundConflict = true
                upsertConflict({
                  conflictId: `match:${id}`,
                  kind: 'match',
                  clientId: id,
                  localUpdatedAt: localMatch.updatedAt,
                  serverUpdatedAt: err.serverUpdatedAt,
                  serverVersion: err.serverVersion,
                  deletedOnServer: Boolean(err.deletedAt),
                  localMatch,
                  serverMatch: err.serverMatch,
                })
              } else {
                throw err
              }
            }
          },
        )

        // 3. Flush queued script deletes
        for (const id of [...metaRef.current.deletedScriptIds]) {
          const res = await deleteCloudScript(id)
          latestUsage = res.usage
          commitMeta(clearScriptQueued(metaRef.current, id, 0))
        }

        // 4. Flush queued script upserts
        const localScripts = await scriptService.list()
        for (const id of [...metaRef.current.dirtyScriptIds]) {
          const localScript = localScripts.find((s) => s.id === id)
          if (!localScript) {
            commitMeta(clearScriptQueued(metaRef.current, id))
            continue
          }
          try {
            const res = await pushCloudScript({
              script: localScript,
              baseVersion: metaRef.current.scriptVersions[id] ?? null,
            })
            latestUsage = res.usage
            commitMeta(clearScriptQueued(metaRef.current, id, res.version))
            removeConflict(`script:${id}`)
          } catch (err) {
            if (err instanceof SyncConflictError && err.serverScript) {
              foundConflict = true
              upsertConflict({
                conflictId: `script:${id}`,
                kind: 'script',
                clientId: id,
                localUpdatedAt: localScript.updatedAt,
                serverUpdatedAt: err.serverUpdatedAt,
                serverVersion: err.serverVersion,
                deletedOnServer: Boolean(err.deletedAt),
                localScript,
                serverScript: err.serverScript,
              })
            } else {
              throw err
            }
          }
        }

        // 5. Flush queued preferences
        if (metaRef.current.preferencesDirty) {
          try {
            const res = await pushCloudPreferences({
              preferences: collectLocalPreferences(),
              baseVersion: metaRef.current.preferencesVersion,
            })
            commitMeta(clearPreferencesDirty(metaRef.current, res.version))
          } catch (err) {
            if (err instanceof SyncConflictError && err.serverPreferences) {
              const forceRes = await pushCloudPreferences({
                preferences: collectLocalPreferences(),
                baseVersion: err.serverVersion,
                force: true,
              })
              commitMeta(clearPreferencesDirty(metaRef.current, forceRes.version))
            } else {
              throw err
            }
          }
        }

        // 6. Incremental pull
        if (options?.forcePull !== false) {
          const delta = await fetchSyncBootstrap(metaRef.current.cursor)
          if (delta.user !== undefined) {
            syncUser(delta.user)
          }
          lastPullMsRef.current = Date.now()
          latestUsage = delta.usage
          setTrashCount(delta.trashCount)

          const dirtyMatchSet = new Set(metaRef.current.dirtyMatchIds)
          const deletedMatchSet = new Set(metaRef.current.deletedMatchIds)
          let nextMeta = { ...metaRef.current }
          nextMeta.matchVersions = { ...nextMeta.matchVersions }
          nextMeta.scriptVersions = { ...nextMeta.scriptVersions }

          for (const env of delta.matches) {
            if (dirtyMatchSet.has(env.clientId) || deletedMatchSet.has(env.clientId)) {
              continue
            }
            if (env.deletedAt || !env.match) {
              await matchService.deleteRemoteMatch(env.clientId)
              delete nextMeta.matchVersions[env.clientId]
            } else {
              await matchService.applyRemoteMatch(env.match)
              nextMeta.matchVersions[env.clientId] = env.version
            }
          }

          const dirtyScriptSet = new Set(metaRef.current.dirtyScriptIds)
          const deletedScriptSet = new Set(metaRef.current.deletedScriptIds)
          for (const env of delta.scripts) {
            if (dirtyScriptSet.has(env.clientId) || deletedScriptSet.has(env.clientId)) {
              continue
            }
            if (env.deletedAt || !env.script) {
              await scriptService.deleteRemoteScript(env.clientId)
              delete nextMeta.scriptVersions[env.clientId]
            } else {
              await scriptService.applyRemoteScript(env.script)
              nextMeta.scriptVersions[env.clientId] = env.version
            }
          }

          if (delta.preferences && !nextMeta.preferencesDirty) {
            applyRemotePreferences(delta.preferences.preferences, applyingRemotePrefsRef)
            nextMeta.preferencesVersion = delta.preferences.version
          }

          nextMeta.cursor = delta.cursor
          nextMeta.lastSyncedAt = new Date().toISOString()
          commitMeta(nextMeta)
        } else {
          commitMeta({
            ...metaRef.current,
            lastSyncedAt: new Date().toISOString(),
          })
        }

        if (latestUsage) setUsage(latestUsage)
        setStatus(foundConflict ? 'conflict' : 'synced')
      } catch (err) {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          setStatus('offline')
        } else {
          setStatus('error')
          setErrorMessage(err instanceof Error ? err.message : '云端同步失败')
        }
      } finally {
        inFlightRef.current = false
        if (retriggerRef.current) {
          retriggerRef.current = false
          window.setTimeout(() => {
            void flushRef.current?.()
          }, 250)
        }
      }
    },
    [commitMeta, removeConflict, syncUser, upsertConflict, userId],
  )

  useEffect(() => {
    flushRef.current = flushAndPullInternal
  }, [flushAndPullInternal])

  const schedulePush = useCallback(() => {
    if (!userId || !metaRef.current?.initialized) return
    if (maintenanceBlockingRef.current) return
    clearDebounce()
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null
      void flushAndPullInternal({ forcePull: false })
    }, PUSH_DEBOUNCE_MS)
  }, [clearDebounce, flushAndPullInternal, userId])

  const bootstrapForUser = useCallback(async () => {
    if (!userId) return
    const loaded = loadUserSyncMeta(userId)
    metaRef.current = loaded
    setPendingCount(countPendingSyncItems(loaded))
    setLastSyncedAt(loaded.lastSyncedAt)
    setConflicts([])
    setErrorMessage(null)

    if (maintenanceBlockingRef.current) return

    if (loaded.initialized) {
      await flushAndPullInternal({ forcePull: true })
      return
    }

    setStatus('syncing')
    try {
      const boot = await fetchSyncBootstrap(null)
      if (boot.user !== undefined) {
        syncUser(boot.user)
      }
      lastPullMsRef.current = Date.now()
      setUsage(boot.usage)
      setTrashCount(boot.trashCount)

      const matchService = getMatchService()
      const scriptService = getCustomScriptService()
      const [localMatches, localScripts] = await Promise.all([
        matchService.list(),
        scriptService.list(),
      ])

      const mode = shouldPromptInitialMerge(
        localMatches,
        localScripts,
        boot.matches,
        boot.scripts,
      )

      if (mode === 'empty-both') {
        commitMeta({
          ...loaded,
          initialized: true,
          cursor: boot.cursor,
          lastSyncedAt: new Date().toISOString(),
          preferencesVersion: boot.preferences?.version ?? null,
        })
        setMergeWizard(null)
        setStatus('synced')
        return
      }

      if (mode === 'pull-cloud-only') {
        const nextMeta: UserSyncMeta = {
          ...loaded,
          initialized: true,
          cursor: boot.cursor,
          lastSyncedAt: new Date().toISOString(),
          matchVersions: {},
          scriptVersions: {},
          preferencesVersion: boot.preferences?.version ?? null,
        }
        for (const env of boot.matches) {
          if (!env.deletedAt && env.match) {
            await matchService.applyRemoteMatch(env.match)
            nextMeta.matchVersions[env.clientId] = env.version
          }
        }
        for (const env of boot.scripts) {
          if (!env.deletedAt && env.script) {
            await scriptService.applyRemoteScript(env.script)
            nextMeta.scriptVersions[env.clientId] = env.version
          }
        }
        if (boot.preferences) {
          applyRemotePreferences(boot.preferences.preferences, applyingRemotePrefsRef)
        }
        commitMeta(nextMeta)
        setMergeWizard(null)
        setStatus('synced')
        return
      }

      pendingBootstrapRef.current = boot
      const localMatchIds = new Set(localMatches.map((m) => m.id))
      const localScriptIds = new Set(localScripts.map((s) => s.id))
      const overlapMatchCount = boot.matches.filter((m) => !m.deletedAt && localMatchIds.has(m.clientId)).length
      const overlapScriptCount = boot.scripts.filter((s) => !s.deletedAt && localScriptIds.has(s.clientId)).length

      setMergeWizard({
        open: true,
        mode,
        localMatchCount: localMatches.length,
        localScriptCount: localScripts.length,
        cloudMatchCount: boot.matches.filter((m) => !m.deletedAt && m.match).length,
        cloudScriptCount: boot.scripts.filter((s) => !s.deletedAt && s.script).length,
        overlapMatchCount,
        overlapScriptCount,
        busy: false,
        error: null,
      })
      setStatus('awaiting-merge')
    } catch (err) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setStatus('offline')
      } else {
        setStatus('error')
        setErrorMessage(err instanceof Error ? err.message : '初始化云端同步失败')
      }
    }
  }, [commitMeta, flushAndPullInternal, syncUser, userId])

  useEffect(() => {
    if (!userId) {
      clearDebounce()
      metaRef.current = null
      pendingBootstrapRef.current = null
      queueMicrotask(() => {
        setStatus('idle')
        setLastSyncedAt(null)
        setPendingCount(0)
        setErrorMessage(null)
        setUsage(null)
        setTrashCount(0)
        setConflicts([])
        setMergeWizard(null)
        setTrashModalOpen(false)
        setConflictModalOpen(false)
      })
      return
    }
    queueMicrotask(() => {
      void bootstrapForUser()
    })
  }, [bootstrapForUser, clearDebounce, userId])

  useEffect(() => {
    if (!userId) return
    const matchService = getMatchService()
    const scriptService = getCustomScriptService()

    const unsubMatch = matchService.subscribe((event) => {
      if (event.source !== 'local' || !metaRef.current) return
      const next =
        event.kind === 'upsert'
          ? markMatchDirty(metaRef.current, event.matchId)
          : markMatchDeleted(metaRef.current, event.matchId)
      commitMeta(next)
      schedulePush()
    })

    const unsubScript = scriptService.subscribeSync((event) => {
      if (event.source !== 'local' || !metaRef.current) return
      if (event.kind === 'official-actions') {
        if (applyingRemotePrefsRef.current) return
        commitMeta(markPreferencesDirty(metaRef.current))
        schedulePush()
        return
      }
      const next =
        event.kind === 'upsert'
          ? markScriptDirty(metaRef.current, event.scriptId)
          : markScriptDeleted(metaRef.current, event.scriptId)
      commitMeta(next)
      schedulePush()
    })

    const onPrefsChanged = () => {
      if (applyingRemotePrefsRef.current || !metaRef.current) return
      commitMeta(markPreferencesDirty(metaRef.current))
      schedulePush()
    }

    const onOnline = () => {
      void flushAndPullInternal({ forcePull: true })
    }

    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - lastPullMsRef.current < VISIBILITY_PULL_THROTTLE_MS) return
      void flushAndPullInternal({ forcePull: true })
    }

    window.addEventListener(APP_SETTINGS_CHANGE_EVENT, onPrefsChanged)
    window.addEventListener(CUSTOM_AWARDS_CHANGE_EVENT, onPrefsChanged)
    window.addEventListener(PLAYER_ALIAS_CHANGE_EVENT, onPrefsChanged)
    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      clearDebounce()
      unsubMatch()
      unsubScript()
      window.removeEventListener(APP_SETTINGS_CHANGE_EVENT, onPrefsChanged)
      window.removeEventListener(CUSTOM_AWARDS_CHANGE_EVENT, onPrefsChanged)
      window.removeEventListener(PLAYER_ALIAS_CHANGE_EVENT, onPrefsChanged)
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [clearDebounce, commitMeta, flushAndPullInternal, schedulePush, userId])

  useEffect(() => {
    const wasBlocking = prevMaintenanceBlockingRef.current
    prevMaintenanceBlockingRef.current = auth.maintenanceBlocking
    if (wasBlocking && !auth.maintenanceBlocking && userId) {
      if (metaRef.current?.initialized) {
        void flushAndPullInternal({ forcePull: true })
      } else {
        void bootstrapForUser()
      }
    }
  }, [auth.maintenanceBlocking, bootstrapForUser, flushAndPullInternal, userId])

  const executeInitialMerge = useCallback(
    async (strategy: InitialMergeStrategy) => {
      if (!userId || !pendingBootstrapRef.current) return
      const boot = pendingBootstrapRef.current
      setMergeWizard((prev) => (prev ? { ...prev, busy: true, error: null } : prev))
      setStatus('syncing')

      try {
        const matchService = getMatchService()
        const scriptService = getCustomScriptService()
        const [localMatches, localScripts] = await Promise.all([
          matchService.list(),
          scriptService.list(),
        ])

        const plan = planInitialCloudMerge({
          strategy,
          localMatches,
          localScripts,
          cloudMatches: boot.matches,
          cloudScripts: boot.scripts,
          localPrefs: collectLocalPreferences(),
          cloudPrefs: boot.preferences?.preferences ?? null,
        })

        const matchVersions: Record<string, number> = {}
        const scriptVersions: Record<string, number> = {}
        let latestUsage: CloudUsageSummary | null = boot.usage
        let latestCursor = boot.cursor

        for (const item of plan.matchesToPull) {
          await matchService.applyRemoteMatch(item.match)
          matchVersions[item.match.id] = item.version
        }
        for (const id of plan.localMatchIdsToDelete) {
          await matchService.deleteRemoteMatch(id)
        }
        await runWithConcurrency(
          plan.matchesToPush,
          MATCH_PUSH_CONCURRENCY,
          async (item) => {
            const res = await pushCloudMatch({
              match: item.match,
              baseVersion: item.baseVersion,
              force: item.force,
              snapshotReason: item.force ? 'pre_overwrite' : 'auto',
            })
            matchVersions[item.match.id] = res.version
            latestUsage = res.usage
            latestCursor = maxCursorIso(latestCursor, res.serverUpdatedAt)
          },
        )
        for (const id of plan.cloudMatchIdsToTrash) {
          const res = await deleteCloudMatch(id)
          latestUsage = res.usage
          latestCursor = maxCursorIso(latestCursor, res.serverUpdatedAt)
        }

        for (const item of plan.scriptsToPull) {
          await scriptService.applyRemoteScript(item.script)
          scriptVersions[item.script.id] = item.version
        }
        for (const id of plan.localScriptIdsToDelete) {
          await scriptService.deleteRemoteScript(id)
        }
        for (const item of plan.scriptsToPush) {
          const res = await pushCloudScript({
            script: item.script,
            baseVersion: item.baseVersion,
            force: item.force,
          })
          scriptVersions[item.script.id] = res.version
          latestUsage = res.usage
          latestCursor = maxCursorIso(latestCursor, res.serverUpdatedAt)
        }
        for (const id of plan.cloudScriptIdsToTrash) {
          const res = await deleteCloudScript(id)
          latestUsage = res.usage
          latestCursor = maxCursorIso(latestCursor, res.serverUpdatedAt)
        }

        applyRemotePreferences(plan.mergedPreferences, applyingRemotePrefsRef)
        let prefsVersion = boot.preferences?.version ?? null
        if (plan.pushPreferences) {
          const prefRes = await pushCloudPreferences({
            preferences: plan.mergedPreferences,
            baseVersion: prefsVersion,
            force: true,
          })
          prefsVersion = prefRes.version
          latestCursor = maxCursorIso(latestCursor, prefRes.serverUpdatedAt)
        }

        pendingBootstrapRef.current = null
        commitMeta({
          initialized: true,
          cursor: latestCursor,
          lastSyncedAt: new Date().toISOString(),
          matchVersions,
          scriptVersions,
          preferencesVersion: prefsVersion,
          dirtyMatchIds: [],
          deletedMatchIds: [],
          dirtyScriptIds: [],
          deletedScriptIds: [],
          preferencesDirty: false,
        })
        setUsage(latestUsage)
        setTrashCount(
          latestUsage
            ? latestUsage.trashMatches + latestUsage.trashScripts
            : boot.trashCount,
        )
        setMergeWizard(null)
        setStatus('synced')
      } catch (err) {
        const msg = err instanceof Error ? err.message : '首次合并失败'
        setMergeWizard((prev) => (prev ? { ...prev, busy: false, error: msg } : prev))
        setStatus('error')
        setErrorMessage(msg)
      }
    },
    [commitMeta, userId],
  )

  const resolveConflict = useCallback(
    async (conflictId: string, resolution: ConflictResolution) => {
      const item = conflicts.find((c) => c.conflictId === conflictId)
      if (!item || !metaRef.current) return
      const matchService = getMatchService()
      const scriptService = getCustomScriptService()

      if (item.kind === 'match') {
        if (resolution === 'keep-cloud') {
          if (item.deletedOnServer) {
            await matchService.deleteRemoteMatch(item.clientId)
            commitMeta(clearMatchQueued(metaRef.current, item.clientId, 0))
          } else {
            await matchService.applyRemoteMatch(item.serverMatch)
            commitMeta(clearMatchQueued(metaRef.current, item.clientId, item.serverVersion))
          }
        } else if (resolution === 'overwrite-cloud') {
          const res = await pushCloudMatch({
            match: item.localMatch,
            baseVersion: item.serverVersion,
            force: true,
            snapshotReason: 'pre_overwrite',
          })
          setUsage(res.usage)
          commitMeta(clearMatchQueued(metaRef.current, item.clientId, res.version))
        } else {
          const suffix = locale === 'en' ? ' (Conflict Copy)' : '（冲突副本）'
          const copyMatch: Match = {
            ...item.localMatch,
            id: buildCopyId('match'),
            title: `${item.localMatch.title || item.localMatch.script.name}${suffix}`,
            updatedAt: new Date().toISOString(),
          }
          if (item.deletedOnServer) {
            await matchService.deleteRemoteMatch(item.clientId)
            commitMeta(clearMatchQueued(metaRef.current, item.clientId, 0))
          } else {
            await matchService.applyRemoteMatch(item.serverMatch)
            commitMeta(clearMatchQueued(metaRef.current, item.clientId, item.serverVersion))
          }
          await matchService.save(copyMatch)
        }
      } else {
        if (resolution === 'keep-cloud') {
          if (item.deletedOnServer) {
            await scriptService.deleteRemoteScript(item.clientId)
            commitMeta(clearScriptQueued(metaRef.current, item.clientId, 0))
          } else {
            await scriptService.applyRemoteScript(item.serverScript)
            commitMeta(clearScriptQueued(metaRef.current, item.clientId, item.serverVersion))
          }
        } else if (resolution === 'overwrite-cloud') {
          const res = await pushCloudScript({
            script: item.localScript,
            baseVersion: item.serverVersion,
            force: true,
          })
          setUsage(res.usage)
          commitMeta(clearScriptQueued(metaRef.current, item.clientId, res.version))
        } else {
          const suffix = locale === 'en' ? ' (Conflict Copy)' : '（冲突副本）'
          const copyScript: SavedCustomScript = {
            ...item.localScript,
            id: buildCopyId('script'),
            name: `${item.localScript.name}${suffix}`,
            updatedAt: new Date().toISOString(),
            snapshot: {
              ...item.localScript.snapshot,
              name: `${item.localScript.snapshot.name}${suffix}`,
            },
          }
          if (item.deletedOnServer) {
            await scriptService.deleteRemoteScript(item.clientId)
            commitMeta(clearScriptQueued(metaRef.current, item.clientId, 0))
          } else {
            await scriptService.applyRemoteScript(item.serverScript)
            commitMeta(clearScriptQueued(metaRef.current, item.clientId, item.serverVersion))
          }
          await scriptService.importBackupScripts([copyScript], 'overwrite')
        }
      }

      const remaining = conflicts.filter((c) => c.conflictId !== conflictId)
      setConflicts(remaining)
      if (remaining.length === 0) {
        setStatus('synced')
        setConflictModalOpen(false)
      }
    },
    [commitMeta, conflicts, locale],
  )

  const triggerSyncNow = useCallback(async () => {
    if (!userId) return
    clearDebounce()
    if (!metaRef.current?.initialized) {
      await bootstrapForUser()
      return
    }
    await flushAndPullInternal({ forcePull: true })
  }, [bootstrapForUser, clearDebounce, flushAndPullInternal, userId])

  const listTrash = useCallback(async () => {
    const res = await fetchCloudTrash()
    setUsage(res.usage)
    setTrashCount(res.usage.trashMatches + res.usage.trashScripts)
    return res.items
  }, [])

  const restoreTrash = useCallback(
    async (kind: SyncTrashKind, clientId: string) => {
      const res = await restoreCloudTrashItem(kind, clientId)
      setUsage(res.usage)
      setTrashCount(res.usage.trashMatches + res.usage.trashScripts)
      if (!metaRef.current) return
      if (kind === 'matches') {
        await getMatchService().applyRemoteMatch(res.item as Match)
        commitMeta(clearMatchQueued(metaRef.current, clientId, res.version))
      } else {
        await getCustomScriptService().applyRemoteScript(res.item as SavedCustomScript)
        commitMeta(clearScriptQueued(metaRef.current, clientId, res.version))
      }
    },
    [commitMeta],
  )

  const purgeTrash = useCallback(async (kind: SyncTrashKind, clientId: string) => {
    const res = await purgeCloudTrashItem(kind, clientId)
    setUsage(res.usage)
    setTrashCount(res.usage.trashMatches + res.usage.trashScripts)
  }, [])

  const emptyTrash = useCallback(async () => {
    const res = await emptyCloudTrash()
    setUsage(res.usage)
    setTrashCount(0)
  }, [])

  const flushMatchBeforeSnapshot = useCallback(
    async (clientId: string) => {
      if (metaRef.current?.dirtyMatchIds.includes(clientId)) {
        clearDebounce()
        await flushAndPullInternal({ forcePull: false })
      }
    },
    [clearDebounce, flushAndPullInternal],
  )

  const listSnapshots = useCallback(
    async (clientId: string) => {
      await flushMatchBeforeSnapshot(clientId)
      const res = await fetchMatchSnapshots(clientId)
      return res.items
    },
    [flushMatchBeforeSnapshot],
  )

  const createManualSnapshot = useCallback(
    async (clientId: string) => {
      await flushMatchBeforeSnapshot(clientId)
      const res = await createManualMatchSnapshot(clientId)
      return res.items
    },
    [flushMatchBeforeSnapshot],
  )

  const restoreSnapshot = useCallback(
    async (clientId: string, snapshotId: string) => {
      const res = await restoreMatchSnapshot(clientId, snapshotId)
      await getMatchService().applyRemoteMatch(res.match)
      if (metaRef.current) {
        commitMeta(clearMatchQueued(metaRef.current, clientId, res.version))
      }
      return res.snapshots
    },
    [commitMeta],
  )

  const value = useMemo<CloudSyncContextValue>(
    () => ({
      syncEnabled,
      status,
      lastSyncedAt,
      pendingCount,
      errorMessage,
      usage,
      trashCount,
      conflicts,
      mergeWizard,
      trashModalOpen,
      conflictModalOpen,
      setTrashModalOpen,
      setConflictModalOpen,
      reopenMergeWizard: () =>
        setMergeWizard((prev) => (prev ? { ...prev, open: true } : prev)),
      deferMergeWizard: () =>
        setMergeWizard((prev) => (prev ? { ...prev, open: false } : prev)),
      triggerSyncNow,
      executeInitialMerge,
      resolveConflict,
      listTrash,
      restoreTrash,
      purgeTrash,
      emptyTrash,
      listSnapshots,
      createManualSnapshot,
      restoreSnapshot,
    }),
    [
      conflictModalOpen,
      conflicts,
      createManualSnapshot,
      emptyTrash,
      errorMessage,
      executeInitialMerge,
      lastSyncedAt,
      listSnapshots,
      listTrash,
      mergeWizard,
      pendingCount,
      purgeTrash,
      resolveConflict,
      restoreSnapshot,
      restoreTrash,
      status,
      syncEnabled,
      trashCount,
      trashModalOpen,
      triggerSyncNow,
      usage,
    ],
  )

  return (
    <CloudSyncContext.Provider value={value}>
      {children}
    </CloudSyncContext.Provider>
  )
}

export function useCloudSync(): CloudSyncContextValue {
  return useContext(CloudSyncContext)
}
