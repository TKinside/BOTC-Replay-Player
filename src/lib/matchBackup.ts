import type { Match } from '@/domain'

export const BACKUP_FORMAT = 'botc-replay-backup'
export const BACKUP_VERSION = 1

export interface BackupAppSettings {
  autoCommitRecordOnClose?: boolean
}

export interface BotcBackupPayload {
  format: typeof BACKUP_FORMAT
  version: typeof BACKUP_VERSION
  exportedAt: string
  matches: Match[]
  playerAliases?: Record<string, string>
  appSettings?: BackupAppSettings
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
  if (typeof raw.title !== 'string') return false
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

/** Build a canonical local backup payload containing matches, aliases, and app preferences. */
export function buildBackupPayload(input: {
  matches: readonly Match[]
  playerAliases?: Readonly<Record<string, string>>
  appSettings?: BackupAppSettings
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
  if (
    input.appSettings &&
    typeof input.appSettings.autoCommitRecordOnClose === 'boolean'
  ) {
    payload.appSettings = {
      autoCommitRecordOnClose: input.appSettings.autoCommitRecordOnClose,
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

  let appSettings: BackupAppSettings | undefined
  if (
    isPlainObject(parsed.appSettings) &&
    typeof parsed.appSettings.autoCommitRecordOnClose === 'boolean'
  ) {
    appSettings = {
      autoCommitRecordOnClose: parsed.appSettings.autoCommitRecordOnClose,
    }
  }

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
