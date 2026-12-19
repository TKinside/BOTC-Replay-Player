import type {
  CustomAwardDef,
  Match,
  SavedCustomScript,
  ScriptCustomRoleActionsMap,
} from '@/domain'
import { sanitizeCustomAwardDefs } from './customAwards'
import {
  sanitizeOfficialQuickActionsStore,
  sanitizeScriptCustomRoleActionsMap,
} from './customRoleQuickActions'
import {
  normalizeScriptVersion,
  resolveScriptVersion,
} from './scriptVersioning'
import {
  normalizeDeathMarkerStyle,
  normalizeExportScale,
  normalizeExportTheme,
  normalizeExportWidth,
  normalizeLogDensity,
  normalizeStorytellerName,
  normalizeWatermarkMode,
  normalizeWatermarkText,
  type DeathMarkerStyle,
  type ExportScale,
  type ExportTheme,
  type ExportWidth,
  type LogDensity,
  type WatermarkMode,
} from './exportStyle'

export const BACKUP_FORMAT = 'botc-replay-backup'
export const BACKUP_VERSION = 1

export interface BackupAppSettings {
  autoCommitRecordOnClose?: boolean
  nightGuidedAutoAdvance?: boolean
  lastNominateVoterMode?: 'none' | 'show' | 'stats-only'
  enableQuickPickDigits?: boolean
  shortcuts?: Record<string, string>
  motionLevel?: 'immersive' | 'narrative' | 'off'
  openingAnimationEnabled?: boolean
  defaultSeatCount?: number
  defaultPlayerNameTemplate?: 'x-hao-player' | 'x-hao' | 'player-x' | 'custom'
  defaultPlayerNamePrefix?: string
  defaultPlayerNameSuffix?: string
  initialPhaseMode?: 'setup-only' | 'setup-and-night1' | 'night1-only'
  exportWidth?: ExportWidth
  exportScale?: ExportScale
  exportTheme?: ExportTheme
  watermarkMode?: WatermarkMode
  watermarkText?: string
  storytellerName?: string
  showScriptAuthor?: boolean
  showDemonBluffs?: boolean
  logDensity?: LogDensity
  showPhaseEnLabel?: boolean
  showInlineRoleIcons?: boolean
  showPlayerStatusTags?: boolean
  deathMarkerStyle?: DeathMarkerStyle
}

export interface BotcBackupPayload {
  format: typeof BACKUP_FORMAT
  version: typeof BACKUP_VERSION
  exportedAt: string
  matches: Match[]
  playerAliases?: Record<string, string>
  appSettings?: BackupAppSettings
  customScripts?: SavedCustomScript[]
  officialScriptRoleActions?: Record<string, ScriptCustomRoleActionsMap>
  customAwards?: CustomAwardDef[]
}

export type MatchImportConflictMode = 'skip' | 'overwrite'

export interface MatchImportPlan {
  toSave: Match[]
  addedCount: number
  overwrittenCount: number
  skippedCount: number
}

export type BackupParseResult =
  | { ok: true; value: BotcBackupPayload }
  | { ok: false; error: string }

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isValidMatchShape(raw: unknown): raw is Match {
  if (!isPlainObject(raw)) return false
  if (typeof raw.id !== 'string' || raw.id.trim().length === 0) return false
  if (raw.title !== undefined && typeof raw.title !== 'string') return false
  if (typeof raw.createdAt !== 'string' || typeof raw.updatedAt !== 'string') {
    return false
  }
  if (!isPlainObject(raw.script) || !Array.isArray(raw.script.roles)) {
    return false
  }
  if (
    !Array.isArray(raw.players) ||
    !Array.isArray(raw.phases) ||
    !Array.isArray(raw.events)
  ) {
    return false
  }
  return true
}

function isValidSavedCustomScriptShape(raw: unknown): raw is SavedCustomScript {
  if (!isPlainObject(raw)) return false
  if (typeof raw.id !== 'string' || raw.id.trim().length === 0) return false
  if (typeof raw.name !== 'string' || raw.name.trim().length === 0) return false
  if (typeof raw.createdAt !== 'string' || typeof raw.updatedAt !== 'string') {
    return false
  }
  if (!isPlainObject(raw.snapshot) || !Array.isArray(raw.snapshot.roles)) {
    return false
  }
  return true
}

function deduplicateMatchesById(matches: readonly Match[]): Match[] {
  const byId = new Map<string, Match>()
  for (const m of matches) {
    const existing = byId.get(m.id)
    if (!existing) {
      byId.set(m.id, m)
      continue
    }
    const existingMs = Date.parse(existing.updatedAt)
    const nextMs = Date.parse(m.updatedAt)
    if (!Number.isFinite(existingMs) || (Number.isFinite(nextMs) && nextMs >= existingMs)) {
      byId.set(m.id, m)
    }
  }
  return Array.from(byId.values())
}

function sanitizeBackupAppSettings(raw: unknown): BackupAppSettings | undefined {
  if (!isPlainObject(raw)) return undefined
  const out: BackupAppSettings = {}
  if (typeof raw.autoCommitRecordOnClose === 'boolean') {
    out.autoCommitRecordOnClose = raw.autoCommitRecordOnClose
  }
  if (typeof raw.nightGuidedAutoAdvance === 'boolean') {
    out.nightGuidedAutoAdvance = raw.nightGuidedAutoAdvance
  }
  if (
    raw.lastNominateVoterMode === 'none' ||
    raw.lastNominateVoterMode === 'show' ||
    raw.lastNominateVoterMode === 'stats-only'
  ) {
    out.lastNominateVoterMode = raw.lastNominateVoterMode
  }
  if (typeof raw.enableQuickPickDigits === 'boolean') {
    out.enableQuickPickDigits = raw.enableQuickPickDigits
  }
  if (
    raw.motionLevel === 'immersive' ||
    raw.motionLevel === 'narrative' ||
    raw.motionLevel === 'off'
  ) {
    out.motionLevel = raw.motionLevel
  }
  if (typeof raw.openingAnimationEnabled === 'boolean') {
    out.openingAnimationEnabled = raw.openingAnimationEnabled
  }
  if (typeof raw.defaultSeatCount === 'number' && Number.isFinite(raw.defaultSeatCount)) {
    out.defaultSeatCount = Math.min(
      20,
      Math.max(0, Math.floor(raw.defaultSeatCount)),
    )
  }
  if (
    raw.defaultPlayerNameTemplate === 'x-hao-player' ||
    raw.defaultPlayerNameTemplate === 'x-hao' ||
    raw.defaultPlayerNameTemplate === 'player-x' ||
    raw.defaultPlayerNameTemplate === 'custom'
  ) {
    out.defaultPlayerNameTemplate = raw.defaultPlayerNameTemplate
  }
  if (typeof raw.defaultPlayerNamePrefix === 'string') {
    out.defaultPlayerNamePrefix = raw.defaultPlayerNamePrefix.trim().slice(0, 12)
  }
  if (typeof raw.defaultPlayerNameSuffix === 'string') {
    out.defaultPlayerNameSuffix = raw.defaultPlayerNameSuffix.trim().slice(0, 12)
  }
  if (
    raw.initialPhaseMode === 'setup-only' ||
    raw.initialPhaseMode === 'setup-and-night1' ||
    raw.initialPhaseMode === 'night1-only'
  ) {
    out.initialPhaseMode = raw.initialPhaseMode
  }
  if (raw.exportWidth === 640 || raw.exportWidth === 720 || raw.exportWidth === 960) {
    out.exportWidth = normalizeExportWidth(raw.exportWidth)
  }
  if (raw.exportScale === 1 || raw.exportScale === 2 || raw.exportScale === 3) {
    out.exportScale = normalizeExportScale(raw.exportScale)
  }
  if (raw.exportTheme === 'classic' || raw.exportTheme === 'parchment') {
    out.exportTheme = normalizeExportTheme(raw.exportTheme)
  }
  if (
    raw.watermarkMode === 'none' ||
    raw.watermarkMode === 'footer' ||
    raw.watermarkMode === 'tiled' ||
    raw.watermarkMode === 'both'
  ) {
    out.watermarkMode = normalizeWatermarkMode(raw.watermarkMode)
  }
  if (typeof raw.watermarkText === 'string') {
    out.watermarkText = normalizeWatermarkText(raw.watermarkText)
  }
  if (typeof raw.storytellerName === 'string') {
    out.storytellerName = normalizeStorytellerName(raw.storytellerName)
  }
  if (typeof raw.showScriptAuthor === 'boolean') {
    out.showScriptAuthor = raw.showScriptAuthor
  }
  if (typeof raw.showDemonBluffs === 'boolean') {
    out.showDemonBluffs = raw.showDemonBluffs
  }
  if (
    raw.logDensity === 'compact' ||
    raw.logDensity === 'standard' ||
    raw.logDensity === 'relaxed'
  ) {
    out.logDensity = normalizeLogDensity(raw.logDensity)
  }
  if (typeof raw.showPhaseEnLabel === 'boolean') {
    out.showPhaseEnLabel = raw.showPhaseEnLabel
  }
  if (typeof raw.showInlineRoleIcons === 'boolean') {
    out.showInlineRoleIcons = raw.showInlineRoleIcons
  }
  if (typeof raw.showPlayerStatusTags === 'boolean') {
    out.showPlayerStatusTags = raw.showPlayerStatusTags
  }
  if (
    raw.deathMarkerStyle === 'shroud-and-strike' ||
    raw.deathMarkerStyle === 'strike-only' ||
    raw.deathMarkerStyle === 'none'
  ) {
    out.deathMarkerStyle = normalizeDeathMarkerStyle(raw.deathMarkerStyle)
  }
  if (isPlainObject(raw.shortcuts)) {
    const cleanShortcuts: Record<string, string> = {}
    for (const [k, v] of Object.entries(raw.shortcuts)) {
      if (typeof v === 'string' && k.trim()) {
        cleanShortcuts[k] = v
      }
    }
    if (Object.keys(cleanShortcuts).length > 0) {
      out.shortcuts = cleanShortcuts
    }
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/** Build a canonical local backup payload containing matches, aliases, and app preferences. */
export function buildBackupPayload(input: {
  matches: readonly Match[]
  playerAliases?: Readonly<Record<string, string>>
  appSettings?: BackupAppSettings
  customScripts?: readonly SavedCustomScript[]
  officialScriptRoleActions?: Readonly<Record<string, ScriptCustomRoleActionsMap>>
  customAwards?: readonly CustomAwardDef[]
  exportedAt?: string
}): BotcBackupPayload {
  const aliasEntries = input.playerAliases
    ? Object.entries(input.playerAliases).filter(
        ([k, v]) => typeof k === 'string' && typeof v === 'string' && k.trim() && v.trim(),
      )
    : []

  const payload: BotcBackupPayload = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: input.exportedAt ?? new Date().toISOString(),
    matches: [...input.matches],
  }
  if (aliasEntries.length > 0) {
    payload.playerAliases = Object.fromEntries(aliasEntries)
  }
  const cleanSettings = sanitizeBackupAppSettings(input.appSettings)
  if (cleanSettings) {
    payload.appSettings = cleanSettings
  }
  if (input.customScripts && input.customScripts.length > 0) {
    payload.customScripts = [...input.customScripts]
  }
  if (input.officialScriptRoleActions) {
    const cleanOfficial = sanitizeOfficialQuickActionsStore(
      input.officialScriptRoleActions,
    )
    if (Object.keys(cleanOfficial).length > 0) {
      payload.officialScriptRoleActions = cleanOfficial
    }
  }
  if (input.customAwards && input.customAwards.length > 0) {
    const cleanAwards = sanitizeCustomAwardDefs(input.customAwards)
    if (cleanAwards.length > 0) {
      payload.customAwards = cleanAwards
    }
  }
  return payload
}

export function serializeBackupPayload(payload: BotcBackupPayload): string {
  return JSON.stringify(payload, null, 2)
}

export function formatBackupFilename(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const y = now.getFullYear()
  const m = pad(now.getMonth() + 1)
  const d = pad(now.getDate())
  return `botc-replay-backup-${y}-${m}-${d}.json`
}

/** Parse and structurally validate an imported JSON backup text. */
export function parseBackupPayload(rawText: string): BackupParseResult {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { ok: false, error: '备份文件内容为空' }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    return { ok: false, error: '备份文件不是有效的 JSON 格式' }
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, error: '备份文件根节点必须是 JSON 对象' }
  }

  if (parsed.format !== BACKUP_FORMAT) {
    return {
      ok: false,
      error: '无法识别的备份文件格式（请使用本应用导出的备份 JSON）',
    }
  }

  if (parsed.version !== BACKUP_VERSION) {
    return {
      ok: false,
      error: `不支持的备份版本: ${String(parsed.version ?? '未知')}`,
    }
  }

  if (!Array.isArray(parsed.matches)) {
    return { ok: false, error: '备份文件缺少有效的对局列表（matches）' }
  }

  const validMatches: Match[] = []
  for (let i = 0; i < parsed.matches.length; i += 1) {
    const item = parsed.matches[i]
    if (!isValidMatchShape(item)) {
      return {
        ok: false,
        error: `第 ${i + 1} 条对局数据结构无效，已中止导入`,
      }
    }
    validMatches.push(item)
  }

  const deduplicated = deduplicateMatchesById(validMatches)

  let playerAliases: Record<string, string> | undefined
  if (isPlainObject(parsed.playerAliases)) {
    const cleaned: Record<string, string> = {}
    for (const [k, v] of Object.entries(parsed.playerAliases)) {
      if (typeof v === 'string' && k.trim() && v.trim()) {
        cleaned[k] = v
      }
    }
    if (Object.keys(cleaned).length > 0) {
      playerAliases = cleaned
    }
  }

  const appSettings = sanitizeBackupAppSettings(parsed.appSettings)

  let customScripts: SavedCustomScript[] | undefined
  if (Array.isArray(parsed.customScripts)) {
    const cleaned = parsed.customScripts
      .filter(isValidSavedCustomScriptShape)
      .map((item) => {
        const cleanActions = sanitizeScriptCustomRoleActionsMap(
          item.customRoleActions,
        )
        const cleanVersion =
          normalizeScriptVersion(item.version) ??
          resolveScriptVersion(item.snapshot)
        const nextSnapshot = cleanVersion
          ? { ...item.snapshot, version: cleanVersion }
          : { ...item.snapshot }
        if (!cleanVersion) delete nextSnapshot.version
        const nextItem: SavedCustomScript = {
          ...item,
          snapshot: nextSnapshot,
        }
        if (cleanVersion) nextItem.version = cleanVersion
        else delete nextItem.version
        if (typeof item.contentHash === 'string' && item.contentHash.trim()) {
          nextItem.contentHash = item.contentHash.trim()
        } else {
          delete nextItem.contentHash
        }
        if (cleanActions) {
          nextItem.customRoleActions = cleanActions
        } else {
          delete nextItem.customRoleActions
        }
        return nextItem
      })
    if (cleaned.length > 0) {
      customScripts = cleaned
    }
  }

  const officialScriptRoleActionsRaw = parsed.officialScriptRoleActions
    ? sanitizeOfficialQuickActionsStore(parsed.officialScriptRoleActions)
    : undefined
  const officialScriptRoleActions =
    officialScriptRoleActionsRaw &&
    Object.keys(officialScriptRoleActionsRaw).length > 0
      ? officialScriptRoleActionsRaw
      : undefined

  const cleanCustomAwards = sanitizeCustomAwardDefs(parsed.customAwards)
  const customAwards = cleanCustomAwards.length > 0 ? cleanCustomAwards : undefined

  const exportedAt =
    typeof parsed.exportedAt === 'string' && parsed.exportedAt.trim()
      ? parsed.exportedAt
      : new Date().toISOString()

  return {
    ok: true,
    value: {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt,
      matches: deduplicated,
      ...(playerAliases ? { playerAliases } : {}),
      ...(appSettings ? { appSettings } : {}),
      ...(customScripts ? { customScripts } : {}),
      ...(officialScriptRoleActions ? { officialScriptRoleActions } : {}),
      ...(customAwards ? { customAwards } : {}),
    },
  }
}

/** Plan which incoming matches to persist or skip according to conflict mode. */
export function planMatchImport(
  existingMatches: readonly Match[],
  incomingMatches: readonly Match[],
  mode: MatchImportConflictMode,
): MatchImportPlan {
  const existingIds = new Set(existingMatches.map((m) => m.id))
  const deduplicatedIncoming = deduplicateMatchesById(incomingMatches)

  const toSave: Match[] = []
  let addedCount = 0
  let overwrittenCount = 0
  let skippedCount = 0

  for (const match of deduplicatedIncoming) {
    if (!existingIds.has(match.id)) {
      addedCount += 1
      toSave.push(match)
    } else if (mode === 'overwrite') {
      overwrittenCount += 1
      toSave.push(match)
    } else {
      skippedCount += 1
    }
  }

  return {
    toSave,
    addedCount,
    overwrittenCount,
    skippedCount,
  }
}
