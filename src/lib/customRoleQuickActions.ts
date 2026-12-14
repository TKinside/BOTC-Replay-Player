import type {
  CustomQuickActionTiming,
  CustomRoleQuickAction,
  Match,
  RoleDef,
  SavedCustomScript,
  ScriptCustomRoleActionsMap,
  ScriptSnapshot,
} from '@/domain'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import { playerMentionToken } from './customTextCompose'
import { localizeRoleName } from './roleLocalization'

export const META_QUICK_ACTIONS_KEY = '_botcReplayQuickActions'
export const OFFICIAL_QUICK_ACTIONS_STORAGE_KEY =
  'botc-replay:official-role-quick-actions:v1'
export const CUSTOM_QUICK_ACTION_PAYLOAD_KEY = 'customQuickActionIds'

export const OFFICIAL_EDITION_IDS = ['tb', 'bmr', 'snv', 'ngj', 'luf'] as const

export type CustomTemplateTokenKind =
  | 'actor'
  | 'target'
  | 'players'
  | 'role'
  | 'number'
  | 'text'

export type CustomTemplateInteractiveKind = Exclude<CustomTemplateTokenKind, 'actor'>

export interface CustomTemplateSlot {
  /** Stable key deduplicating repeated tokens like `{target}` in the same template. */
  key: string
  kind: CustomTemplateInteractiveKind
  label: string
}

export interface ParsedCustomQuickActionTemplate {
  hasActorToken: boolean
  slots: CustomTemplateSlot[]
  isStatic: boolean
}

export type OfficialScriptQuickActionsStore = Record<
  string,
  ScriptCustomRoleActionsMap
>

const TOKEN_RE =
  /\{(actor|target|players|role|number|text)(?:([1-9]\d*))?(?::([^{}]+))?\}/g

function defaultSlotLabel(
  kind: CustomTemplateInteractiveKind,
  indexStr: string | undefined,
  locale: AppLocale,
): string {
  const isEn = locale === 'en'
  const base = (() => {
    switch (kind) {
      case 'target':
        return isEn ? 'Player' : '玩家'
      case 'players':
        return isEn ? 'Players' : '多名玩家'
      case 'role':
        return isEn ? 'Character' : '角色'
      case 'number':
        return isEn ? 'Number' : '数字'
      case 'text':
        return isEn ? 'Text' : '文本内容'
    }
  })()
  return indexStr ? `${base} ${indexStr}` : base
}

/**
 * Parse placeholders from a user-defined quick action template.
 * Repeated keys (e.g. two `{target}` tokens) share one input slot; use `{target1}`/`{target2}` for distinct picks.
 */
export function parseCustomQuickActionTemplate(
  template: string,
  locale?: AppLocale,
): ParsedCustomQuickActionTemplate {
  const lng = locale ?? getCurrentLocale()
  const slots: CustomTemplateSlot[] = []
  const byKey = new Map<string, CustomTemplateSlot>()
  let hasActorToken = false

  TOKEN_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = TOKEN_RE.exec(template)) !== null) {
    const kind = match[1] as CustomTemplateTokenKind
    if (kind === 'actor') {
      hasActorToken = true
      continue
    }
    const indexStr = match[2]
    const rawLabel = match[3]?.trim()
    const key = indexStr ? `${kind}:${indexStr}` : kind
    const existing = byKey.get(key)
    if (existing) {
      if (rawLabel && existing.label === defaultSlotLabel(kind, indexStr, lng)) {
        existing.label = rawLabel
      }
      continue
    }
    const slot: CustomTemplateSlot = {
      key,
      kind,
      label: rawLabel || defaultSlotLabel(kind, indexStr, lng),
    }
    byKey.set(key, slot)
    slots.push(slot)
  }

  return {
    hasActorToken,
    slots,
    isStatic: slots.length === 0,
  }
}

function previewPlaceholderText(
  slot: CustomTemplateSlot,
  locale: AppLocale,
): string {
  const isEn = locale === 'en'
  switch (slot.kind) {
    case 'target':
      return isEn ? `[Pick ${slot.label}]` : `[选${slot.label}]`
    case 'players':
      return isEn ? `[Pick ${slot.label}]` : `[多选${slot.label}]`
    case 'role':
      return isEn ? `[Pick ${slot.label}]` : `[选${slot.label}]`
    case 'number':
      return isEn ? `[${slot.label}]` : `[${slot.label}]`
    case 'text':
      return isEn ? `[${slot.label}]` : `[${slot.label}]`
  }
}

/**
 * Check whether every interactive slot in a template has a non-empty user selection/value.
 */
export function isCustomQuickActionComplete(
  template: string,
  values: Readonly<Record<string, string | readonly string[]>>,
): boolean {
  const parsed = parseCustomQuickActionTemplate(template)
  for (const slot of parsed.slots) {
    const val = values[slot.key]
    if (slot.kind === 'players') {
      if (!Array.isArray(val) || val.length === 0) return false
      continue
    }
    if (typeof val !== 'string' || !val.trim()) return false
  }
  return true
}

/**
 * Render a custom quick action template into log markup (`@#playerId`, `@Role`).
 */
export function renderCustomQuickActionTemplate(
  template: string,
  ctx: {
    actorToken: string
    actionPrefix?: string
    claimMode?: boolean
    values?: Readonly<Record<string, string | readonly string[]>>
    roles: readonly RoleDef[]
    locale?: AppLocale
    previewMode?: boolean
  },
): string {
  const lng = ctx.locale ?? getCurrentLocale()
  const isEn = lng === 'en'
  const sep = isEn ? ', ' : '、'
  const values = ctx.values ?? {}
  const prefix = ctx.actionPrefix ?? ''
  const actorFull = prefix
    ? isEn
      ? `${ctx.actorToken} ${prefix}`.trim()
      : `${ctx.actorToken}${prefix}`
    : ctx.actorToken
  const parsed = parseCustomQuickActionTemplate(template, lng)
  const slotByKey = new Map(parsed.slots.map((s) => [s.key, s]))

  TOKEN_RE.lastIndex = 0
  let rendered = template.replace(
    TOKEN_RE,
    (_full, kindRaw: string, indexStr: string | undefined) => {
      const kind = kindRaw as CustomTemplateTokenKind
      if (kind === 'actor') {
        return actorFull
      }
      const key = indexStr ? `${kind}:${indexStr}` : kind
      const slot = slotByKey.get(key)
      const val = values[key]

      if (kind === 'target') {
        if (typeof val === 'string' && val.trim()) {
          return playerMentionToken(val.trim())
        }
        return ctx.previewMode && slot ? previewPlaceholderText(slot, lng) : ''
      }
      if (kind === 'players') {
        if (Array.isArray(val) && val.length > 0) {
          return val.map((pid) => playerMentionToken(pid)).join(sep)
        }
        return ctx.previewMode && slot ? previewPlaceholderText(slot, lng) : ''
      }
      if (kind === 'role') {
        if (typeof val === 'string' && val.trim()) {
          const roleId = val.trim()
          const found = ctx.roles.find((r) => r.id === roleId)
          if (found) return `@${localizeRoleName(found, lng)}`
          return roleId.startsWith('@') ? roleId : `@${roleId}`
        }
        return ctx.previewMode && slot ? previewPlaceholderText(slot, lng) : ''
      }
      if (typeof val === 'string' && val.trim()) {
        return val.trim()
      }
      return ctx.previewMode && slot ? previewPlaceholderText(slot, lng) : ''
    },
  )

  rendered = rendered.trim()
  if (ctx.claimMode && !parsed.hasActorToken && rendered) {
    return isEn ? `${actorFull} ${rendered}` : `${actorFull}${rendered}`
  }
  return rendered
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeTiming(raw: unknown): CustomQuickActionTiming | undefined {
  if (
    raw === 'any' ||
    raw === 'first-night' ||
    raw === 'other-nights' ||
    raw === 'day'
  ) {
    return raw
  }
  return undefined
}

/** Validate and normalize a single `CustomRoleQuickAction` entry. */
export function sanitizeCustomQuickAction(
  raw: unknown,
  fallbackId?: string,
): CustomRoleQuickAction | null {
  if (!isPlainObject(raw)) return null
  const label = typeof raw.label === 'string' ? raw.label.trim() : ''
  const template = typeof raw.template === 'string' ? raw.template.trim() : ''
  if (!label || !template) return null
  const idRaw = typeof raw.id === 'string' ? raw.id.trim() : ''
  const id = idRaw || fallbackId || ''
  if (!id) return null
  const timing = normalizeTiming(raw.timing)
  const oncePerGame = raw.oncePerGame === true
  return {
    id,
    label: label.slice(0, 80),
    template: template.slice(0, 600),
    ...(timing && timing !== 'any' ? { timing } : {}),
    ...(oncePerGame ? { oncePerGame: true } : {}),
  }
}

/** Sanitize a `roleId -> CustomRoleQuickAction[]` map, omitting empty role lists. */
export function sanitizeScriptCustomRoleActionsMap(
  raw: unknown,
): ScriptCustomRoleActionsMap | undefined {
  if (!isPlainObject(raw)) return undefined
  const out: ScriptCustomRoleActionsMap = {}
  for (const [roleIdRaw, items] of Object.entries(raw)) {
    const roleId = roleIdRaw.trim().toLowerCase()
    if (!roleId || !Array.isArray(items)) continue
    const cleanItems: CustomRoleQuickAction[] = []
    const seenIds = new Set<string>()
    for (let i = 0; i < items.length; i += 1) {
      const cleaned = sanitizeCustomQuickAction(items[i], `qa-${roleId}-${i + 1}`)
      if (!cleaned || seenIds.has(cleaned.id)) continue
      seenIds.add(cleaned.id)
      cleanItems.push(cleaned)
    }
    if (cleanItems.length > 0) {
      out[roleId] = cleanItems
    }
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/** Extract custom role quick actions embedded inside Townsquare `_meta`. */
export function extractMetaQuickActions(
  meta: Readonly<Record<string, unknown>> | undefined,
): ScriptCustomRoleActionsMap | undefined {
  if (!meta) return undefined
  return sanitizeScriptCustomRoleActionsMap(meta[META_QUICK_ACTIONS_KEY])
}

/** Merge two per-script role quick action maps (`incoming` overwrites matching roleIds cleanly). */
export function mergeScriptCustomRoleActionsMap(
  base: ScriptCustomRoleActionsMap | undefined,
  incoming: ScriptCustomRoleActionsMap | undefined,
): ScriptCustomRoleActionsMap | undefined {
  if (!base && !incoming) return undefined
  const merged: ScriptCustomRoleActionsMap = {
    ...(base ? sanitizeScriptCustomRoleActionsMap(base) : undefined),
    ...(incoming ? sanitizeScriptCustomRoleActionsMap(incoming) : undefined),
  }
  return Object.keys(merged).length > 0 ? merged : undefined
}

/** Return updated script role actions map after replacing actions for a single roleId. */
export function setRoleQuickActionsInMap(
  current: ScriptCustomRoleActionsMap | undefined,
  roleId: string,
  actions: readonly CustomRoleQuickAction[],
): ScriptCustomRoleActionsMap | undefined {
  const cleanRoleId = roleId.trim().toLowerCase()
  if (!cleanRoleId) return sanitizeScriptCustomRoleActionsMap(current)
  const next: ScriptCustomRoleActionsMap = {
    ...(sanitizeScriptCustomRoleActionsMap(current) ?? {}),
  }
  const cleanList = sanitizeScriptCustomRoleActionsMap({ [cleanRoleId]: actions })?.[cleanRoleId]
  if (cleanList && cleanList.length > 0) {
    next[cleanRoleId] = cleanList
  } else {
    delete next[cleanRoleId]
  }
  return Object.keys(next).length > 0 ? next : undefined
}

/** Sanitize persisted official-script custom quick action map (`editionId -> roleId -> actions[]`). */
export function sanitizeOfficialQuickActionsStore(
  raw: unknown,
): OfficialScriptQuickActionsStore {
  if (!isPlainObject(raw)) return {}
  const allowed = new Set<string>(OFFICIAL_EDITION_IDS)
  const out: OfficialScriptQuickActionsStore = {}
  for (const [editionRaw, mapRaw] of Object.entries(raw)) {
    const editionId = editionRaw.trim().toLowerCase()
    if (!allowed.has(editionId)) continue
    const cleanMap = sanitizeScriptCustomRoleActionsMap(mapRaw)
    if (cleanMap) {
      out[editionId] = cleanMap
    }
  }
  return out
}

/** Load official-edition custom quick actions from `localStorage` (Node/SSR-safe). */
export function loadOfficialScriptQuickActions(): OfficialScriptQuickActionsStore {
  if (typeof window === 'undefined' || !window.localStorage) return {}
  try {
    const raw = window.localStorage.getItem(OFFICIAL_QUICK_ACTIONS_STORAGE_KEY)
    if (!raw) return {}
    return sanitizeOfficialQuickActionsStore(JSON.parse(raw))
  } catch {
    return {}
  }
}

/** Persist official-edition custom quick actions to `localStorage` (Node/SSR-safe). */
export function saveOfficialScriptQuickActions(
  store: OfficialScriptQuickActionsStore,
): OfficialScriptQuickActionsStore {
  const clean = sanitizeOfficialQuickActionsStore(store)
  if (typeof window === 'undefined' || !window.localStorage) return clean
  try {
    if (Object.keys(clean).length === 0) {
      window.localStorage.removeItem(OFFICIAL_QUICK_ACTIONS_STORAGE_KEY)
    } else {
      window.localStorage.setItem(
        OFFICIAL_QUICK_ACTIONS_STORAGE_KEY,
        JSON.stringify(clean),
      )
    }
  } catch {
    // Ignore storage quota or private-mode errors cleanly.
  }
  return clean
}

/** Merge imported official-edition quick actions using backup conflict semantics. */
export function mergeOfficialScriptQuickActions(
  existing: OfficialScriptQuickActionsStore,
  incoming: OfficialScriptQuickActionsStore,
  mode: 'skip' | 'overwrite',
): OfficialScriptQuickActionsStore {
  const next: OfficialScriptQuickActionsStore = {
    ...sanitizeOfficialQuickActionsStore(existing),
  }
  const cleanIncoming = sanitizeOfficialQuickActionsStore(incoming)
  for (const [editionId, roleMap] of Object.entries(cleanIncoming)) {
    const curMap = next[editionId] ?? {}
    if (mode === 'overwrite') {
      next[editionId] = { ...curMap, ...roleMap }
    } else {
      const mergedRoleMap: ScriptCustomRoleActionsMap = { ...curMap }
      for (const [roleId, list] of Object.entries(roleMap)) {
        if (!mergedRoleMap[roleId] || mergedRoleMap[roleId].length === 0) {
          mergedRoleMap[roleId] = list
        }
      }
      if (Object.keys(mergedRoleMap).length > 0) {
        next[editionId] = mergedRoleMap
      }
    }
  }
  return next
}

/** Resolve canonical official edition id if a ScriptSnapshot belongs to a built-in official edition. */
export function resolveOfficialEditionIdFromScript(
  script: Pick<ScriptSnapshot, 'origin' | 'id'>,
): (typeof OFFICIAL_EDITION_IDS)[number] | undefined {
  if (script.origin.kind !== 'official-library') return undefined
  const raw = script.origin.editionId ?? script.id
  if (raw === 'trouble-brewing') return 'tb'
  const allowed = new Set<string>(OFFICIAL_EDITION_IDS)
  return allowed.has(raw)
    ? (raw as (typeof OFFICIAL_EDITION_IDS)[number])
    : undefined
}

/**
 * Resolve custom quick actions scoped strictly to the active match script:
 * - Official editions use `officialStore[editionId]`
 * - Saved/imported scripts match by `meta.savedScriptId` or normalized script name
 * - Falls back to `_meta._botcReplayQuickActions` on unpersisted imported scripts
 */
export function resolveMatchScriptCustomRoleActions(
  script: ScriptSnapshot | undefined,
  savedScripts: readonly SavedCustomScript[],
  officialStore: OfficialScriptQuickActionsStore,
): ScriptCustomRoleActionsMap | undefined {
  if (!script) return undefined
  const officialEditionId = resolveOfficialEditionIdFromScript(script)
  if (officialEditionId) {
    return officialStore[officialEditionId]
  }
  const savedScriptId =
    typeof script.meta?.savedScriptId === 'string'
      ? script.meta.savedScriptId
      : undefined
  if (savedScriptId) {
    const byId = savedScripts.find((s) => s.id === savedScriptId)
    if (byId?.customRoleActions) return byId.customRoleActions
  }
  const nameKey = script.name.trim().toLowerCase()
  if (nameKey) {
    const byName = savedScripts.find(
      (s) => s.name.trim().toLowerCase() === nameKey,
    )
    if (byName?.customRoleActions) return byName.customRoleActions
  }
  return extractMetaQuickActions(script.meta)
}

/** Count total custom quick actions configured across all roles of a script map. */
export function countScriptCustomQuickActions(
  map: ScriptCustomRoleActionsMap | undefined,
): number {
  if (!map) return 0
  let total = 0
  for (const list of Object.values(map)) {
    total += list.length
  }
  return total
}

/**
 * Collect IDs of custom quick actions already committed by `actorPlayerId`
 * up to and including `phaseId` (excluding `excludeEventId`).
 */
export function collectUsedCustomQuickActionIds(
  match: Match,
  phaseId: string,
  actorPlayerId: string,
  excludeEventId?: string,
): Set<string> {
  const used = new Set<string>()
  const targetIdx = match.phases.findIndex((p) => p.id === phaseId)
  const scopedPhaseIds = new Set(
    (targetIdx >= 0 ? match.phases.slice(0, targetIdx + 1) : match.phases).map(
      (p) => p.id,
    ),
  )

  for (const ev of match.events) {
    if (excludeEventId && ev.id === excludeEventId) continue
    if (!scopedPhaseIds.has(ev.phaseId)) continue
    if (!ev.actorPlayerIds?.includes(actorPlayerId)) continue
    const rawIds = ev.payload?.[CUSTOM_QUICK_ACTION_PAYLOAD_KEY]
    if (!Array.isArray(rawIds)) continue
    for (const item of rawIds) {
      if (typeof item === 'string' && item.trim()) {
        used.add(item.trim())
      }
    }
  }
  return used
}
