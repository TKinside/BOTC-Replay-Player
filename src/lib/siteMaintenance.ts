import type { SiteMaintenanceState } from './accountContent'

export const MAINTENANCE_ACK_STORAGE_KEY = 'botc:maintenance-ack:v1'

export function parseSiteMaintenance(raw: unknown): SiteMaintenanceState | null {
  if (typeof raw !== 'object' || raw === null) return null
  const obj = raw as Partial<SiteMaintenanceState>
  if (typeof obj.startedAt !== 'string' || !obj.startedAt.trim()) return null
  const expectedEndAt =
    typeof obj.expectedEndAt === 'string' &&
    Number.isFinite(Date.parse(obj.expectedEndAt))
      ? obj.expectedEndAt
      : null
  return {
    mode: obj.mode === 'full' ? 'full' : 'cloud',
    message: typeof obj.message === 'string' ? obj.message.trim() : '',
    expectedEndAt,
    startedAt: obj.startedAt,
    bypass: obj.bypass === true,
  }
}

export function isMaintenanceBlocking(
  maintenance: SiteMaintenanceState | null | undefined,
): boolean {
  return Boolean(maintenance && !maintenance.bypass)
}

export function isFullSiteShutdown(
  maintenance: SiteMaintenanceState | null | undefined,
): boolean {
  return Boolean(
    maintenance && maintenance.mode === 'full' && !maintenance.bypass,
  )
}

export function isMaintenanceOverdue(
  maintenance: SiteMaintenanceState | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!maintenance?.expectedEndAt) return false
  const targetMs = Date.parse(maintenance.expectedEndAt)
  if (!Number.isFinite(targetMs)) return false
  return nowMs > targetMs
}

export function shouldShowMaintenanceNotice(
  maintenance: SiteMaintenanceState | null | undefined,
  ackStartedAt: string | null | undefined,
): boolean {
  if (!isMaintenanceBlocking(maintenance) || !maintenance) return false
  return ackStartedAt !== maintenance.startedAt
}

export function readMaintenanceAck(): string | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem(MAINTENANCE_ACK_STORAGE_KEY)
  } catch {
    return null
  }
}

export function writeMaintenanceAck(startedAt: string): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(MAINTENANCE_ACK_STORAGE_KEY, startedAt)
  } catch {
    // Ignore storage quota or private mode errors cleanly
  }
}

/** Format ETA as `HH:mm` on the same local day, or localized month/day + time otherwise. */
export function formatMaintenanceEta(
  iso: string | null | undefined,
  locale: string,
  nowMs: number = Date.now(),
): string | null {
  if (!iso) return null
  const targetMs = Date.parse(iso)
  if (!Number.isFinite(targetMs)) return null
  const target = new Date(targetMs)
  const now = new Date(nowMs)
  const sameDay =
    target.getFullYear() === now.getFullYear() &&
    target.getMonth() === now.getMonth() &&
    target.getDate() === now.getDate()
  const langTag = locale.toLowerCase().startsWith('en') ? 'en-US' : 'zh-CN'
  if (sameDay) {
    return new Intl.DateTimeFormat(langTag, {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(target)
  }
  return new Intl.DateTimeFormat(langTag, {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(target)
}
