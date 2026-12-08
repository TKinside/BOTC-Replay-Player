export type LogShortcutScope = 'page' | 'composer'

export type LogShortcutActionId =
  | 'openShorthand'
  | 'openRecord'
  | 'openCustom'
  | 'openImage'
  | 'advancePhase'
  | 'quickNightNext'
  | 'undoLastEvent'
  | 'commitRecord'
  | 'stepBack'
  | 'skipNightActor'

export type LogShortcutMap = Record<LogShortcutActionId, string>

export interface LogShortcutMeta {
  id: LogShortcutActionId
  scope: LogShortcutScope
  label: string
  description: string
}

export const LOG_SHORTCUT_META: readonly LogShortcutMeta[] = [
  {
    id: 'openShorthand',
    scope: 'page',
    label: '唤起单行速记栏',
    description: '在页面顶部呼出单行速记框（同时兼容 Ctrl/⌘ + K）',
  },
  {
    id: 'quickNightNext',
    scope: 'page',
    label: '夜晚下一位 / 白天昨夜死活',
    description: '夜晚一键打开下一位待唤醒角色；白天一键生成「昨夜死活」',
  },
  {
    id: 'openRecord',
    scope: 'page',
    label: '打开「记录」向导',
    description: '打开当前阶段的「添加记录」向导弹窗',
  },
  {
    id: 'openCustom',
    scope: 'page',
    label: '打开「自定义文本」',
    description: '打开当前阶段的自定义文本录入弹窗',
  },
  {
    id: 'openImage',
    scope: 'page',
    label: '打开「图片」',
    description: '打开当前阶段的图片附记录入弹窗',
  },
  {
    id: 'advancePhase',
    scope: 'page',
    label: '进入「下一阶段」',
    description: '立即推进到下一游戏阶段（夜 ↔ 日）',
  },
  {
    id: 'undoLastEvent',
    scope: 'page',
    label: '撤销刚写入的记录',
    description: '一键撤回最近一条刚刚写入本局的日志（焦点不在输入框时生效）',
  },
  {
    id: 'commitRecord',
    scope: 'composer',
    label: '弹窗内写入当前记录',
    description: '在「添加记录 / 自定义 / 图片」弹窗内立即写入（输入框内同样可用）',
  },
  {
    id: 'stepBack',
    scope: 'composer',
    label: '弹窗内返回上一级',
    description: '未聚焦输入框时返回上一个录单步骤',
  },
  {
    id: 'skipNightActor',
    scope: 'composer',
    label: '夜序连录跳过此位',
    description: '在夜序连录模式下跳过当前角色，直接切换至下一位待唤醒角色',
  },
] as const

export const DEFAULT_LOG_SHORTCUTS: LogShortcutMap = {
  openShorthand: '/',
  quickNightNext: 'g',
  openRecord: 'r',
  openCustom: 'c',
  openImage: 'i',
  advancePhase: 'n',
  undoLastEvent: 'Mod+z',
  commitRecord: 'Mod+Enter',
  stepBack: 'Backspace',
  skipNightActor: 'Alt+s',
}

export interface ShortcutKeyboardEventLike {
  key: string
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
  shiftKey?: boolean
  isComposing?: boolean
  keyCode?: number
}

const MODIFIER_ONLY_KEYS = new Set([
  'Control',
  'Meta',
  'Alt',
  'Shift',
  'CapsLock',
  'NumLock',
  'ScrollLock',
])

const SPECIAL_KEY_CANONICAL: Record<string, string> = {
  enter: 'Enter',
  return: 'Enter',
  backspace: 'Backspace',
  tab: 'Tab',
  escape: 'Escape',
  esc: 'Escape',
  ' ': 'Space',
  space: 'Space',
  spacebar: 'Space',
  delete: 'Delete',
  del: 'Delete',
  arrowup: 'ArrowUp',
  arrowdown: 'ArrowDown',
  arrowleft: 'ArrowLeft',
  arrowright: 'ArrowRight',
}

function canonicalKeyName(rawKey: string): string | null {
  const trimmed = rawKey.trim()
  if (!trimmed) return null
  if (MODIFIER_ONLY_KEYS.has(trimmed)) return null
  const lower = trimmed.toLowerCase()
  if (SPECIAL_KEY_CANONICAL[lower]) return SPECIAL_KEY_CANONICAL[lower]
  if (trimmed === '?') return '?'
  if (/^f([1-9]|1[0-2])$/i.test(trimmed)) return trimmed.toUpperCase()
  if (trimmed.length === 1) return lower
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1)
}

/** Normalize a shortcut combo string such as `ctrl+enter`, `R`, or `Mod+Z` into canonical form. */
export function normalizeShortcutCombo(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  const trimmed = raw.trim()
  if (!trimmed) return ''
  if (trimmed === '+') return ''
  const parts = trimmed
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean)
  if (parts.length === 0) return ''

  let hasMod = false
  let hasAlt = false
  let hasShift = false
  let mainKey: string | null = null

  for (const part of parts) {
    const lower = part.toLowerCase()
    if (lower === 'mod' || lower === 'ctrl' || lower === 'control' || lower === 'meta' || lower === 'cmd' || lower === 'command') {
      hasMod = true
      continue
    }
    if (lower === 'alt' || lower === 'option') {
      hasAlt = true
      continue
    }
    if (lower === 'shift') {
      hasShift = true
      continue
    }
    mainKey = canonicalKeyName(part)
  }

  if (!mainKey) return ''
  // Escape is reserved globally for modal dismissal.
  if (mainKey === 'Escape') return ''

  const tokens: string[] = []
  if (hasMod) tokens.push('Mod')
  if (hasAlt) tokens.push('Alt')
  if (hasShift && !/^[?!@#$%^&*()_+{}|:"<>~]$/.test(mainKey)) {
    tokens.push('Shift')
  }
  tokens.push(mainKey)
  return tokens.join('+')
}

export function normalizeLogShortcuts(raw: unknown): LogShortcutMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_LOG_SHORTCUTS }
  }
  const obj = raw as Record<string, unknown>
  const next: LogShortcutMap = { ...DEFAULT_LOG_SHORTCUTS }
  for (const meta of LOG_SHORTCUT_META) {
    if (Object.prototype.hasOwnProperty.call(obj, meta.id)) {
      const value = obj[meta.id]
      if (typeof value === 'string') {
        next[meta.id] = normalizeShortcutCombo(value)
      }
    }
  }
  return next
}

/** Convert a live DOM KeyboardEvent into a canonical shortcut string, or null for pure modifiers / IME composition. */
export function eventToShortcutCombo(e: ShortcutKeyboardEventLike): string | null {
  if (e.isComposing || e.keyCode === 229) return null
  const mainKey = canonicalKeyName(e.key)
  if (!mainKey || mainKey === 'Escape') return null

  const hasMod = Boolean(e.ctrlKey || e.metaKey)
  const hasAlt = Boolean(e.altKey)
  const hasShift = Boolean(e.shiftKey)

  const tokens: string[] = []
  if (hasMod) tokens.push('Mod')
  if (hasAlt) tokens.push('Alt')
  if (
    hasShift &&
    (hasMod || hasAlt || mainKey.length > 1) &&
    !/^[?!@#$%^&*()_+{}|:"<>~]$/.test(mainKey)
  ) {
    tokens.push('Shift')
  }
  tokens.push(mainKey)
  return tokens.join('+')
}

export function matchesShortcutEvent(
  e: ShortcutKeyboardEventLike,
  combo: string,
): boolean {
  if (!combo) return false
  const normalized = normalizeShortcutCombo(combo)
  if (!normalized) return false
  const actual = eventToShortcutCombo(e)
  return actual !== null && actual === normalized
}

export function formatShortcutLabel(combo: string, isMac = false): string {
  const normalized = normalizeShortcutCombo(combo)
  if (!normalized) return '未绑定'
  return normalized
    .split('+')
    .map((part) => {
      if (part === 'Mod') return isMac ? '⌘' : 'Ctrl'
      if (part === 'Alt') return isMac ? '⌥' : 'Alt'
      if (part === 'Shift') return isMac ? '⇧' : 'Shift'
      if (part === 'Enter') return '↵'
      if (part === 'Backspace') return '⌫'
      if (part === 'Space') return 'Space'
      if (part.length === 1) return part.toUpperCase()
      return part
    })
    .join(isMac ? '' : '+')
}

export interface ShortcutConflict {
  scope: LogShortcutScope
  combo: string
  actionIds: LogShortcutActionId[]
}

/** Detect duplicate shortcut bindings within the same scope (`page` or `composer`). */
export function detectShortcutConflicts(
  shortcuts: LogShortcutMap,
): ShortcutConflict[] {
  const byScopeAndCombo = new Map<string, LogShortcutActionId[]>()
  for (const meta of LOG_SHORTCUT_META) {
    const combo = normalizeShortcutCombo(shortcuts[meta.id])
    if (!combo) continue
    const key = `${meta.scope}:${combo}`
    const list = byScopeAndCombo.get(key) ?? []
    list.push(meta.id)
    byScopeAndCombo.set(key, list)
  }

  const conflicts: ShortcutConflict[] = []
  for (const [key, actionIds] of byScopeAndCombo.entries()) {
    if (actionIds.length < 2) continue
    const colonIdx = key.indexOf(':')
    const scope = key.slice(0, colonIdx) as LogShortcutScope
    const combo = key.slice(colonIdx + 1)
    conflicts.push({ scope, combo, actionIds })
  }
  return conflicts
}

export function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false
  const el = target as {
    tagName?: unknown
    isContentEditable?: unknown
  }
  if (el.isContentEditable === true) return true
  if (typeof el.tagName !== 'string') return false
  const tag = el.tagName.toUpperCase()
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}
