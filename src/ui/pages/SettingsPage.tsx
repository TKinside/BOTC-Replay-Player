import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { AnimatePresence, motion } from 'motion/react'
import { getCustomScriptService, getMatchService } from '@/application'
import type {
  AwardToneId,
  CustomAwardDef,
  CustomRoleQuickAction,
  SavedCustomScript,
} from '@/domain'
import type { OfficialScriptQuickActionsStore } from '@/lib/customRoleQuickActions'
import type { TownsquareParseOutcome } from '@/adapters/script'
import { ensureSignatureFontsLoaded } from '@/adapters/export/signatureFont'
import {
  buildBackupPayload,
  formatBackupFilename,
  parseBackupPayload,
  serializeBackupPayload,
  type BackupAppSettings,
  type MatchImportConflictMode,
} from '@/lib/matchBackup'
import { useAppSettings } from '../hooks/useAppSettings'
import { useCustomAwards } from '../hooks/useCustomAwards'
import { useCustomScripts } from '../hooks/useCustomScripts'
import { useLocale } from '../hooks/useLocale'
import { useAccountFeatureGate } from '../components/auth/FeatureUnlockGate'
import {
  hasCustomNewMatchDefaults,
  type AppSettings,
} from '../lib/appSettings'
import {
  useMotionEnabled,
  useMotionLevel,
  usePrefersReducedMotion,
} from '../hooks/useMotionLevel'
import { usePageTransition } from '../hooks/usePageTransition'
import { motionExitTransition, motionTransition } from '../lib/motionPrefs'
import {
  detectShortcutConflicts,
  eventToShortcutCombo,
  normalizeLogShortcuts,
  type LogShortcutActionId,
} from '../lib/logShortcuts'
import {
  loadPlayerAliases,
  sanitizeAliasMap,
  savePlayerAliases,
} from '../lib/playerAliasStorage'
import {
  resolveSettingsSectionFromHash,
  type SettingsSectionId,
} from '../lib/settingsNav'
import { DraftingRuleDivider } from '../components/GrimoireOrnaments'
import { SettingsNavRail } from '../components/settings/SettingsNavRail'
import { RecordingSettingsPanel } from '../components/settings/RecordingSettingsPanel'
import { MotionSettingsPanel } from '../components/settings/MotionSettingsPanel'
import { ShortcutsSettingsPanel } from '../components/settings/ShortcutsSettingsPanel'
import { ScriptLibrarySettingsPanel } from '../components/settings/ScriptLibrarySettingsPanel'
import { CustomAwardsSettingsPanel } from '../components/settings/CustomAwardsSettingsPanel'
import { BackupSettingsPanel } from '../components/settings/BackupSettingsPanel'
import { SeatingDefaultsPanel } from '../components/settings/SeatingDefaultsPanel'
import {
  SettingSwitchRow,
  SettingsSectionFrame,
} from '../components/settings/SettingsPrimitives'
import {
  ExportStyleSettingsPanel,
  STORYTELLER_SAMPLE_NAME,
} from '../components/settings/ExportStyleSettingsPanel'

function buildImportedSettingsPatch(
  imported: BackupAppSettings,
): Partial<AppSettings> {
  const patch: Partial<AppSettings> = {}
  const boolKeys = [
    'autoCommitRecordOnClose',
    'nightGuidedAutoAdvance',
    'enableQuickPickDigits',
    'openingAnimationEnabled',
    'showPhaseEnLabel',
    'showInlineRoleIcons',
    'showPlayerStatusTags',
  ] as const
  for (const key of boolKeys) {
    if (typeof imported[key] === 'boolean') patch[key] = imported[key]
  }
  const strKeys = [
    'defaultPlayerNamePrefix',
    'defaultPlayerNameSuffix',
    'watermarkText',
    'storytellerName',
  ] as const
  for (const key of strKeys) {
    if (typeof imported[key] === 'string') patch[key] = imported[key]
  }
  if (
    imported.lastNominateVoterMode === 'none' ||
    imported.lastNominateVoterMode === 'show' ||
    imported.lastNominateVoterMode === 'stats-only'
  ) {
    patch.lastNominateVoterMode = imported.lastNominateVoterMode
  }
  if (imported.motionLevel) patch.motionLevel = imported.motionLevel
  if (imported.shortcuts) patch.shortcuts = normalizeLogShortcuts(imported.shortcuts)
  if (typeof imported.defaultSeatCount === 'number') {
    patch.defaultSeatCount = imported.defaultSeatCount
  }
  if (imported.defaultPlayerNameTemplate) {
    patch.defaultPlayerNameTemplate = imported.defaultPlayerNameTemplate
  }
  if (imported.initialPhaseMode) patch.initialPhaseMode = imported.initialPhaseMode
  if (imported.exportWidth) patch.exportWidth = imported.exportWidth
  if (imported.exportScale) patch.exportScale = imported.exportScale
  if (imported.exportTheme) patch.exportTheme = imported.exportTheme
  if (imported.watermarkMode) patch.watermarkMode = imported.watermarkMode
  if (imported.logDensity) patch.logDensity = imported.logDensity
  if (imported.deathMarkerStyle) patch.deathMarkerStyle = imported.deathMarkerStyle
  const importedRecord = imported as Record<string, unknown>
  if (typeof importedRecord.autoImportScriptFabled === 'boolean') {
    patch.autoImportScriptFabled = importedRecord.autoImportScriptFabled
  }
  return patch
}

function AutoImportFabledSettingCard({
  checked,
  onToggle,
}: {
  checked: boolean
  onToggle: () => void
}) {
  const { t } = useLocale()
  const title = t('home:rail.autoImportFabledLabel')
  const desc = t('home:rail.autoImportFabledHint')
  return (
    <SettingsSectionFrame
      id="settings-fabled-auto-import"
      testId="settings-fabled-auto-import-section"
      headingId="settings-fabled-auto-import-heading"
      title={t('editor:fabled.title')}
    >
      <div className="mt-4 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/45">
        <SettingSwitchRow
          id="setting-auto-import-script-fabled"
          title={title}
          description={desc}
          checked={checked}
          srLabel={title}
          onToggle={onToggle}
        />
      </div>
    </SettingsSectionFrame>
  )
}

function ActiveSettingsSectionBody({
  activeSection,
  settings,
  effectiveMotionLevel,
  prefersReducedMotion,
  isMac,
  shortcutConflicts,
  conflictedActionIds,
  capturingActionId,
  customScripts,
  customAwards,
  awardsLocked,
  officialRoleActions,
  matchCount,
  aliasCount,
  backupBusy,
  importMode,
  mergePrefs,
  backupStatus,
  backupError,
  onUpdate,
  onReset,
  onSetCapturing,
  onImportCustomScriptJson,
  onTogglePinScript,
  onRenameScript,
  onUpdateScriptMetadata,
  onSetPrimaryScriptVersion,
  onUpdateCustomRoleActions,
  onUpdateOfficialRoleActions,
  onImportCustomRoleActionsMap,
  onImportOfficialRoleActionsMap,
  onDeleteScript,
  onCreateAward,
  onUpdateAward,
  onDeleteAward,
  onMoveAward,
  onExportBackup,
  onImportModeChange,
  onMergePrefsChange,
  onImportFile,
}: {
  activeSection: SettingsSectionId
  settings: AppSettings
  effectiveMotionLevel: ReturnType<typeof useMotionLevel>
  prefersReducedMotion: boolean
  isMac: boolean
  shortcutConflicts: ReturnType<typeof detectShortcutConflicts>
  conflictedActionIds: ReadonlySet<LogShortcutActionId>
  capturingActionId: LogShortcutActionId | null
  customScripts: readonly SavedCustomScript[]
  customAwards: readonly CustomAwardDef[]
  awardsLocked: boolean
  officialRoleActions: OfficialScriptQuickActionsStore
  matchCount: number | null
  aliasCount: number
  backupBusy: boolean
  importMode: MatchImportConflictMode
  mergePrefs: boolean
  backupStatus: string | null
  backupError: string | null
  onUpdate: (patch: Partial<AppSettings>) => void
  onReset: () => void
  onSetCapturing: (id: LogShortcutActionId | null) => void
  onImportCustomScriptJson: (text: string) => Promise<
    Partial<import('@/application').UpsertCustomScriptResult> & {
      parse: TownsquareParseOutcome
    }
  >
  onTogglePinScript: (id: string) => Promise<void>
  onRenameScript: (id: string, nextName: string) => Promise<void>
  onUpdateScriptMetadata: (
    id: string,
    patch: { name?: string; version?: string | null },
  ) => Promise<void>
  onSetPrimaryScriptVersion: (id: string) => Promise<void>
  onUpdateCustomRoleActions: (
    scriptId: string,
    roleId: string,
    actions: CustomRoleQuickAction[],
  ) => Promise<void>
  onUpdateOfficialRoleActions: (
    editionId: string,
    roleId: string,
    actions: CustomRoleQuickAction[],
  ) => void
  onImportCustomRoleActionsMap: (
    scriptId: string,
    incoming: Record<string, CustomRoleQuickAction[]>,
    mode: 'merge' | 'replace',
  ) => Promise<void>
  onImportOfficialRoleActionsMap: (
    editionId: string,
    incoming: Record<string, CustomRoleQuickAction[]>,
    mode: 'merge' | 'replace',
  ) => void
  onDeleteScript: (id: string) => Promise<void>
  onCreateAward: (input: {
    name: string
    tone: AwardToneId
    description?: string
  }) => CustomAwardDef | null
  onUpdateAward: (
    id: string,
    patch: { name?: string; tone?: AwardToneId; description?: string },
  ) => void
  onDeleteAward: (id: string) => void
  onMoveAward: (id: string, delta: -1 | 1) => void
  onExportBackup: () => void
  onImportModeChange: (mode: MatchImportConflictMode) => void
  onMergePrefsChange: (checked: boolean) => void
  onImportFile: (file: File) => void
}) {
  switch (activeSection) {
    case 'recording':
      return (
        <div className="flex flex-col gap-4">
          <RecordingSettingsPanel
            settings={settings}
            onUpdate={onUpdate}
            onReset={onReset}
          />
          <AutoImportFabledSettingCard
            checked={settings.autoImportScriptFabled}
            onToggle={() =>
              onUpdate({
                autoImportScriptFabled: !settings.autoImportScriptFabled,
              })
            }
          />
        </div>
      )
    case 'motion':
      return (
        <MotionSettingsPanel
          settings={settings}
          effectiveMotionLevel={effectiveMotionLevel}
          prefersReducedMotion={prefersReducedMotion}
          onUpdate={onUpdate}
        />
      )
    case 'shortcuts':
      return (
        <ShortcutsSettingsPanel
          settings={settings}
          isMac={isMac}
          shortcutConflicts={shortcutConflicts}
          conflictedActionIds={conflictedActionIds}
          capturingActionId={capturingActionId}
          onSetCapturing={onSetCapturing}
          onUpdate={onUpdate}
        />
      )
    case 'scripts':
      return (
        <ScriptLibrarySettingsPanel
          scripts={customScripts}
          officialRoleActions={officialRoleActions}
          onImportJson={onImportCustomScriptJson}
          onTogglePin={onTogglePinScript}
          onRename={onRenameScript}
          onUpdateMetadata={onUpdateScriptMetadata}
          onSetPrimaryVersion={onSetPrimaryScriptVersion}
          onUpdateCustomRoleActions={onUpdateCustomRoleActions}
          onUpdateOfficialRoleActions={onUpdateOfficialRoleActions}
          onImportCustomRoleActionsMap={onImportCustomRoleActionsMap}
          onImportOfficialRoleActionsMap={onImportOfficialRoleActionsMap}
          onDelete={onDeleteScript}
        />
      )
    case 'awards':
      return (
        <CustomAwardsSettingsPanel
          awards={customAwards}
          locked={awardsLocked}
          onCreateAward={onCreateAward}
          onUpdateAward={onUpdateAward}
          onDeleteAward={onDeleteAward}
          onMoveAward={onMoveAward}
        />
      )
    case 'backup':
      return (
        <BackupSettingsPanel
          matchCount={matchCount}
          aliasCount={aliasCount}
          customScriptCount={customScripts.length}
          customAwardCount={customAwards.length}
          backupBusy={backupBusy}
          importMode={importMode}
          mergePrefs={mergePrefs}
          backupStatus={backupStatus}
          backupError={backupError}
          onExportBackup={onExportBackup}
          onImportModeChange={onImportModeChange}
          onMergePrefsChange={onMergePrefsChange}
          onImportFile={onImportFile}
        />
      )
    case 'seating':
      return (
        <div className="flex flex-col gap-4">
          <SeatingDefaultsPanel settings={settings} onUpdate={onUpdate} />
          <AutoImportFabledSettingCard
            checked={settings.autoImportScriptFabled}
            onToggle={() =>
              onUpdate({
                autoImportScriptFabled: !settings.autoImportScriptFabled,
              })
            }
          />
        </div>
      )
    case 'export-style':
      return <ExportStyleSettingsPanel settings={settings} onUpdate={onUpdate} />
  }
}

/** Top-level application settings page (`/settings`). */
export function SettingsPage() {
  const { locale, t } = useLocale()
  const gate = useAccountFeatureGate()
  const { settings, updateSettings, resetSettings } = useAppSettings()
  const {
    awards: customAwards,
    createAward: createCustomAward,
    updateAward: updateCustomAward,
    deleteAward: deleteCustomAward,
    moveAward: moveCustomAward,
    importBackupAwards,
  } = useCustomAwards()
  const {
    scripts: customScripts,
    officialRoleActions,
    importFromJsonText: importCustomScriptJson,
    togglePin: togglePinCustomScript,
    renameScript: renameCustomScript,
    updateScriptMetadata,
    setPrimaryVersion: setPrimaryCustomVersion,
    updateRoleQuickActions: updateCustomRoleQuickActions,
    updateOfficialRoleQuickActions,
    importRoleQuickActionsMap: importCustomRoleQuickActionsMap,
    importOfficialRoleQuickActionsMap,
    deleteScript: deleteCustomScript,
  } = useCustomScripts()
  const effectiveMotionLevel = useMotionLevel()
  const motionOn = useMotionEnabled()
  const pageTransition = usePageTransition()
  const location = useLocation()
  const prefersReducedMotion = usePrefersReducedMotion()

  const [syncedHash, setSyncedHash] = useState(location.hash)
  const [activeSection, setActiveSection] = useState<SettingsSectionId>(() =>
    resolveSettingsSectionFromHash(location.hash),
  )
  if (syncedHash !== location.hash) {
    setSyncedHash(location.hash)
    if (location.hash) {
      setActiveSection(resolveSettingsSectionFromHash(location.hash))
    }
  }

  const [matchCount, setMatchCount] = useState<number | null>(null)
  const [aliasCount, setAliasCount] = useState<number>(() =>
    Object.keys(loadPlayerAliases()).length,
  )
  const [importMode, setImportMode] = useState<MatchImportConflictMode>('skip')
  const [mergePrefs, setMergePrefs] = useState(true)
  const [backupBusy, setBackupBusy] = useState(false)
  const [backupStatus, setBackupStatus] = useState<string | null>(null)
  const [backupError, setBackupError] = useState<string | null>(null)
  const [capturingActionId, setCapturingActionId] =
    useState<LogShortcutActionId | null>(null)
  const [, setFontReadyTick] = useState(0)

  const isMac = useMemo(
    () =>
      typeof navigator !== 'undefined' &&
      /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent),
    [],
  )
  const shortcutConflicts = useMemo(
    () => detectShortcutConflicts(settings.shortcuts),
    [settings.shortcuts],
  )
  const conflictedActionIds = useMemo(() => {
    const set = new Set<LogShortcutActionId>()
    for (const conflict of shortcutConflicts) {
      for (const id of conflict.actionIds) set.add(id)
    }
    return set
  }, [shortcutConflicts])

  useEffect(() => {
    if (!capturingActionId) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setCapturingActionId(null)
        return
      }
      const combo = eventToShortcutCombo(e)
      if (!combo) return
      e.preventDefault()
      e.stopPropagation()
      updateSettings({
        shortcuts: { ...settings.shortcuts, [capturingActionId]: combo },
      })
      setCapturingActionId(null)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [capturingActionId, settings.shortcuts, updateSettings])

  const refreshCounts = useCallback(async () => {
    try {
      const list = await getMatchService().list()
      setMatchCount(list.length)
      setAliasCount(Object.keys(loadPlayerAliases()).length)
    } catch {
      // Keep nullable fallback on read error
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const list = await getMatchService().list()
        if (!cancelled) {
          setMatchCount(list.length)
          setAliasCount(Object.keys(loadPlayerAliases()).length)
        }
      } catch {
        // Keep nullable fallback on read error
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const target = settings.storytellerName.trim() || STORYTELLER_SAMPLE_NAME
    let cancelled = false
    void ensureSignatureFontsLoaded(target).then((loaded) => {
      if (!cancelled && loaded) setFontReadyTick((n) => n + 1)
    })
    return () => {
      cancelled = true
    }
  }, [settings.storytellerName])

  async function handleExportBackup() {
    setBackupBusy(true)
    setBackupError(null)
    setBackupStatus(null)
    try {
      const matches = await getMatchService().list()
      const scripts = await getCustomScriptService().list()
      const playerAliases = loadPlayerAliases()
      const payload = buildBackupPayload({
        matches,
        playerAliases,
        appSettings: settings,
        customScripts: scripts,
        officialScriptRoleActions:
          getCustomScriptService().getOfficialRoleQuickActions(),
        customAwards,
      })
      const blob = new Blob([serializeBackupPayload(payload)], {
        type: 'application/json',
      })
      const url = URL.createObjectURL(blob)
      try {
        const a = document.createElement('a')
        a.href = url
        a.download = formatBackupFilename()
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)
      } finally {
        URL.revokeObjectURL(url)
      }
      setMatchCount(matches.length)
      setAliasCount(Object.keys(playerAliases).length)
      setBackupStatus(
        t('settings:backup.exportedMsg', {
          matches: matches.length,
          scripts: scripts.length,
          awards: customAwards.length,
          aliases: Object.keys(playerAliases).length,
        }),
      )
    } catch (err) {
      setBackupError(
        err instanceof Error ? err.message : t('settings:backup.exportFailed'),
      )
    } finally {
      setBackupBusy(false)
    }
  }

  async function handleImportFile(file: File) {
    setBackupBusy(true)
    setBackupError(null)
    setBackupStatus(null)
    try {
      const parsed = parseBackupPayload(await file.text())
      if (!parsed.ok) {
        setBackupError(parsed.error)
        return
      }
      const result = await getMatchService().importMatches(
        parsed.value.matches,
        importMode,
      )
      let scriptResult:
        | { addedCount: number; overwrittenCount: number; skippedCount: number }
        | undefined
      if (parsed.value.customScripts && parsed.value.customScripts.length > 0) {
        scriptResult = await getCustomScriptService().importBackupScripts(
          parsed.value.customScripts,
          importMode,
        )
      }
      if (parsed.value.officialScriptRoleActions) {
        getCustomScriptService().importOfficialRoleQuickActions(
          parsed.value.officialScriptRoleActions,
          importMode,
        )
      }
      let awardResult:
        | { addedCount: number; overwrittenCount: number; skippedCount: number }
        | undefined
      if (parsed.value.customAwards && parsed.value.customAwards.length > 0) {
        awardResult = importBackupAwards(parsed.value.customAwards, importMode)
      }
      let aliasAdded = 0
      if (mergePrefs) {
        if (parsed.value.playerAliases) {
          const merged = sanitizeAliasMap({
            ...loadPlayerAliases(),
            ...parsed.value.playerAliases,
          })
          savePlayerAliases(merged)
          aliasAdded = Object.keys(parsed.value.playerAliases).length
        }
        if (parsed.value.appSettings) {
          const patch = buildImportedSettingsPatch(parsed.value.appSettings)
          if (Object.keys(patch).length > 0) updateSettings(patch)
        }
      }
      await refreshCounts()
      const parts = [
        t('settings:backup.importAdded', { count: result.addedCount }),
        t('settings:backup.importOverwritten', {
          count: result.overwrittenCount,
        }),
        t('settings:backup.importSkipped', { count: result.skippedCount }),
      ]
      if (scriptResult) {
        parts.push(
          t('settings:backup.importScripts', {
            added: scriptResult.addedCount,
            overwritten: scriptResult.overwrittenCount,
          }),
        )
      }
      if (awardResult) {
        parts.push(
          t('settings:backup.importAwards', {
            added: awardResult.addedCount,
            overwritten: awardResult.overwrittenCount,
          }),
        )
      }
      if (mergePrefs && aliasAdded > 0) {
        parts.push(t('settings:backup.importAliases', { count: aliasAdded }))
      }
      setBackupStatus(
        t('settings:backup.importDone', {
          parts: parts.join(locale === 'en' ? ', ' : '，'),
        }),
      )
    } catch (err) {
      setBackupError(
        err instanceof Error ? err.message : t('settings:backup.importFailed'),
      )
    } finally {
      setBackupBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-3.5 sm:gap-5">
      <header className="flex flex-col justify-between gap-2 pt-0.5 sm:flex-row sm:items-end sm:gap-3 sm:pt-1">
        <div className="min-w-0">
          <h2 className="heading-page">{t('settings:title')}</h2>
        </div>

        <Link
          to="/"
          onClick={(e) => pageTransition(e, '/')}
          className="btn-secondary hidden min-h-9 shrink-0 px-3.5 py-1.5 text-xs sm:inline-flex"
        >
          {t('common:nav.back')}
        </Link>
      </header>

      <DraftingRuleDivider />

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[230px_minmax(0,1fr)] xl:gap-6">
        <SettingsNavRail
          activeSection={activeSection}
          onSelectSection={(id) => {
            setCapturingActionId(null)
            setActiveSection(id)
          }}
          shortcutConflictCount={shortcutConflicts.length}
          hasCustomSeatingDefaults={hasCustomNewMatchDefaults(settings)}
          customScriptCount={customScripts.length}
          customAwardCount={customAwards.length}
          awardsLocked={gate.locked}
          motionOn={motionOn}
          onResetAll={() => {
            setCapturingActionId(null)
            resetSettings()
          }}
        />

        <div className="relative min-w-0 overflow-x-clip">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div
              key={activeSection}
              role="tabpanel"
              aria-labelledby={`settings-nav-${activeSection}`}
              initial={motionOn ? { opacity: 0, y: 6 } : false}
              animate={{ opacity: 1, y: 0 }}
              exit={
                motionOn
                  ? {
                      opacity: 0,
                      y: -4,
                      pointerEvents: 'none',
                      transition: motionExitTransition(motionOn, 0.13),
                    }
                  : { opacity: 0, pointerEvents: 'none' }
              }
              transition={motionTransition(motionOn, 0.18)}
              className="min-w-0"
            >
          <ActiveSettingsSectionBody
            activeSection={activeSection}
            settings={settings}
            effectiveMotionLevel={effectiveMotionLevel}
            prefersReducedMotion={prefersReducedMotion}
            isMac={isMac}
            shortcutConflicts={shortcutConflicts}
            conflictedActionIds={conflictedActionIds}
            capturingActionId={capturingActionId}
            customScripts={customScripts}
            customAwards={customAwards}
            awardsLocked={gate.locked}
            officialRoleActions={officialRoleActions}
            matchCount={matchCount}
            aliasCount={aliasCount}
            backupBusy={backupBusy}
            importMode={importMode}
            mergePrefs={mergePrefs}
            backupStatus={backupStatus}
            backupError={backupError}
            onUpdate={updateSettings}
            onReset={() => resetSettings()}
            onSetCapturing={setCapturingActionId}
            onImportCustomScriptJson={importCustomScriptJson}
            onTogglePinScript={async (id) => {
              await togglePinCustomScript(id)
            }}
            onRenameScript={async (id, nextName) => {
              await renameCustomScript(id, nextName)
            }}
            onUpdateScriptMetadata={async (id, patch) => {
              await updateScriptMetadata(id, patch)
            }}
            onSetPrimaryScriptVersion={async (id) => {
              await setPrimaryCustomVersion(id)
            }}
            onUpdateCustomRoleActions={async (scriptId, roleId, actions) => {
              await updateCustomRoleQuickActions(scriptId, roleId, actions)
            }}
            onUpdateOfficialRoleActions={(editionId, roleId, actions) => {
              updateOfficialRoleQuickActions(editionId, roleId, actions)
            }}
            onImportCustomRoleActionsMap={async (scriptId, incoming, mode) => {
              await importCustomRoleQuickActionsMap(scriptId, incoming, mode)
            }}
            onImportOfficialRoleActionsMap={(editionId, incoming, mode) => {
              importOfficialRoleQuickActionsMap(editionId, incoming, mode)
            }}
            onDeleteScript={async (id) => {
              await deleteCustomScript(id)
            }}
            onCreateAward={createCustomAward}
            onUpdateAward={updateCustomAward}
            onDeleteAward={deleteCustomAward}
            onMoveAward={moveCustomAward}
            onExportBackup={() => void handleExportBackup()}
            onImportModeChange={setImportMode}
            onMergePrefsChange={setMergePrefs}
            onImportFile={(file) => void handleImportFile(file)}
          />
          <div className="mt-3 flex justify-end xl:hidden">
            <button
              type="button"
              data-testid="mobile-settings-reset-all"
              onClick={() => {
                setCapturingActionId(null)
                resetSettings()
              }}
              className="btn-ghost min-h-9 border border-[var(--line)]/85 px-3 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              {t('settings:rail.resetAll')}
            </button>
          </div>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  )
}
