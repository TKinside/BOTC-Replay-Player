import { getCurrentLocale, type AppLocale } from '@/i18n'

export type PlayerNameTemplate = 'x-hao-player' | 'x-hao' | 'player-x' | 'custom'

export interface PlayerNameFormatConfig {
  template: PlayerNameTemplate
  prefix?: string
  suffix?: string
}

export const DEFAULT_PLAYER_NAME_FORMAT: PlayerNameFormatConfig = {
  template: 'x-hao-player',
  prefix: '',
  suffix: '',
}

export const MAX_QUICK_ADD_BATCH = 20
export const MAX_PLAYER_NAME_AFFIX_LENGTH = 12

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function normalizePlayerNameAffix(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return raw.trim().slice(0, MAX_PLAYER_NAME_AFFIX_LENGTH)
}

export function resolvePlayerNameAffixes(
  config?: PlayerNameFormatConfig,
  locale?: AppLocale,
): { prefix: string; suffix: string } {
  const lng = locale ?? getCurrentLocale()
  const template = config?.template ?? 'x-hao-player'
  if (template === 'custom') {
    const prefix = normalizePlayerNameAffix(config?.prefix)
    const suffix = normalizePlayerNameAffix(config?.suffix)
    if (prefix || suffix) return { prefix, suffix }
  }
  if (lng === 'en') {
    if (template === 'x-hao') return { prefix: '#', suffix: '' }
    if (template === 'player-x') return { prefix: 'Seat ', suffix: '' }
    return { prefix: 'Player ', suffix: '' }
  }
  if (template === 'x-hao') return { prefix: '', suffix: '号' }
  if (template === 'player-x') return { prefix: '玩家', suffix: '' }
  return { prefix: '', suffix: '号玩家' }
}

/** Format a 1-based seat index using the configured player naming template. */
export function formatNumberedPlayerName(
  index: number,
  config?: PlayerNameFormatConfig,
  locale?: AppLocale,
): string {
  const { prefix, suffix } = resolvePlayerNameAffixes(config, locale)
  return `${prefix}${index}${suffix}`
}

/** Generate sample names (1..count) for live settings preview. */
export function previewPlayerNames(
  config?: PlayerNameFormatConfig,
  count = 3,
  locale?: AppLocale,
): string[] {
  const safeCount = Math.max(0, Math.min(MAX_QUICK_ADD_BATCH, Math.floor(count)))
  return Array.from({ length: safeCount }, (_, i) =>
    formatNumberedPlayerName(i + 1, config, locale),
  )
}

/** Human-readable compact pattern label (e.g. X号玩家 / Player X / Seat X). */
export function describePlayerNameFormat(
  config?: PlayerNameFormatConfig,
  locale?: AppLocale,
): string {
  const { prefix, suffix } = resolvePlayerNameAffixes(config, locale)
  return `${prefix}X${suffix}`
}

/**
 * Generate default numbered player names starting after the highest existing
 * seat count or numbered player index under the active template (never colliding).
 */
export function generateNumberedPlayerNames(
  existingNames: readonly string[],
  count: number,
  config?: PlayerNameFormatConfig,
  locale?: AppLocale,
): string[] {
  const safeCount = Math.min(
    MAX_QUICK_ADD_BATCH,
    Math.max(0, Math.floor(Number.isFinite(count) ? count : 0)),
  )
  if (safeCount === 0) return []

  const { prefix, suffix } = resolvePlayerNameAffixes(config, locale)
  const activeRe = new RegExp(
    `^${escapeRegExp(prefix)}(\\d+)${escapeRegExp(suffix)}$`,
  )
  const legacyRe = /^(?:(\d+)号玩家|(?:Player|Seat)\s+(\d+)|#(\d+))$/i

  const used = new Set(existingNames.map((n) => n.trim()).filter(Boolean))
  let maxNumber = existingNames.length
  for (const name of used) {
    const m = activeRe.exec(name) ?? legacyRe.exec(name)
    const matchedDigits = m?.[1] ?? m?.[2] ?? m?.[3]
    if (matchedDigits) {
      const n = Number.parseInt(matchedDigits, 10)
      if (Number.isFinite(n) && n > maxNumber) {
        maxNumber = n
      }
    }
  }

  const out: string[] = []
  let nextIndex = maxNumber + 1
  while (out.length < safeCount) {
    const candidate = `${prefix}${nextIndex}${suffix}`
    nextIndex += 1
    if (used.has(candidate)) continue
    used.add(candidate)
    out.push(candidate)
  }
  return out
}

export function nextNumberedPlayerName(
  existingNames: readonly string[],
  config?: PlayerNameFormatConfig,
  locale?: AppLocale,
): string {
  return (
    generateNumberedPlayerNames(existingNames, 1, config, locale)[0] ??
    formatNumberedPlayerName(1, config, locale)
  )
}
