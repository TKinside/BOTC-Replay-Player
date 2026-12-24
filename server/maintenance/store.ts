import type { DatabaseSync } from 'node:sqlite'

export const MAINTENANCE_SETTING_KEY = 'maintenance_mode'
export const MAX_MAINTENANCE_MESSAGE_LENGTH = 200
export const MAX_MAINTENANCE_DURATION_MS = 30 * 24 * 60 * 60 * 1000

export interface MaintenanceState {
  enabled: boolean
  message: string
  expectedEndAt: string | null
  startedAt: string | null
  updatedAt: string | null
}

export interface MaintenanceUpdateInput {
  enabled: boolean
  message: string
  expectedEndAt: string | null
}

export type ValidateMaintenanceResult =
  | { ok: true; value: MaintenanceUpdateInput }
  | { ok: false; error: string }

export const DEFAULT_MAINTENANCE_STATE: MaintenanceState = {
  enabled: false,
  message: '',
  expectedEndAt: null,
  startedAt: null,
  updatedAt: null,
}

export function validateMaintenanceInput(
  raw: unknown,
  nowMs: number = Date.now(),
): ValidateMaintenanceResult {
  if (typeof raw !== 'object' || raw === null) {
    return { ok: false, error: '请求体格式无效' }
  }
  const obj = raw as Record<string, unknown>
  if (typeof obj.enabled !== 'boolean') {
    return { ok: false, error: 'enabled 必须为布尔值' }
  }

  let message = ''
  if (obj.message !== undefined && obj.message !== null) {
    if (typeof obj.message !== 'string') {
      return { ok: false, error: '维护说明必须为文本' }
    }
    message = obj.message.trim()
    if (message.length > MAX_MAINTENANCE_MESSAGE_LENGTH) {
      return {
        ok: false,
        error: `维护说明不能超过 ${MAX_MAINTENANCE_MESSAGE_LENGTH} 个字符`,
      }
    }
  }

  let expectedEndAt: string | null = null
  if (
    obj.expectedEndAt !== undefined &&
    obj.expectedEndAt !== null &&
    obj.expectedEndAt !== ''
  ) {
    if (typeof obj.expectedEndAt !== 'string') {
      return { ok: false, error: '预计恢复时间格式无效' }
    }
    const parsedMs = Date.parse(obj.expectedEndAt)
    if (!Number.isFinite(parsedMs)) {
      return { ok: false, error: '预计恢复时间无法解析' }
    }
    if (parsedMs > nowMs + MAX_MAINTENANCE_DURATION_MS) {
      return { ok: false, error: '预计恢复时间不能超过 30 天后' }
    }
    expectedEndAt = new Date(parsedMs).toISOString()
  }

  return {
    ok: true,
    value: {
      enabled: obj.enabled,
      message,
      expectedEndAt,
    },
  }
}

export interface MaintenanceStore {
  get: () => MaintenanceState
  set: (input: MaintenanceUpdateInput, nowIso?: string) => MaintenanceState
}

function parseStoredState(
  valueJson: string,
  updatedAt: string | null,
): MaintenanceState {
  try {
    const parsed = JSON.parse(valueJson) as Partial<MaintenanceState> | null
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_MAINTENANCE_STATE }
    }
    const enabled = parsed.enabled === true
    const message =
      typeof parsed.message === 'string'
        ? parsed.message.slice(0, MAX_MAINTENANCE_MESSAGE_LENGTH)
        : ''
    const expectedEndAt =
      typeof parsed.expectedEndAt === 'string' &&
      Number.isFinite(Date.parse(parsed.expectedEndAt))
        ? new Date(Date.parse(parsed.expectedEndAt)).toISOString()
        : null
    const startedAt =
      enabled &&
      typeof parsed.startedAt === 'string' &&
      Number.isFinite(Date.parse(parsed.startedAt))
        ? new Date(Date.parse(parsed.startedAt)).toISOString()
        : null
    return {
      enabled,
      message,
      expectedEndAt,
      startedAt,
      updatedAt:
        typeof parsed.updatedAt === 'string' ? parsed.updatedAt : updatedAt,
    }
  } catch {
    return { ...DEFAULT_MAINTENANCE_STATE }
  }
}

/** Persistent SQLite store for manual maintenance mode with an in-memory read cache. */
export function createMaintenanceStore(db: DatabaseSync): MaintenanceStore {
  const getSettingStmt = db.prepare(
    'SELECT value_json, updated_at FROM site_settings WHERE key = ?',
  )
  const upsertSettingStmt = db.prepare(`
    INSERT INTO site_settings (key, value_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value_json = excluded.value_json,
      updated_at = excluded.updated_at
  `)

  let cached: MaintenanceState | null = null

  const readFromDb = (): MaintenanceState => {
    const row = getSettingStmt.get(MAINTENANCE_SETTING_KEY) as
      | { value_json: string; updated_at: string }
      | undefined
    if (!row) return { ...DEFAULT_MAINTENANCE_STATE }
    return parseStoredState(row.value_json, row.updated_at)
  }

  return {
    get() {
      if (cached === null) {
        cached = readFromDb()
      }
      return { ...cached }
    },

    set(input, nowIso = new Date().toISOString()) {
      const current = cached ?? readFromDb()
      const startedAt = input.enabled
        ? current.enabled && current.startedAt
          ? current.startedAt
          : nowIso
        : null
      const next: MaintenanceState = {
        enabled: input.enabled,
        message: input.message,
        expectedEndAt: input.expectedEndAt,
        startedAt,
        updatedAt: nowIso,
      }
      upsertSettingStmt.run(
        MAINTENANCE_SETTING_KEY,
        JSON.stringify(next),
        nowIso,
      )
      cached = next
      return { ...next }
    },
  }
}
