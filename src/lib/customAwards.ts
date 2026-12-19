import type {
  AwardToneId,
  CustomAwardDef,
  MatchPlayerAwardEntry,
} from '@/domain'

export const AWARD_TONE_IDS: readonly AwardToneId[] = [
  'brass',
  'crimson',
  'crystal',
  'sage',
  'plum',
] as const

export const MAX_AWARD_NAME_LENGTH = 16
export const MAX_AWARD_DESC_LENGTH = 80
export const MAX_CUSTOM_AWARDS = 40

export interface AwardToneStyle {
  id: AwardToneId
  /** Deep mineral ink color readable on light parchment (`#F6F1E5`). */
  ink: string
  /** Muted border accent (concrete hex/rgba, safe for SVG/Canvas too). */
  border: string
  /** Subtle tint fill matching the restrained vellum palette. */
  bg: string
  /** Solid seal dot / progress bar color. */
  bar: string
}

/** Five restrained mineral seal tones aligned with the Storyteller's Vellum Grimoire theme. */
export const AWARD_TONE_PALETTE: Readonly<Record<AwardToneId, AwardToneStyle>> = {
  brass: {
    id: 'brass',
    ink: '#7A5D24',
    border: 'rgba(156, 122, 60, 0.55)',
    bg: 'rgba(156, 122, 60, 0.11)',
    bar: '#9C7A3C',
  },
  crimson: {
    id: 'crimson',
    ink: '#8E3B36',
    border: 'rgba(142, 59, 54, 0.52)',
    bg: 'rgba(142, 59, 54, 0.10)',
    bar: '#8E3B36',
  },
  crystal: {
    id: 'crystal',
    ink: '#2F4A60',
    border: 'rgba(53, 83, 107, 0.52)',
    bg: 'rgba(53, 83, 107, 0.10)',
    bar: '#35536B',
  },
  sage: {
    id: 'sage',
    ink: '#315C44',
    border: 'rgba(49, 92, 68, 0.50)',
    bg: 'rgba(49, 92, 68, 0.10)',
    bar: '#3A6B50',
  },
  plum: {
    id: 'plum',
    ink: '#5E4266',
    border: 'rgba(94, 66, 102, 0.50)',
    bg: 'rgba(94, 66, 102, 0.10)',
    bar: '#6A4C73',
  },
}

const VALID_TONE_SET = new Set<AwardToneId>(AWARD_TONE_IDS)

export function isAwardToneId(value: unknown): value is AwardToneId {
  return typeof value === 'string' && VALID_TONE_SET.has(value as AwardToneId)
}

export function normalizeAwardTone(value: unknown): AwardToneId {
  return isAwardToneId(value) ? value : 'brass'
}

export function normalizeAwardName(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return raw.replace(/\r?\n/g, ' ').trim().slice(0, MAX_AWARD_NAME_LENGTH)
}

export function normalizeAwardDescription(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const clean = raw.replace(/\r?\n/g, ' ').trim().slice(0, MAX_AWARD_DESC_LENGTH)
  return clean || undefined
}

/** Validate and normalize an arbitrary array into bounded `CustomAwardDef[]`. */
export function sanitizeCustomAwardDefs(raw: unknown): CustomAwardDef[] {
  if (!Array.isArray(raw)) return []
  const out: CustomAwardDef[] = []
  const seenIds = new Set<string>()
  const fallbackIso = '2026-01-01T00:00:00.000Z'

  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const rec = item as Record<string, unknown>
    const id = typeof rec.id === 'string' ? rec.id.trim() : ''
    const name = normalizeAwardName(rec.name)
    if (!id || !name || seenIds.has(id)) continue
    seenIds.add(id)
    const createdAt =
      typeof rec.createdAt === 'string' && rec.createdAt.trim()
        ? rec.createdAt.trim()
        : fallbackIso
    const updatedAt =
      typeof rec.updatedAt === 'string' && rec.updatedAt.trim()
        ? rec.updatedAt.trim()
        : createdAt
    const description = normalizeAwardDescription(rec.description)
    out.push({
      id,
      name,
      tone: normalizeAwardTone(rec.tone),
      ...(description ? { description } : {}),
      createdAt,
      updatedAt,
    })
    if (out.length >= MAX_CUSTOM_AWARDS) break
  }

  return out
}

export interface MergeAwardsResult {
  merged: CustomAwardDef[]
  addedCount: number
  overwrittenCount: number
  skippedCount: number
}

/** Merge incoming backup award definitions into existing ones under skip/overwrite conflict policy. */
export function mergeCustomAwardDefs(
  existing: readonly CustomAwardDef[],
  incoming: readonly CustomAwardDef[],
  mode: 'skip' | 'overwrite',
): MergeAwardsResult {
  const next = existing.map((item) => ({ ...item }))
  const indexById = new Map(next.map((item, idx) => [item.id, idx]))
  let addedCount = 0
  let overwrittenCount = 0
  let skippedCount = 0

  for (const rawItem of sanitizeCustomAwardDefs(incoming)) {
    const existingIdx = indexById.get(rawItem.id)
    if (existingIdx === undefined) {
      if (next.length >= MAX_CUSTOM_AWARDS) {
        skippedCount += 1
        continue
      }
      indexById.set(rawItem.id, next.length)
      next.push(rawItem)
      addedCount += 1
    } else if (mode === 'overwrite') {
      next[existingIdx] = rawItem
      overwrittenCount += 1
    } else {
      skippedCount += 1
    }
  }

  return { merged: next, addedCount, overwrittenCount, skippedCount }
}

export interface ResolvedAwardDisplay {
  awardId: string
  name: string
  tone: AwardToneId
  description?: string
  archived: boolean
}

/**
 * Resolve display metadata for a match award grant:
 * - Active template in `awardById` => live name, tone, and description (`archived: false`)
 * - Deleted template => historical snapshot (`archived: true`)
 */
export function resolveMatchAwardDisplay(
  entry: Pick<MatchPlayerAwardEntry, 'awardId' | 'snapshotName' | 'snapshotTone'>,
  awardById: ReadonlyMap<string, CustomAwardDef>,
): ResolvedAwardDisplay {
  const live = awardById.get(entry.awardId)
  if (live) {
    return {
      awardId: live.id,
      name: live.name,
      tone: live.tone,
      ...(live.description ? { description: live.description } : {}),
      archived: false,
    }
  }
  return {
    awardId: entry.awardId,
    name: entry.snapshotName,
    tone: normalizeAwardTone(entry.snapshotTone),
    archived: true,
  }
}
