import type {
  CustomQuickActionBranchOption,
  CustomQuickActionLeafBranch,
  CustomQuickActionStatusEffect,
  CustomQuickActionStatusKind,
  CustomQuickActionStatusTarget,
  CustomQuickActionStep,
  CustomQuickActionTiming,
  CustomRoleQuickAction,
  Match,
  Player,
  RoleDef,
  SavedCustomScript,
  ScriptCustomRoleActionsMap,
  ScriptSnapshot,
  StatusPatch,
} from '@/domain'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import {
  playerMentionToken,
  stripTextColorMarkup,
  type PlayerWithAlignment,
} from './customTextCompose'
import {
  getGroupEntityLabel,
  isGroupEntityId,
  parseGroupEntitySelectValue,
  type GroupEntityId,
} from './groupHighlight'
import { resolveGroupLabelMemberIds } from './logSubjectParse'
import { localizeRoleName } from './roleLocalization'
import {
  findBestMatchingSavedScript,
  formatScriptNameWithVersion,
} from './scriptVersioning'

export const META_QUICK_ACTIONS_KEY = '_botcReplayQuickActions'
export const OFFICIAL_QUICK_ACTIONS_STORAGE_KEY =
  'botc-replay:official-role-quick-actions:v1'
export const CUSTOM_QUICK_ACTION_PAYLOAD_KEY = 'customQuickActionIds'
export const SCRIPT_GLOBAL_QUICK_ACTION_ROLE_ID = '__script__'
export const GROUP_QUICK_ACTION_KEY_PREFIX = '__group__:'
export const STORYTELLER_QUICK_ACTION_KEY = '__group__:storyteller'
export const ANY_PLAYER_GROUP_QUICK_ACTION_KEY = '__group__:any-player-group'
export const CUSTOM_QUICK_ACTION_GROUP_PAYLOAD_KEY = 'customQuickActionGroupId'
export const QUICK_ACTIONS_SNIPPET_FORMAT = 'botc-replay-quick-actions'

export function groupQuickActionKey(groupId: GroupEntityId): string {
  return `${GROUP_QUICK_ACTION_KEY_PREFIX}${groupId}`
}

export function isGroupQuickActionKey(key: string): boolean {
  return key.trim().toLowerCase().startsWith(GROUP_QUICK_ACTION_KEY_PREFIX)
}

export function parseGroupQuickActionKey(
  key: string,
): GroupEntityId | 'any-player-group' | null {
  const clean = key.trim().toLowerCase()
  if (!clean.startsWith(GROUP_QUICK_ACTION_KEY_PREFIX)) return null
  const raw = clean.slice(GROUP_QUICK_ACTION_KEY_PREFIX.length)
  if (raw === 'any-player-group') return 'any-player-group'
  return isGroupEntityId(raw) ? raw : null
}

export function isSpecialQuickActionKey(key: string): boolean {
  const clean = key.trim().toLowerCase()
  return clean === SCRIPT_GLOBAL_QUICK_ACTION_ROLE_ID || isGroupQuickActionKey(clean)
}

/** Count all `__group__:*` custom quick actions configured in a script map. */
export function countGroupCustomQuickActions(
  map: ScriptCustomRoleActionsMap | undefined,
): number {
  if (!map) return 0
  let total = 0
  for (const [k, list] of Object.entries(map)) {
    if (isGroupQuickActionKey(k)) total += list.length
  }
  return total
}
export const MAX_CUSTOM_QUICK_ACTION_STEPS = 6
export const MAX_BRANCH_OPTIONS = 12

export const OFFICIAL_EDITION_IDS = ['tb', 'bmr', 'snv', 'ngj', 'luf', 'all-roles'] as const

const OFFICIAL_EDITION_LABELS: Record<
  (typeof OFFICIAL_EDITION_IDS)[number],
  { zh: string; en: string }
> = {
  tb: { zh: '暗流涌动', en: 'Trouble Brewing' },
  bmr: { zh: '黯月初升', en: 'Bad Moon Rising' },
  snv: { zh: '梦殒春宵', en: 'Sects & Violets' },
  ngj: { zh: '无上愉悦·汀', en: 'No Greater Joy' },
  luf: { zh: '窃窃私语·汀', en: 'Laissez un Faire' },
  'all-roles': { zh: '全角色合集', en: 'All Official Roles' },
}

export type CustomTemplateTokenKind =
  | 'actor'
  | 'target'
  | 'players'
  | 'group'
  | 'role'
  | 'number'
  | 'text'
  | 'choice'
  | 'choices'

export type CustomTemplateInteractiveKind = Exclude<CustomTemplateTokenKind, 'actor'>

export interface CustomTemplateSlot {
  /** Stable key deduplicating repeated tokens like `{target}` in the same template. */
  key: string
  kind: CustomTemplateInteractiveKind
  label: string
  /** Preset selectable options parsed from `{choice:...}` or `{choices:...}`. */
  options?: string[]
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
  /\{(actor|target|players|group|role|number|text|choices|choice)(?:([1-9]\d*))?(?::([^{}]+))?\}/g

/** Split `{choice:...}` / `{choices:...}` options by `|` while ignoring `|` inside `[#RRGGBB|...]`. */
export function splitChoiceOptions(rawBody: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < rawBody.length; i += 1) {
    const ch = rawBody[i]
    if (ch === '[') {
      depth += 1
    } else if (ch === ']' && depth > 0) {
      depth -= 1
    } else if (ch === '|' && depth === 0) {
      parts.push(rawBody.slice(start, i))
      start = i + 1
    }
  }
  parts.push(rawBody.slice(start))
  return parts
}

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
      case 'group':
        return isEn ? 'Group' : '群体'
      case 'role':
        return isEn ? 'Character' : '角色'
      case 'number':
        return isEn ? 'Number' : '数字'
      case 'text':
        return isEn ? 'Text' : '文本内容'
      case 'choice':
        return isEn ? 'Option' : '选项'
      case 'choices':
        return isEn ? 'Options' : '多选选项'
    }
  })()
  return indexStr ? `${base} ${indexStr}` : base
}

function parseChoiceTokenSpec(
  rawSpec: string | undefined,
  indexStr: string | undefined,
  kind: 'choice' | 'choices',
  locale: AppLocale,
): { label: string; options: string[] } {
  const isEn = locale === 'en'
  const fallbackOptions = isEn ? ['Yes', 'No'] : ['是', '否']
  const defaultLabel = defaultSlotLabel(kind, indexStr, locale)
  const spec = rawSpec?.trim() ?? ''
  if (!spec) {
    return { label: defaultLabel, options: fallbackOptions }
  }
  let label = defaultLabel
  let optionsBody = spec
  const eqIdx = spec.indexOf('=')
  const bracketIdx = spec.indexOf('[')
  if (eqIdx > 0 && (bracketIdx === -1 || eqIdx < bracketIdx)) {
    const left = spec.slice(0, eqIdx).trim()
    const right = spec.slice(eqIdx + 1).trim()
    if (left) label = left
    optionsBody = right
  }
  const seen = new Set<string>()
  const options: string[] = []
  for (const part of splitChoiceOptions(optionsBody)) {
    const clean = part.trim()
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    options.push(clean)
  }
  return {
    label,
    options: options.length > 0 ? options : fallbackOptions,
  }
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
    const rawSpec = match[3]?.trim()
    const key = indexStr ? `${kind}:${indexStr}` : kind
    const existing = byKey.get(key)
    if (existing) {
      if (kind === 'choice' || kind === 'choices') {
        if (
          rawSpec &&
          (!existing.options || existing.options.length === 0)
        ) {
          const parsedChoice = parseChoiceTokenSpec(rawSpec, indexStr, kind, lng)
          existing.label = parsedChoice.label
          existing.options = parsedChoice.options
        }
      } else if (
        rawSpec &&
        existing.label === defaultSlotLabel(kind, indexStr, lng)
      ) {
        existing.label = rawSpec
      }
      continue
    }
    if (kind === 'choice' || kind === 'choices') {
      const parsedChoice = parseChoiceTokenSpec(rawSpec, indexStr, kind, lng)
      const slot: CustomTemplateSlot = {
        key,
        kind,
        label: parsedChoice.label,
        options: parsedChoice.options,
      }
      byKey.set(key, slot)
      slots.push(slot)
      continue
    }
    const slot: CustomTemplateSlot = {
      key,
      kind,
      label: rawSpec || defaultSlotLabel(kind, indexStr, lng),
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

/**
 * True when a template has exactly one clickable single-select slot (`{target}`, `{role}`, or `{choice:...}`)
 * so clicking an option on an empty draft can commit immediately in one tap.
 */
export function isSingleAutoCommitCustomAction(
  template: string,
  locale?: AppLocale,
): boolean {
  const parsed = parseCustomQuickActionTemplate(template, locale)
  if (parsed.slots.length !== 1) return false
  const only = parsed.slots[0]!
  return (
    only.kind === 'target' ||
    only.kind === 'group' ||
    only.kind === 'role' ||
    only.kind === 'choice'
  )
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
    case 'group':
      return isEn ? `[Pick ${slot.label}]` : `[选${slot.label}]`
    case 'role':
      return isEn ? `[Pick ${slot.label}]` : `[选${slot.label}]`
    case 'choice':
      return isEn ? `[Pick ${slot.label}]` : `[选${slot.label}]`
    case 'choices':
      return isEn ? `[Pick ${slot.label}]` : `[多选${slot.label}]`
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
    if (slot.kind === 'players' || slot.kind === 'choices') {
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

      if (kind === 'group') {
        if (typeof val === 'string' && val.trim()) {
          const raw = val.trim()
          const gid = parseGroupEntitySelectValue(raw) ?? (isGroupEntityId(raw) ? raw : null)
          return gid ? getGroupEntityLabel(gid, lng) : raw
        }
        return ctx.previewMode && slot ? previewPlaceholderText(slot, lng) : ''
      }
      if (kind === 'target') {
        if (typeof val === 'string' && val.trim()) {
          const raw = val.trim()
          const gid = parseGroupEntitySelectValue(raw)
          return gid ? getGroupEntityLabel(gid, lng) : playerMentionToken(raw)
        }
        return ctx.previewMode && slot ? previewPlaceholderText(slot, lng) : ''
      }
      if (kind === 'players') {
        if (Array.isArray(val) && val.length > 0) {
          return val
            .map((raw) => {
              const clean = raw.trim()
              const gid = parseGroupEntitySelectValue(clean)
              return gid ? getGroupEntityLabel(gid, lng) : playerMentionToken(clean)
            })
            .join(sep)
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
      if (kind === 'choices') {
        if (Array.isArray(val) && val.length > 0) {
          return val.map((item) => item.trim()).filter(Boolean).join(sep)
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

/** Validate and normalize an optional `statusEffect` binding on a custom quick action. */
export function sanitizeCustomQuickActionStatusEffect(
  raw: unknown,
): CustomQuickActionStatusEffect | undefined {
  if (!isPlainObject(raw)) return undefined
  const target: CustomQuickActionStatusTarget =
    raw.target === 'actor' ? 'actor' : 'target'
  const allowedKinds = new Set<CustomQuickActionStatusKind>([
    'dead',
    'revived',
    'poisoned',
    'drunk',
    'mad',
    'custom',
  ])
  if (
    typeof raw.kind !== 'string' ||
    !allowedKinds.has(raw.kind as CustomQuickActionStatusKind)
  ) {
    return undefined
  }
  const kind = raw.kind as CustomQuickActionStatusKind
  if (kind === 'custom') {
    const label =
      typeof raw.customLabel === 'string' ? raw.customLabel.trim().slice(0, 24) : ''
    if (!label) return undefined
    return { target, kind, customLabel: label }
  }
  return { target, kind }
}

/** Deep-clone a single `CustomRoleQuickAction` including nested steps and branches. */
export function cloneCustomQuickAction(
  item: CustomRoleQuickAction,
): CustomRoleQuickAction {
  return {
    ...item,
    ...(item.statusEffect ? { statusEffect: { ...item.statusEffect } } : {}),
    ...(item.steps
      ? {
          steps: item.steps.map((step) =>
            step.kind === 'template'
              ? {
                  ...step,
                  ...(step.statusEffect
                    ? { statusEffect: { ...step.statusEffect } }
                    : {}),
                }
              : {
                  ...step,
                  branches: step.branches.map((br) => ({
                    ...br,
                    ...(br.statusEffect
                      ? { statusEffect: { ...br.statusEffect } }
                      : {}),
                    ...(br.subBranches
                      ? {
                          subBranches: br.subBranches.map((sb) => ({
                            ...sb,
                            ...(sb.statusEffect
                              ? { statusEffect: { ...sb.statusEffect } }
                              : {}),
                          })),
                        }
                      : {}),
                  })),
                },
          ),
        }
      : {}),
  }
}

function sanitizeLeafBranch(
  raw: unknown,
  fallbackId: string,
): CustomQuickActionLeafBranch | null {
  if (!isPlainObject(raw)) return null
  const label = typeof raw.label === 'string' ? raw.label.trim().slice(0, 60) : ''
  if (!label) return null
  const idRaw = typeof raw.id === 'string' ? raw.id.trim() : ''
  const id = idRaw || fallbackId
  const template =
    typeof raw.template === 'string' ? raw.template.trim().slice(0, 600) : ''
  const statusEffect = sanitizeCustomQuickActionStatusEffect(raw.statusEffect)
  return {
    id,
    label,
    ...(template ? { template } : {}),
    ...(statusEffect ? { statusEffect } : {}),
  }
}

function sanitizeBranchOption(
  raw: unknown,
  fallbackId: string,
): CustomQuickActionBranchOption | null {
  const leaf = sanitizeLeafBranch(raw, fallbackId)
  if (!leaf || !isPlainObject(raw)) return null
  const subBranches: CustomQuickActionLeafBranch[] = []
  if (Array.isArray(raw.subBranches)) {
    const seen = new Set<string>()
    for (let i = 0; i < raw.subBranches.length && subBranches.length < MAX_BRANCH_OPTIONS; i += 1) {
      const cleaned = sanitizeLeafBranch(raw.subBranches[i], `${leaf.id}-s${i + 1}`)
      if (!cleaned || seen.has(cleaned.id)) continue
      seen.add(cleaned.id)
      subBranches.push(cleaned)
    }
  }
  const subPrompt =
    typeof raw.subPrompt === 'string' ? raw.subPrompt.trim().slice(0, 80) : ''
  return {
    ...leaf,
    ...(subBranches.length > 0
      ? {
          ...(subPrompt ? { subPrompt } : {}),
          ...(raw.subMultiSelect === true ? { subMultiSelect: true } : {}),
          subBranches,
        }
      : {}),
  }
}

function sanitizeQuickActionStep(
  raw: unknown,
  fallbackId: string,
): CustomQuickActionStep | null {
  if (!isPlainObject(raw)) return null
  const idRaw = typeof raw.id === 'string' ? raw.id.trim() : ''
  const id = idRaw || fallbackId
  const title =
    typeof raw.title === 'string' ? raw.title.trim().slice(0, 40) : ''

  if (raw.kind === 'branch') {
    if (!Array.isArray(raw.branches)) return null
    const branches: CustomQuickActionBranchOption[] = []
    const seen = new Set<string>()
    for (let i = 0; i < raw.branches.length && branches.length < MAX_BRANCH_OPTIONS; i += 1) {
      const cleaned = sanitizeBranchOption(raw.branches[i], `${id}-b${i + 1}`)
      if (!cleaned || seen.has(cleaned.id)) continue
      seen.add(cleaned.id)
      branches.push(cleaned)
    }
    if (branches.length === 0) return null
    const prompt =
      typeof raw.prompt === 'string' ? raw.prompt.trim().slice(0, 80) : ''
    return {
      kind: 'branch',
      id,
      ...(title ? { title } : {}),
      ...(prompt ? { prompt } : {}),
      ...(raw.multiSelect === true ? { multiSelect: true } : {}),
      branches,
    }
  }

  const template =
    typeof raw.template === 'string' ? raw.template.trim().slice(0, 600) : ''
  if (!template) return null
  const statusEffect = sanitizeCustomQuickActionStatusEffect(raw.statusEffect)
  return {
    kind: 'template',
    id,
    ...(title ? { title } : {}),
    template,
    ...(statusEffect ? { statusEffect } : {}),
  }
}

/** Sanitize ordered pipeline steps (max 6 steps, depth capped at 2). */
export function sanitizeQuickActionSteps(
  raw: unknown,
): CustomQuickActionStep[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined
  const steps: CustomQuickActionStep[] = []
  const seen = new Set<string>()
  for (let i = 0; i < raw.length && steps.length < MAX_CUSTOM_QUICK_ACTION_STEPS; i += 1) {
    const cleaned = sanitizeQuickActionStep(raw[i], `step-${i + 1}`)
    if (!cleaned || seen.has(cleaned.id)) continue
    seen.add(cleaned.id)
    steps.push(cleaned)
  }
  return steps.length > 0 ? steps : undefined
}

/** Generate a compact fallback summary string for multi-step / branching actions. */
export function summarizeCustomQuickActionSteps(
  steps: readonly CustomQuickActionStep[],
): string {
  const parts: string[] = []
  for (const step of steps) {
    if (step.kind === 'template') {
      if (step.template.trim()) parts.push(step.template.trim())
    } else {
      const labels = step.branches.map((b) => stripTextColorMarkup(b.label)).join('/')
      parts.push(`[${step.title || step.prompt || labels}]`)
    }
  }
  return parts.join(' → ').slice(0, 600)
}

/** Validate and normalize a single `CustomRoleQuickAction` entry. */
export function sanitizeCustomQuickAction(
  raw: unknown,
  fallbackId?: string,
): CustomRoleQuickAction | null {
  if (!isPlainObject(raw)) return null
  const label = typeof raw.label === 'string' ? raw.label.trim() : ''
  const steps = sanitizeQuickActionSteps(raw.steps)
  const rawTemplate = typeof raw.template === 'string' ? raw.template.trim() : ''
  const template = rawTemplate || (steps ? summarizeCustomQuickActionSteps(steps) : '')
  if (!label || !template) return null
  const idRaw = typeof raw.id === 'string' ? raw.id.trim() : ''
  const id = idRaw || fallbackId || ''
  if (!id) return null
  const timing = normalizeTiming(raw.timing)
  const oncePerGame = raw.oncePerGame === true
  const statusEffect = sanitizeCustomQuickActionStatusEffect(raw.statusEffect)
  return {
    id,
    label: label.slice(0, 80),
    template: template.slice(0, 600),
    ...(timing && timing !== 'any' ? { timing } : {}),
    ...(oncePerGame ? { oncePerGame: true } : {}),
    ...(statusEffect ? { statusEffect } : {}),
    ...(steps ? { steps } : {}),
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
 * Inherit valid custom quick actions from a previous version into a newly split script version:
 * - Always preserves `__script__` global quick actions
 * - Copies per-role actions only for roles that still exist in `targetRoles`
 */
export function inheritQuickActionsForNewVersion(
  sourceActions: ScriptCustomRoleActionsMap | undefined,
  targetRoles: readonly RoleDef[],
): { actions: ScriptCustomRoleActionsMap | undefined; inheritedCount: number } {
  const cleanSource = sanitizeScriptCustomRoleActionsMap(sourceActions)
  if (!cleanSource) return { actions: undefined, inheritedCount: 0 }

  const targetRoleIds = new Set(targetRoles.map((r) => r.id.trim().toLowerCase()))
  const next: ScriptCustomRoleActionsMap = {}
  let inheritedCount = 0

  for (const [roleId, list] of Object.entries(cleanSource)) {
    const norm = roleId.trim().toLowerCase()
    const isSpecial = isSpecialQuickActionKey(norm)
    if (!isSpecial && !targetRoleIds.has(norm)) continue
    next[roleId] = list.map((item) => cloneCustomQuickAction(item))
    inheritedCount += list.length
  }

  const sanitized = sanitizeScriptCustomRoleActionsMap(next)
  return {
    actions: sanitized,
    inheritedCount: sanitized ? inheritedCount : 0,
  }
}

/**
 * Resolve custom quick actions scoped strictly to the active match script:
 * - Official editions use `officialStore[editionId]`
 * - Saved/imported scripts match by `meta.savedScriptId`, content fingerprint, version, or role overlap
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
  const matchedSaved = findBestMatchingSavedScript(script, savedScripts)
  if (matchedSaved?.customRoleActions) {
    return matchedSaved.customRoleActions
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

export interface ScopedGroupQuickAction {
  action: CustomRoleQuickAction
  scope: 'specific' | 'any-player-group'
}

/**
 * Resolve custom quick actions for a group or Storyteller menu:
 * - Storyteller: only `__group__:storyteller`
 * - Player groups (7): specific `__group__:<groupId>` first, then shared `__group__:any-player-group`
 */
export function lookupCustomQuickActionsForGroup(
  groupId: GroupEntityId,
  map: ScriptCustomRoleActionsMap | undefined,
): ScopedGroupQuickAction[] {
  if (!map) return []
  const out: ScopedGroupQuickAction[] = []
  const seen = new Set<string>()
  const specificKey = groupQuickActionKey(groupId)
  const specific = map[specificKey] ?? map[specificKey.toLowerCase()] ?? []
  for (const action of specific) {
    if (seen.has(action.id)) continue
    seen.add(action.id)
    out.push({ action, scope: 'specific' })
  }
  if (groupId !== 'storyteller') {
    const shared =
      map[ANY_PLAYER_GROUP_QUICK_ACTION_KEY] ??
      map[ANY_PLAYER_GROUP_QUICK_ACTION_KEY.toLowerCase()] ??
      []
    for (const action of shared) {
      if (seen.has(action.id)) continue
      seen.add(action.id)
      out.push({ action, scope: 'any-player-group' })
    }
  }
  return out
}

/**
 * Collect IDs of group/Storyteller custom quick actions committed under `groupId`
 * up to and including `phaseId` (excluding `excludeEventId`).
 */
export function collectUsedGroupQuickActionIds(
  match: Match,
  phaseId: string,
  groupId: GroupEntityId,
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
    if (ev.payload?.[CUSTOM_QUICK_ACTION_GROUP_PAYLOAD_KEY] !== groupId) continue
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

/**
 * Collect IDs of script-global (`__script__`) custom quick actions committed
 * up to and including `phaseId` (excluding `excludeEventId`).
 */
export function collectUsedScriptGlobalQuickActionIds(
  match: Match,
  phaseId: string,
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
    if (ev.payload?.[CUSTOM_QUICK_ACTION_GROUP_PAYLOAD_KEY]) continue
    if (ev.actorPlayerIds && ev.actorPlayerIds.length > 0) continue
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

export interface GroupExpansionContext {
  players: readonly PlayerWithAlignment[]
  roles: readonly RoleDef[]
}

function expandTokenValueToPlayerIds(
  rawValue: string,
  isGroupSlot: boolean,
  groupCtx?: GroupExpansionContext,
): string[] {
  const clean = rawValue.trim()
  if (!clean) return []
  const gid = isGroupSlot
    ? (parseGroupEntitySelectValue(clean) ?? (isGroupEntityId(clean) ? clean : null))
    : parseGroupEntitySelectValue(clean)
  if (gid) {
    if (gid === 'storyteller' || !groupCtx) return []
    return resolveGroupLabelMemberIds(
      getGroupEntityLabel(gid, 'zh-CN'),
      groupCtx.players,
      groupCtx.roles,
    )
  }
  return isGroupSlot ? [] : [clean]
}

/** Extract deduplicated target player IDs from `{target}`, `{players}`, and `{group}` slot values. */
export function extractCustomQuickActionTargetIds(
  template: string,
  values: Readonly<Record<string, string | readonly string[]>>,
  locale?: AppLocale,
  groupCtx?: GroupExpansionContext,
): string[] {
  const parsed = parseCustomQuickActionTemplate(template, locale)
  const seen = new Set<string>()
  const out: string[] = []
  const pushAll = (ids: readonly string[]) => {
    for (const pid of ids) {
      if (pid && !seen.has(pid)) {
        seen.add(pid)
        out.push(pid)
      }
    }
  }
  for (const slot of parsed.slots) {
    const val = values[slot.key]
    if (slot.kind === 'target' && typeof val === 'string') {
      pushAll(expandTokenValueToPlayerIds(val, false, groupCtx))
    } else if (slot.kind === 'group' && typeof val === 'string') {
      pushAll(expandTokenValueToPlayerIds(val, true, groupCtx))
    } else if (slot.kind === 'players' && Array.isArray(val)) {
      for (const rawPid of val) {
        if (typeof rawPid === 'string') {
          pushAll(expandTokenValueToPlayerIds(rawPid, false, groupCtx))
        }
      }
    }
  }
  return out
}

/** Build `StatusPatch[]` for a `CustomQuickActionStatusEffect` targeting either selected targets or actor(s). */
export function buildCustomQuickActionStatusPatches(
  effect: CustomQuickActionStatusEffect | undefined,
  ctx: {
    actorPlayerIds?: readonly string[]
    targetPlayerIds?: readonly string[]
  },
): StatusPatch[] {
  if (!effect) return []
  const rawIds =
    effect.target === 'actor'
      ? (ctx.actorPlayerIds ?? [])
      : (ctx.targetPlayerIds ?? [])
  const recipientIds: string[] = []
  const seen = new Set<string>()
  for (const raw of rawIds) {
    const pid = raw.trim()
    if (pid && !seen.has(pid)) {
      seen.add(pid)
      recipientIds.push(pid)
    }
  }
  if (recipientIds.length === 0) return []

  const statusId = (() => {
    switch (effect.kind) {
      case 'dead':
        return 'dead'
      case 'revived':
        return 'alive'
      case 'poisoned':
      case 'drunk':
      case 'mad':
        return effect.kind
      case 'custom': {
        const label = effect.customLabel?.trim()
        return label ? `custom:${label}` : ''
      }
    }
  })()
  if (!statusId) return []

  return recipientIds.map((playerId) => ({
    playerId,
    statusId,
    op: 'add' as const,
  }))
}

/** True when a role has >= 1 configured custom quick actions and EVERY one is `oncePerGame`. */
export function isRoleAllCustomOncePerGame(
  roleId: string,
  map: ScriptCustomRoleActionsMap | undefined,
): boolean {
  if (!map) return false
  const list = map[roleId] ?? map[roleId.trim().toLowerCase()]
  if (!list || list.length === 0) return false
  return list.every((item) => item.oncePerGame === true)
}

export interface CustomQuickActionPreset {
  id: string
  name: string
  label: string
  template: string
  timing?: CustomQuickActionTiming
  oncePerGame?: boolean
  statusEffect?: CustomQuickActionStatusEffect
  steps?: CustomQuickActionStep[]
}

/** Built-in starter presets inside CustomRoleQuickActionsModal. */
export function getCustomQuickActionPresets(
  locale?: AppLocale,
  isScriptGlobal = false,
  groupScopeKey?: string | null,
): CustomQuickActionPreset[] {
  const isEn = (locale ?? getCurrentLocale()) === 'en'
  if (groupScopeKey && isGroupQuickActionKey(groupScopeKey)) {
    const parsedScope = parseGroupQuickActionKey(groupScopeKey)
    if (parsedScope === 'storyteller') {
      return isEn
        ? [
            {
              id: 'group-st-announce',
              name: 'Storyteller ruling',
              label: 'Announce ruling',
              template: '{actor} announced: {text:ruling detail}',
            },
            {
              id: 'group-st-poison-group',
              name: 'Poison group',
              label: 'Poison a group',
              template: '{actor} poisoned {group}',
              statusEffect: { target: 'target', kind: 'poisoned' },
            },
            {
              id: 'group-st-tell-group',
              name: 'Inform group',
              label: 'Inform group',
              template: '{actor} told {group}: {text:info}',
            },
          ]
        : [
            {
              id: 'group-st-announce',
              name: '说书人宣告',
              label: '宣告裁定或规则',
              template: '{actor}宣布：{text:裁定内容}',
            },
            {
              id: 'group-st-poison-group',
              name: '令群体中毒',
              label: '令某群体中毒',
              template: '{actor}使{group}中毒了',
              statusEffect: { target: 'target', kind: 'poisoned' },
            },
            {
              id: 'group-st-tell-group',
              name: '告知群体',
              label: '向某群体告知',
              template: '{actor}告知{group}：{text:信息内容}',
            },
          ]
    }
    return isEn
      ? [
          {
            id: 'group-pick-target',
            name: 'Collective choice',
            label: 'Choose target together',
            template: '{actor} jointly chose {target}',
          },
          {
            id: 'group-learn-role',
            name: 'Group learns role',
            label: 'Learn role in play',
            template: '{actor} learned {role} is in play',
          },
          {
            id: 'group-poison-self',
            name: 'Group poisoned',
            label: 'Become poisoned together',
            template: '{actor} became poisoned',
            statusEffect: { target: 'actor', kind: 'poisoned' },
          },
        ]
      : [
          {
            id: 'group-pick-target',
            name: '集体选择',
            label: '一起选择目标',
            template: '{actor}一起选择了{target}',
          },
          {
            id: 'group-learn-role',
            name: '集体得知角色',
            label: '得知某角色在场',
            template: '{actor}得知了{role}在场',
          },
          {
            id: 'group-poison-self',
            name: '群体中毒',
            label: '集体中毒',
            template: '{actor}中毒了',
            statusEffect: { target: 'actor', kind: 'poisoned' },
          },
        ]
  }
  if (isScriptGlobal) {
    return isEn
      ? [
          {
            id: 'global-rule',
            name: 'Rule announcement',
            label: 'Announce script rule',
            template: 'Special rule: {text:rule detail}',
            timing: 'any',
          },
          {
            id: 'global-poison',
            name: 'Poison target',
            label: 'World poisons player',
            template: '{target} became poisoned',
            statusEffect: { target: 'target', kind: 'poisoned' },
          },
          {
            id: 'global-choice',
            name: 'Global choice',
            label: 'Night global ruling',
            template: 'Storyteller ruled {target}: {choice:Yes|No}',
          },
        ]
      : [
          {
            id: 'global-rule',
            name: '全局规则宣告',
            label: '宣告剧本规则',
            template: '特殊规则生效：{text:规则内容}',
            timing: 'any',
          },
          {
            id: 'global-poison',
            name: '环境致毒',
            label: '令玩家中毒',
            template: '{target}因剧本规则中毒了',
            statusEffect: { target: 'target', kind: 'poisoned' },
          },
          {
            id: 'global-choice',
            name: '是非裁定',
            label: '剧本裁定结果',
            template: '说书人向{target}裁定：{choice:是|否}',
          },
        ]
  }

  return isEn
    ? [
        {
          id: 'role-static',
          name: 'Fixed announcement',
          label: 'Announce phrase',
          template: '{actor} declared: "{text:line}"',
        },
        {
          id: 'role-poison',
          name: 'Choose & poison',
          label: 'Poison player',
          template: '{actor} chose {target} ({target} poisoned)',
          statusEffect: { target: 'target', kind: 'poisoned' },
        },
        {
          id: 'role-choice-align',
          name: 'Yes/No or alignment',
          label: 'Learn alignment',
          template: '{actor} learned {target} is {choice:Alignment=Good|Evil}',
        },
        {
          id: 'role-once',
          name: 'Once-per-game kill',
          label: 'Once-per-game kill',
          template: '{actor} chose {target} and {target} died',
          oncePerGame: true,
          statusEffect: { target: 'target', kind: 'dead' },
        },
        {
          id: 'role-branch-demo',
          name: 'Multi-step + Branch',
          label: 'Multi-effect ability',
          template: '{actor} chose {target} → [Poison/Learn/Skip]',
          steps: [
            {
              kind: 'template',
              id: 'demo-s1',
              title: 'Target',
              template: '{actor} chose {target}',
            },
            {
              kind: 'branch',
              id: 'demo-s2',
              title: 'Outcome',
              prompt: 'Select outcome',
              branches: [
                {
                  id: 'b-poison',
                  label: '[#16A34A|Poison]',
                  template: '{target} became [#16A34A|poisoned]',
                  statusEffect: { target: 'target', kind: 'poisoned' },
                },
                {
                  id: 'b-learn',
                  label: 'Learn info',
                  template: 'learned {choices:Info=Good|Evil|Outsider}',
                },
                {
                  id: 'b-skip',
                  label: 'No effect',
                },
              ],
            },
          ],
        },
      ]
    : [
        {
          id: 'role-static',
          name: '宣告台词',
          label: '宣告一段台词',
          template: '{actor}宣告了：「{text:台词}」',
        },
        {
          id: 'role-poison',
          name: '选人并致毒',
          label: '使一名玩家中毒',
          template: '{actor}选择了{target}，{target}中毒了',
          statusEffect: { target: 'target', kind: 'poisoned' },
        },
        {
          id: 'role-choice-align',
          name: '单选胶囊（阵营/是非）',
          label: '得知玩家阵营',
          template: '{actor}得知了{target}为{choice:阵营=善良|邪恶}阵营',
        },
        {
          id: 'role-once',
          name: '限一次击杀',
          label: '每局限一次击杀',
          template: '{actor}击杀了{target}',
          oncePerGame: true,
          statusEffect: { target: 'target', kind: 'dead' },
        },
        {
          id: 'role-branch-demo',
          name: '多步+条件分支',
          label: '多效果复合技能',
          template: '{actor}选择了{target} → [下毒/得知/跳过]',
          steps: [
            {
              kind: 'template',
              id: 'demo-s1',
              title: '选目标',
              template: '{actor}选择了{target}',
            },
            {
              kind: 'branch',
              id: 'demo-s2',
              title: '结算分支',
              prompt: '请选择触发的效果',
              branches: [
                {
                  id: 'b-poison',
                  label: '[#16A34A|下毒]',
                  template: '{target}[#16A34A|中毒]了',
                  statusEffect: { target: 'target', kind: 'poisoned' },
                },
                {
                  id: 'b-learn',
                  label: '得知信息',
                  template: '得知了{choices:信息=善良|邪恶|外来者}',
                },
                {
                  id: 'b-skip',
                  label: '无事发生',
                },
              ],
            },
          ],
        },
      ]
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Reverse-extract a reusable quick-action template and binding target (`roleId` or `__script__`)
 * from an existing match log event or custom composer draft.
 */
export function draftTemplateFromLogEvent(input: {
  text: string
  actorPlayerIds?: readonly string[]
  targetPlayerIds?: readonly string[]
  players: readonly Pick<Player, 'id' | 'roleId' | 'cognitiveOverrideRoleId'>[]
  roles: readonly RoleDef[]
  locale?: AppLocale
}): {
  roleId: string
  label: string
  template: string
  isScriptGlobal: boolean
} {
  const isEn = (input.locale ?? getCurrentLocale()) === 'en'
  const sep = isEn ? ', ' : '、'
  let tpl = (input.text ?? '')
    .trim()
    .replace(/[。.!！？?]+$/u, '')
    .trim()

  const actorIds = (input.actorPlayerIds ?? []).filter(Boolean)
  const targetIds = (input.targetPlayerIds ?? []).filter(
    (id) => Boolean(id) && !actorIds.includes(id),
  )

  let roleId = SCRIPT_GLOBAL_QUICK_ACTION_ROLE_ID
  let isScriptGlobal = true

  if (actorIds.length === 1) {
    const actorId = actorIds[0]!
    const actorPlayer = input.players.find((p) => p.id === actorId)
    const activeRoleId = actorPlayer?.cognitiveOverrideRoleId ?? actorPlayer?.roleId
    if (activeRoleId && input.roles.some((r) => r.id === activeRoleId)) {
      roleId = activeRoleId
      isScriptGlobal = false
    }
    const actorTokRe = new RegExp(escapeRegExp(playerMentionToken(actorId)), 'g')
    tpl = tpl.replace(actorTokRe, '{actor}')
  } else if (actorIds.length > 1) {
    const joinedActors = actorIds.map((pid) => playerMentionToken(pid)).join(sep)
    if (joinedActors && tpl.includes(joinedActors)) {
      tpl = tpl.replace(joinedActors, '{players}')
    }
  }

  if (targetIds.length === 1) {
    const targetTokRe = new RegExp(
      escapeRegExp(playerMentionToken(targetIds[0]!)),
      'g',
    )
    tpl = tpl.replace(targetTokRe, '{target}')
  } else if (targetIds.length > 1) {
    const joinedTargets = targetIds.map((pid) => playerMentionToken(pid)).join(sep)
    if (joinedTargets && tpl.includes(joinedTargets)) {
      tpl = tpl.replace(joinedTargets, '{players}')
    } else {
      targetIds.forEach((tid, idx) => {
        const tokRe = new RegExp(escapeRegExp(playerMentionToken(tid)), 'g')
        tpl = tpl.replace(tokRe, `{target${idx + 1}}`)
      })
    }
  }

  const labelPreview = stripTextColorMarkup(tpl)
    .replace(/\{actor\}/g, '')
    .replace(/\{target\d*(?::[^{}]+)?\}/g, isEn ? 'Player' : '某人')
    .replace(/\{players\}/g, isEn ? 'Players' : '多名玩家')
    .replace(/\{role\}/g, isEn ? 'Role' : '角色')
    .replace(/\{[^{}]+\}/g, '...')
    .replace(/^[\s：:，,]+/, '')
    .trim()
  const label = (
    labelPreview || (isEn ? 'Quick action' : '快捷操作')
  ).slice(0, 18)

  return {
    roleId,
    label,
    template: tpl || (isScriptGlobal ? '{text}' : '{actor}'),
    isScriptGlobal,
  }
}

export interface CrossScriptQuickActionSource {
  scopeKey: string
  scriptName: string
  isOfficial: boolean
  actions: CustomRoleQuickAction[]
}

/**
 * Find other scripts (saved custom scripts or the 5 official editions) that have
 * custom quick actions defined for `roleId` (or `__script__`). Runtime stays isolated;
 * the UI copies items explicitly on user request.
 */
export function findCrossScriptQuickActionSources(
  roleId: string,
  excludeScopeKey: string | undefined,
  savedScripts: readonly SavedCustomScript[],
  officialStore: OfficialScriptQuickActionsStore,
  locale?: AppLocale,
): CrossScriptQuickActionSource[] {
  const normRoleId = roleId.trim().toLowerCase()
  if (!normRoleId) return []
  const isEn = (locale ?? getCurrentLocale()) === 'en'
  const out: CrossScriptQuickActionSource[] = []

  for (const script of savedScripts) {
    const scopeKey = `saved:${script.id}`
    if (excludeScopeKey && scopeKey === excludeScopeKey) continue
    const list =
      script.customRoleActions?.[roleId] ??
      script.customRoleActions?.[normRoleId]
    if (list && list.length > 0) {
      out.push({
        scopeKey,
        scriptName: formatScriptNameWithVersion(script.name, script.version),
        isOfficial: false,
        actions: list.map((item) => cloneCustomQuickAction(item)),
      })
    }
  }

  for (const editionId of OFFICIAL_EDITION_IDS) {
    const scopeKey = `official:${editionId}`
    if (excludeScopeKey && scopeKey === excludeScopeKey) continue
    const map = officialStore[editionId]
    const list = map?.[roleId] ?? map?.[normRoleId]
    if (list && list.length > 0) {
      out.push({
        scopeKey,
        scriptName: isEn
          ? OFFICIAL_EDITION_LABELS[editionId].en
          : OFFICIAL_EDITION_LABELS[editionId].zh,
        isOfficial: true,
        actions: list.map((item) => cloneCustomQuickAction(item)),
      })
    }
  }

  return out
}

/** Deep-clone custom quick actions while assigning fresh non-colliding IDs. */
export function cloneQuickActionsWithFreshIds(
  actions: readonly CustomRoleQuickAction[],
  existingIds: ReadonlySet<string> = new Set(),
): CustomRoleQuickAction[] {
  const taken = new Set(existingIds)
  return actions.map((item, idx) => {
    let nextId = item.id
    if (!nextId || taken.has(nextId)) {
      const rand =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID().slice(0, 8)
          : `${Date.now().toString(36)}-${idx}`
      nextId = `qa-${rand}`
      while (taken.has(nextId)) {
        nextId = `${nextId}-x`
      }
    }
    taken.add(nextId)
    return {
      ...cloneCustomQuickAction(item),
      id: nextId,
    }
  })
}

/** Serialize a script's custom role actions map as a compact shareable JSON snippet. */
export function serializeQuickActionsSnippet(
  map: ScriptCustomRoleActionsMap | undefined,
): string {
  const clean = sanitizeScriptCustomRoleActionsMap(map) ?? {}
  return JSON.stringify(
    {
      format: QUICK_ACTIONS_SNIPPET_FORMAT,
      version: 1,
      quickActions: clean,
    },
    null,
    2,
  )
}

/**
 * Parse clipboard/file JSON into a sanitized `ScriptCustomRoleActionsMap`.
 * Accepts snippet JSON (`{ format, quickActions }`), `{ _botcReplayQuickActions }`,
 * full Townsquare script JSON arrays (with `_meta._botcReplayQuickActions`),
 * or a bare `{ [roleId]: CustomRoleQuickAction[] }` map.
 */
export function parseQuickActionsSnippet(
  rawText: string,
): { ok: true; value: ScriptCustomRoleActionsMap } | { ok: false; error: string } {
  const trimmed = rawText.trim()
  if (!trimmed) {
    return { ok: false, error: 'empty' }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return { ok: false, error: 'invalid_json' }
  }

  let candidate: unknown
  if (Array.isArray(parsed)) {
    const metaEntry = parsed.find(
      (entry) =>
        isPlainObject(entry) &&
        entry.id === '_meta' &&
        isPlainObject(entry[META_QUICK_ACTIONS_KEY]),
    )
    if (isPlainObject(metaEntry)) {
      candidate = metaEntry[META_QUICK_ACTIONS_KEY]
    }
  } else if (isPlainObject(parsed)) {
    if (isPlainObject(parsed.quickActions)) {
      candidate = parsed.quickActions
    } else if (isPlainObject(parsed[META_QUICK_ACTIONS_KEY])) {
      candidate = parsed[META_QUICK_ACTIONS_KEY]
    } else {
      candidate = parsed
    }
  }

  const sanitized = sanitizeScriptCustomRoleActionsMap(candidate)
  if (!sanitized || Object.keys(sanitized).length === 0) {
    return { ok: false, error: 'no_actions' }
  }
  return { ok: true, value: sanitized }
}

/** Key used in `customQuickActionBranchPicks` for a primary branch's depth-2 sub-branches. */
export function makeSubBranchPickKey(
  stepId: string,
  parentBranchId: string,
): string {
  return `${stepId}::${parentBranchId}`
}

/** Action shape accepted by all pipeline helpers (full action or composer pending copy). */
export interface QuickActionPipelineInput {
  template: string
  statusEffect?: CustomQuickActionStatusEffect
  steps?: readonly CustomQuickActionStep[]
}

/** Normalize a quick action into ordered steps; legacy single-template entries become 1 template step. */
export function normalizeQuickActionSteps(
  action: QuickActionPipelineInput,
): CustomQuickActionStep[] {
  if (action.steps && action.steps.length > 0) {
    return [...action.steps]
  }
  return [
    {
      kind: 'template',
      id: 'step-1',
      template: action.template,
      ...(action.statusEffect ? { statusEffect: action.statusEffect } : {}),
    },
  ]
}

/** True only when a quick action is a single template step with zero interactive slots. */
export function isCustomQuickActionStatic(
  action: QuickActionPipelineInput,
  locale?: AppLocale,
): boolean {
  const steps = normalizeQuickActionSteps(action)
  if (steps.length !== 1 || steps[0]!.kind !== 'template') return false
  return parseCustomQuickActionTemplate(steps[0]!.template, locale).isStatic
}

export interface ActiveStepFragment {
  template: string
  statusEffect?: CustomQuickActionStatusEffect
}

/** Resolve ordered active template/status fragments for a single step given current branch picks. */
export function resolveStepActiveFragments(
  step: CustomQuickActionStep,
  branchPicks: Readonly<Record<string, readonly string[]>>,
): ActiveStepFragment[] {
  if (step.kind === 'template') {
    return [{ template: step.template, statusEffect: step.statusEffect }]
  }
  const pickedIds = branchPicks[step.id] ?? []
  const byId = new Map(step.branches.map((b) => [b.id, b]))
  const out: ActiveStepFragment[] = []
  for (const bid of pickedIds) {
    const br = byId.get(bid)
    if (!br) continue
    if (br.template?.trim() || br.statusEffect) {
      out.push({ template: br.template ?? '', statusEffect: br.statusEffect })
    }
    if (br.subBranches && br.subBranches.length > 0) {
      const subPickedIds = branchPicks[makeSubBranchPickKey(step.id, br.id)] ?? []
      const subById = new Map(br.subBranches.map((sb) => [sb.id, sb]))
      for (const sid of subPickedIds) {
        const sub = subById.get(sid)
        if (!sub) continue
        if (sub.template?.trim() || sub.statusEffect) {
          out.push({ template: sub.template ?? '', statusEffect: sub.statusEffect })
        }
      }
    }
  }
  return out
}

function mergeSlotIntoList(
  target: CustomTemplateSlot[],
  byKey: Map<string, CustomTemplateSlot>,
  slot: CustomTemplateSlot,
): void {
  const existing = byKey.get(slot.key)
  if (!existing) {
    const copy: CustomTemplateSlot = {
      ...slot,
      ...(slot.options ? { options: [...slot.options] } : {}),
    }
    byKey.set(slot.key, copy)
    target.push(copy)
    return
  }
  if (
    (slot.kind === 'choice' || slot.kind === 'choices') &&
    (!existing.options || existing.options.length === 0) &&
    slot.options &&
    slot.options.length > 0
  ) {
    existing.label = slot.label
    existing.options = [...slot.options]
  }
}

/** Collect all slot keys declared by active fragments strictly before `stepIndex`. */
export function collectDeclaredSlotsBeforeStep(
  steps: readonly CustomQuickActionStep[],
  stepIndex: number,
  branchPicks: Readonly<Record<string, readonly string[]>>,
  locale?: AppLocale,
): CustomTemplateSlot[] {
  const out: CustomTemplateSlot[] = []
  const byKey = new Map<string, CustomTemplateSlot>()
  const end = Math.min(stepIndex, steps.length)
  for (let i = 0; i < end; i += 1) {
    const fragments = resolveStepActiveFragments(steps[i]!, branchPicks)
    for (const frag of fragments) {
      if (!frag.template.trim()) continue
      const parsed = parseCustomQuickActionTemplate(frag.template, locale)
      for (const slot of parsed.slots) mergeSlotIntoList(out, byKey, slot)
    }
  }
  return out
}

/** Collect all slots declared anywhere in steps before `stepIndex` for editor reuse chips. */
export function collectEditorSlotsBeforeStep(
  steps: readonly CustomQuickActionStep[],
  stepIndex: number,
  locale?: AppLocale,
): CustomTemplateSlot[] {
  const out: CustomTemplateSlot[] = []
  const byKey = new Map<string, CustomTemplateSlot>()
  const end = Math.min(stepIndex, steps.length)
  for (let i = 0; i < end; i += 1) {
    const step = steps[i]!
    const templates: string[] = []
    if (step.kind === 'template') {
      templates.push(step.template)
    } else {
      for (const br of step.branches) {
        if (br.template) templates.push(br.template)
        for (const sb of br.subBranches ?? []) {
          if (sb.template) templates.push(sb.template)
        }
      }
    }
    for (const tpl of templates) {
      const parsed = parseCustomQuickActionTemplate(tpl, locale)
      for (const slot of parsed.slots) mergeSlotIntoList(out, byKey, slot)
    }
  }
  return out
}

/** Compute next numbered placeholder token (e.g. `{target2}`) not yet used in `existingSlots`. */
export function getNextNumberedToken(
  existingSlots: readonly CustomTemplateSlot[],
  kind: 'target' | 'role' | 'group',
): string {
  const used = new Set<number>()
  for (const s of existingSlots) {
    if (s.key === kind) used.add(1)
    else if (s.key.startsWith(`${kind}:`)) {
      const num = Number.parseInt(s.key.slice(kind.length + 1), 10)
      if (Number.isFinite(num) && num > 0) used.add(num)
    }
  }
  let n = 1
  while (used.has(n)) n += 1
  return n === 1 ? `{${kind}}` : `{${kind}${n}}`
}

/** Interactive slots newly introduced by `steps[stepIndex]` (reusing slots already picked earlier). */
export function getStepInteractiveSlots(
  steps: readonly CustomQuickActionStep[],
  stepIndex: number,
  branchPicks: Readonly<Record<string, readonly string[]>>,
  locale?: AppLocale,
): CustomTemplateSlot[] {
  const step = steps[stepIndex]
  if (!step) return []
  const priorKeys = new Set(
    collectDeclaredSlotsBeforeStep(steps, stepIndex, branchPicks, locale).map(
      (s) => s.key,
    ),
  )
  const out: CustomTemplateSlot[] = []
  const byKey = new Map<string, CustomTemplateSlot>()
  const fragments = resolveStepActiveFragments(step, branchPicks)
  for (const frag of fragments) {
    if (!frag.template.trim()) continue
    const parsed = parseCustomQuickActionTemplate(frag.template, locale)
    for (const slot of parsed.slots) {
      if (priorKeys.has(slot.key)) continue
      mergeSlotIntoList(out, byKey, slot)
    }
  }
  return out
}

function isSlotFilled(
  slot: CustomTemplateSlot,
  values: Readonly<Record<string, string | readonly string[]>>,
): boolean {
  const val = values[slot.key]
  if (slot.kind === 'players' || slot.kind === 'choices') {
    return Array.isArray(val) && val.length > 0
  }
  return typeof val === 'string' && val.trim().length > 0
}

/** Validate whether a single step (branch selections + new slots) is complete. */
export function isQuickActionStepComplete(
  steps: readonly CustomQuickActionStep[],
  stepIndex: number,
  values: Readonly<Record<string, string | readonly string[]>>,
  branchPicks: Readonly<Record<string, readonly string[]>>,
  locale?: AppLocale,
): boolean {
  const step = steps[stepIndex]
  if (!step) return false
  if (step.kind === 'branch') {
    const picked = branchPicks[step.id] ?? []
    const validPicked = picked.filter((id) =>
      step.branches.some((b) => b.id === id),
    )
    if (validPicked.length === 0) return false
    for (const bid of validPicked) {
      const br = step.branches.find((b) => b.id === bid)
      if (!br?.subBranches || br.subBranches.length === 0) continue
      const subPicked = branchPicks[makeSubBranchPickKey(step.id, br.id)] ?? []
      const hasValidSub = subPicked.some((sid) =>
        br.subBranches!.some((sb) => sb.id === sid),
      )
      if (!hasValidSub) return false
    }
  }
  const slots = getStepInteractiveSlots(steps, stepIndex, branchPicks, locale)
  return slots.every((slot) => isSlotFilled(slot, values))
}

/** Validate whether every step in the pipeline is complete. */
export function isCustomQuickActionPipelineComplete(
  action: QuickActionPipelineInput,
  values: Readonly<Record<string, string | readonly string[]>>,
  branchPicks: Readonly<Record<string, readonly string[]>>,
  locale?: AppLocale,
): boolean {
  const steps = normalizeQuickActionSteps(action)
  return steps.every((_step, idx) =>
    isQuickActionStepComplete(steps, idx, values, branchPicks, locale),
  )
}

/** True when any active fragment in the pipeline carries a status effect. */
export function hasAnyPipelineStatusEffect(
  action: QuickActionPipelineInput,
  branchPicks: Readonly<Record<string, readonly string[]>>,
): boolean {
  const steps = normalizeQuickActionSteps(action)
  for (const step of steps) {
    for (const frag of resolveStepActiveFragments(step, branchPicks)) {
      if (frag.statusEffect) return true
    }
  }
  return false
}

/** Determine whether picking a single-select control on `stepIndex` should advance, commit, or stay. */
export function canQuickActionStepAutoAdvance(
  steps: readonly CustomQuickActionStep[],
  stepIndex: number,
  values: Readonly<Record<string, string | readonly string[]>>,
  branchPicks: Readonly<Record<string, readonly string[]>>,
  opts: {
    draftTextEmpty: boolean
    isEditing: boolean
    hasStatusEffectToConfirm: boolean
    triggeredBySingleSelect: boolean
  },
  locale?: AppLocale,
): 'advance' | 'commit' | 'stay' {
  if (!opts.triggeredBySingleSelect) return 'stay'
  if (!isQuickActionStepComplete(steps, stepIndex, values, branchPicks, locale)) {
    return 'stay'
  }
  const newSlots = getStepInteractiveSlots(steps, stepIndex, branchPicks, locale)
  const step = steps[stepIndex]
  if (step?.kind === 'template') {
    if (newSlots.length !== 1) return 'stay'
    const only = newSlots[0]!
    if (
      only.kind !== 'target' &&
      only.kind !== 'group' &&
      only.kind !== 'role' &&
      only.kind !== 'choice'
    ) {
      return 'stay'
    }
  } else if (step?.kind === 'branch') {
    if (step.multiSelect) return 'stay'
    const picked = branchPicks[step.id] ?? []
    const br = step.branches.find((b) => b.id === picked[0])
    if (br?.subMultiSelect) return 'stay'
    if (newSlots.length > 0) {
      if (
        newSlots.length !== 1 ||
        (newSlots[0]!.kind !== 'target' &&
          newSlots[0]!.kind !== 'role' &&
          newSlots[0]!.kind !== 'choice')
      ) {
        return 'stay'
      }
    }
  }
  if (stepIndex < steps.length - 1) return 'advance'
  if (opts.draftTextEmpty && !opts.isEditing && !opts.hasStatusEffectToConfirm) {
    return 'commit'
  }
  return 'stay'
}

const LEADING_JOIN_PUNCT_RE = /^[，,。；;：:！!？?（(「『]/

/** Join rendered pipeline clauses without duplicate punctuation or empty gaps. */
export function joinQuickActionRenderedParts(
  parts: readonly string[],
  locale?: AppLocale,
): string {
  const isEn = (locale ?? getCurrentLocale()) === 'en'
  const sep = isEn ? '; ' : '，'
  let out = ''
  for (const raw of parts) {
    const clean = raw.trim()
    if (!clean) continue
    if (!out) {
      out = clean
      continue
    }
    const plain = stripTextColorMarkup(clean)
    if (LEADING_JOIN_PUNCT_RE.test(plain) || /^[,.;:!?\s]/.test(plain)) {
      out += clean
    } else {
      out += `${sep}${clean}`
    }
  }
  return out
}

/** Render an entire multi-step / branching custom quick action pipeline into log markup. */
export function renderCustomQuickActionPipeline(
  action: QuickActionPipelineInput,
  ctx: {
    actorToken: string
    actionPrefix?: string
    claimMode?: boolean
    values?: Readonly<Record<string, string | readonly string[]>>
    branchPicks?: Readonly<Record<string, readonly string[]>>
    roles: readonly RoleDef[]
    locale?: AppLocale
    previewMode?: boolean
    maxStepIndex?: number
  },
): string {
  const lng = ctx.locale ?? getCurrentLocale()
  const steps = normalizeQuickActionSteps(action)
  const picks = ctx.branchPicks ?? {}
  const limit =
    ctx.maxStepIndex !== undefined
      ? Math.min(ctx.maxStepIndex + 1, steps.length)
      : steps.length
  const parts: string[] = []
  let actorUsed = false

  for (let i = 0; i < limit; i += 1) {
    const fragments = resolveStepActiveFragments(steps[i]!, picks)
    for (const frag of fragments) {
      if (!frag.template.trim()) continue
      const parsed = parseCustomQuickActionTemplate(frag.template, lng)
      const rendered = renderCustomQuickActionTemplate(frag.template, {
        actorToken: ctx.actorToken,
        actionPrefix: ctx.actionPrefix,
        claimMode: ctx.claimMode && !actorUsed,
        values: ctx.values,
        roles: ctx.roles,
        locale: lng,
        previewMode: ctx.previewMode,
      })
      if (parsed.hasActorToken || (ctx.claimMode && !actorUsed && rendered)) {
        actorUsed = true
      }
      if (rendered) parts.push(rendered)
    }
  }
  return joinQuickActionRenderedParts(parts, lng)
}

/** Extract deduplicated target player IDs across all active steps and branches. */
export function extractCustomQuickActionPipelineTargets(
  action: QuickActionPipelineInput,
  values: Readonly<Record<string, string | readonly string[]>>,
  branchPicks: Readonly<Record<string, readonly string[]>>,
  locale?: AppLocale,
  groupCtx?: GroupExpansionContext,
): string[] {
  const steps = normalizeQuickActionSteps(action)
  const seen = new Set<string>()
  const out: string[] = []
  for (const step of steps) {
    for (const frag of resolveStepActiveFragments(step, branchPicks)) {
      if (!frag.template.trim()) continue
      for (const pid of extractCustomQuickActionTargetIds(
        frag.template,
        values,
        locale,
        groupCtx,
      )) {
        if (!seen.has(pid)) {
          seen.add(pid)
          out.push(pid)
        }
      }
    }
  }
  return out
}

/** Collect merged `StatusPatch[]` from every active step and branch fragment. */
export function collectCustomQuickActionPipelineStatusEffects(
  action: QuickActionPipelineInput,
  branchPicks: Readonly<Record<string, readonly string[]>>,
  ctx: {
    values: Readonly<Record<string, string | readonly string[]>>
    actorPlayerIds?: readonly string[]
    locale?: AppLocale
    players?: readonly PlayerWithAlignment[]
    roles?: readonly RoleDef[]
  },
): StatusPatch[] {
  const groupCtx: GroupExpansionContext | undefined =
    ctx.players && ctx.roles ? { players: ctx.players, roles: ctx.roles } : undefined
  const steps = normalizeQuickActionSteps(action)
  const fallbackTargets = extractCustomQuickActionPipelineTargets(
    action,
    ctx.values,
    branchPicks,
    ctx.locale,
    groupCtx,
  )
  const patches: StatusPatch[] = []
  const seen = new Set<string>()

  for (const step of steps) {
    for (const frag of resolveStepActiveFragments(step, branchPicks)) {
      if (!frag.statusEffect) continue
      const fragTargets = frag.template.trim()
        ? extractCustomQuickActionTargetIds(
            frag.template,
            ctx.values,
            ctx.locale,
            groupCtx,
          )
        : []
      const targetPlayerIds = fragTargets.length > 0 ? fragTargets : fallbackTargets
      for (const patch of buildCustomQuickActionStatusPatches(frag.statusEffect, {
        actorPlayerIds: ctx.actorPlayerIds,
        targetPlayerIds,
      })) {
        const key = `${patch.playerId}::${patch.statusId}::${patch.op}`
        if (!seen.has(key)) {
          seen.add(key)
          patches.push(patch)
        }
      }
    }
  }
  return patches
}
