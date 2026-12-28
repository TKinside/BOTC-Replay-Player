import {
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import type { RoleDef } from '@/domain'
import {
  activeComposerMentionAt,
  activeTextColorInRange,
  applyTextColorToRange,
  clearTextColorInRange,
  filterPlayersForMention,
  filterRolesForMention,
  getTextColorPresets,
  hasTextColorInRange,
  insertMention,
  insertPlayerMention,
  normalizeTextColorHex,
  resolvePlayerMentionColor,
  stripTextColorMarkup,
  type PlayerWithAlignment,
} from '@/lib/customTextCompose'
import { localizeRoleName } from '@/lib/roleLocalization'
import { useLocale } from '../hooks/useLocale'
import { getFactionLabel } from '../lib/factionColor'
import { RoleIcon } from './RoleIcon'

type Props = {
  id?: string
  value: string
  onChange: (value: string) => void
  roles: readonly RoleDef[]
  players?: readonly PlayerWithAlignment[]
  rows?: number
  placeholder?: string
  className?: string
  autoFocus?: boolean
  maxLength?: number
  textareaRef?: RefObject<HTMLTextAreaElement | null>
  portalZIndexClass?: string
  'data-testid'?: string
  'aria-label'?: string
}

type MentionSuggestion =
  | { kind: 'role'; role: RoleDef }
  | { kind: 'player'; player: PlayerWithAlignment; role?: RoleDef }

type SelectionRange = { start: number; end: number }

/**
 * Textarea that offers script-role autocomplete after `@`, player
 * autocomplete after `#`, and a floating swatch bar on non-empty text selection.
 */
export function RoleMentionInput({
  id,
  value,
  onChange,
  roles,
  players = [],
  rows = 3,
  placeholder,
  className = '',
  autoFocus,
  maxLength,
  textareaRef,
  portalZIndexClass = 'z-[70]',
  'data-testid': dataTestId,
  'aria-label': ariaLabel,
}: Props) {
  const { locale, t } = useLocale()
  const colorPresets = getTextColorPresets(locale)
  const listId = useId()
  const taRef = useRef<HTMLTextAreaElement>(null)
  const setTextareaRef = useCallback(
    (node: HTMLTextAreaElement | null) => {
      taRef.current = node
      if (textareaRef) textareaRef.current = node
    },
    [textareaRef],
  )
  const colorInputRef = useRef<HTMLInputElement>(null)
  const colorBarRef = useRef<HTMLDivElement>(null)
  const mentionListRef = useRef<HTMLUListElement>(null)
  const [selection, setSelection] = useState<SelectionRange>({
    start: 0,
    end: 0,
  })
  const [focused, setFocused] = useState(Boolean(autoFocus))
  const [customPickerActive, setCustomPickerActive] = useState(false)
  const [customColorHex, setCustomColorHex] = useState(
    colorPresets[0]!.hex,
  )
  const [dismissedKey, setDismissedKey] = useState<string | null>(null)
  const [highlight, setHighlight] = useState(0)
  const pendingSelection = useRef<SelectionRange | null>(null)
  const pendingFocus = useRef(true)
  const lockedRangeRef = useRef<SelectionRange | null>(null)

  const cursor = selection.start

  const roleById = useMemo(
    () => new Map(roles.map((r) => [r.id, r])),
    [roles],
  )

  const active = activeComposerMentionAt(value, cursor)
  const mentionKey = active
    ? `${active.kind}:${active.start}:${active.query}`
    : null
  const open = Boolean(active) && mentionKey !== dismissedKey

  const suggestions: MentionSuggestion[] = !open || !active
    ? []
    : active.kind === 'role'
      ? filterRolesForMention(roles, active.query)
          .slice(0, 8)
          .map((role) => ({ kind: 'role' as const, role }))
      : filterPlayersForMention(players, active.query, roles)
          .slice(0, 20)
          .map((player) => ({
            kind: 'player' as const,
            player,
            role: player.roleId ? roleById.get(player.roleId) : undefined,
          }))

  const activeHighlight =
    suggestions.length === 0 ? 0 : highlight % suggestions.length

  const mentionDropdownOpen = open && suggestions.length > 0
  const selectedRaw = value.slice(selection.start, selection.end)
  const hasNonEmptySelection =
    selection.end > selection.start &&
    stripTextColorMarkup(selectedRaw).trim().length > 0
  const showColorBar =
    !mentionDropdownOpen &&
    hasNonEmptySelection &&
    (focused || customPickerActive)
  const selectionHasColor =
    showColorBar &&
    hasTextColorInRange(value, selection.start, selection.end)
  const currentSpanColor = showColorBar
    ? activeTextColorInRange(value, selection.start, selection.end)
    : undefined

  useLayoutEffect(() => {
    if (!pendingSelection.current || !taRef.current) return
    const nextSel = pendingSelection.current
    const shouldFocus = pendingFocus.current
    pendingSelection.current = null
    pendingFocus.current = true
    if (shouldFocus && !customPickerActive) {
      taRef.current.focus()
    }
    taRef.current.setSelectionRange(nextSel.start, nextSel.end)
    setSelection(nextSel)
  }, [value, customPickerActive])

  useLayoutEffect(() => {
    if (!mentionDropdownOpen && !showColorBar) return

    const updatePosition = () => {
      const ta = taRef.current
      const pop = mentionDropdownOpen
        ? mentionListRef.current
        : showColorBar
          ? colorBarRef.current
          : null
      if (!ta || !pop) return

      const rect = ta.getBoundingClientRect()
      const gap = 6
      if (mentionDropdownOpen) {
        pop.style.width = `${rect.width}px`
      } else {
        const clampedMaxLeft = Math.max(8, Math.min(rect.left, window.innerWidth - 208))
        pop.style.maxWidth = `${Math.max(200, window.innerWidth - clampedMaxLeft - 8)}px`
      }
      const popWidth = mentionDropdownOpen
        ? rect.width
        : Math.min(pop.offsetWidth || 320, Math.max(200, window.innerWidth - 16))
      const clampedLeft = Math.max(
        8,
        Math.min(rect.left, window.innerWidth - popWidth - 8),
      )
      const popHeight = pop.offsetHeight || (mentionDropdownOpen ? 192 : 34)
      const spaceAbove = rect.top - 8
      const spaceBelow = window.innerHeight - rect.bottom - 8
      const placeBelow = spaceAbove < popHeight + gap && spaceBelow > spaceAbove
      const top = placeBelow
        ? Math.min(window.innerHeight - popHeight - 8, rect.bottom + gap)
        : Math.max(8, rect.top - popHeight - gap)

      pop.style.left = `${clampedLeft}px`
      pop.style.top = `${top}px`
    }

    updatePosition()
    let rafId: number | null = null
    const scheduleUpdate = () => {
      if (rafId !== null) return
      rafId = window.requestAnimationFrame(() => {
        rafId = null
        updatePosition()
      })
    }
    window.addEventListener('scroll', scheduleUpdate, {
      capture: true,
      passive: true,
    })
    window.addEventListener('resize', scheduleUpdate, { passive: true })
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId)
      window.removeEventListener('scroll', scheduleUpdate, true)
      window.removeEventListener('resize', scheduleUpdate)
    }
  }, [mentionDropdownOpen, showColorBar, suggestions.length, selectionHasColor])

  function applySuggestion(item: MentionSuggestion) {
    const next =
      item.kind === 'role'
        ? insertMention(value, cursor, localizeRoleName(item.role, locale))
        : insertPlayerMention(value, cursor, item.player.name)
    const nextSel = { start: next.cursor, end: next.cursor }
    if (next.value === value) {
      pendingSelection.current = null
      if (taRef.current) {
        taRef.current.focus()
        taRef.current.setSelectionRange(nextSel.start, nextSel.end)
      }
      setSelection(nextSel)
    } else {
      pendingSelection.current = nextSel
      pendingFocus.current = true
      onChange(next.value)
    }
    // Keep the completed `@角色名` or `#玩家名` from re-opening the picker until typed again.
    const after = activeComposerMentionAt(next.value, next.cursor)
    setDismissedKey(
      after
        ? `${after.kind}:${after.start}:${after.query}`
        : `applied:${item.kind}:${item.kind === 'role' ? item.role.id : item.player.id}`,
    )
    setHighlight(0)
  }

  function applyColor(hex: string, keepPickerFocus = false) {
    const range = keepPickerFocus
      ? (lockedRangeRef.current ?? selection)
      : selection
    const next = applyTextColorToRange(value, range.start, range.end, hex)
    const nextSel = { start: next.start, end: next.end }
    if (keepPickerFocus) {
      lockedRangeRef.current = nextSel
    }
    if (next.value === value) {
      pendingSelection.current = null
      if (taRef.current) {
        if (!keepPickerFocus) taRef.current.focus()
        taRef.current.setSelectionRange(nextSel.start, nextSel.end)
      }
      setSelection(nextSel)
      return
    }
    pendingSelection.current = nextSel
    pendingFocus.current = !keepPickerFocus
    onChange(next.value)
  }

  function clearSelectedColor() {
    const range = lockedRangeRef.current ?? selection
    const next = clearTextColorInRange(value, range.start, range.end)
    const nextSel = { start: next.start, end: next.end }
    if (next.value === value) {
      pendingSelection.current = null
      if (taRef.current) {
        taRef.current.focus()
        taRef.current.setSelectionRange(nextSel.start, nextSel.end)
      }
      setSelection(nextSel)
      return
    }
    pendingSelection.current = nextSel
    pendingFocus.current = true
    onChange(next.value)
  }

  function syncSelectionFromEvent(el: HTMLTextAreaElement) {
    const start = el.selectionStart ?? 0
    const end = el.selectionEnd ?? start
    setSelection((prev) =>
      prev.start === start && prev.end === end ? prev : { start, end },
    )
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (!open || suggestions.length === 0) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setHighlight((h) => (h + 1) % suggestions.length)
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHighlight((h) => (h - 1 + suggestions.length) % suggestions.length)
      return
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault()
      const item = suggestions[activeHighlight]
      if (item) applySuggestion(item)
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      if (mentionKey) setDismissedKey(mentionKey)
    }
  }

  const portalRoot = typeof document !== 'undefined' ? document.body : null

  return (
    <div className="relative w-full">
      <textarea
        id={id}
        ref={setTextareaRef}
        autoFocus={autoFocus}
        maxLength={maxLength}
        data-testid={dataTestId}
        className={className}
        rows={rows}
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel}
        aria-autocomplete="list"
        aria-controls={open ? listId : undefined}
        aria-expanded={mentionDropdownOpen}
        onChange={(e) => {
          pendingSelection.current = null
          lockedRangeRef.current = null
          onChange(e.target.value)
          const start = e.target.selectionStart ?? e.target.value.length
          const end = e.target.selectionEnd ?? start
          setSelection({ start, end })
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false)
        }}
        onKeyDown={onKeyDown}
        onClick={(e) => syncSelectionFromEvent(e.currentTarget)}
        onKeyUp={(e) => syncSelectionFromEvent(e.currentTarget)}
        onSelect={(e) => syncSelectionFromEvent(e.currentTarget)}
      />
      {showColorBar &&
        portalRoot &&
        createPortal(
          <div
            ref={colorBarRef}
            data-testid="text-color-toolbar"
            role="toolbar"
            aria-label={t('composer:mentionInput.colorBarAria')}
            className={`fixed ${portalZIndexClass} flex max-w-full flex-wrap items-center gap-1.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1.5 shadow-md`}
            onPointerDown={(e) => {
              e.preventDefault()
              e.stopPropagation()
            }}
            onMouseDown={(e) => {
              e.preventDefault()
              e.stopPropagation()
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <span className="text-[11px] text-[var(--ink-muted)] select-none">
              {t('composer:mentionInput.textColorLabel')}
            </span>
            {colorPresets.map((preset) => {
              const isActive = currentSpanColor === preset.hex
              return (
                <button
                  key={preset.hex}
                  type="button"
                  data-testid={`text-color-preset-${preset.hex}`}
                  title={`${preset.label} (${preset.hex})`}
                  aria-label={t('composer:mentionInput.setColorAria', {
                    label: preset.label,
                  })}
                  aria-pressed={isActive}
                  className={`size-5 shrink-0 rounded-full border transition hover:scale-110 touch-manipulation ${
                    isActive
                      ? 'ring-2 ring-[var(--brass)] ring-offset-1 border-[var(--ink)]'
                      : 'border-black/20'
                  }`}
                  style={{ backgroundColor: preset.hex }}
                  onPointerDown={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                  }}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                  }}
                  onClick={(e) => {
                    e.stopPropagation()
                    applyColor(preset.hex)
                  }}
                />
              )
            })}
            <span
              aria-hidden="true"
              className="mx-0.5 h-3.5 w-px bg-[var(--line)]"
            />
            <button
              type="button"
              data-testid="text-color-custom-btn"
              title={t('composer:mentionInput.customColorTitle')}
              aria-label={t('composer:mentionInput.customColorTitle')}
              className="inline-flex h-6 items-center gap-1 rounded border border-[var(--line)] bg-[var(--bg-panel)] px-1.5 text-[11px] font-medium text-[var(--ink)] transition hover:border-[var(--brass)] touch-manipulation"
              onPointerDown={(e) => {
                e.preventDefault()
                e.stopPropagation()
              }}
              onMouseDown={(e) => {
                e.preventDefault()
                e.stopPropagation()
              }}
              onClick={(e) => {
                e.stopPropagation()
                lockedRangeRef.current = selection
                setCustomPickerActive(true)
                colorInputRef.current?.click()
              }}
            >
              <span
                aria-hidden="true"
                className="size-3 rounded-full border border-black/20"
                style={{
                  backgroundColor: currentSpanColor ?? customColorHex,
                }}
              />
              <span>{t('composer:mentionInput.customColor')}</span>
            </button>
            <input
              ref={colorInputRef}
              data-testid="text-color-custom-input"
              type="color"
              tabIndex={-1}
              aria-label={t('composer:mentionInput.customColorValueAria')}
              value={currentSpanColor ?? customColorHex}
              className="pointer-events-none absolute h-0 w-0 opacity-0"
              onFocus={() => {
                if (!lockedRangeRef.current) {
                  lockedRangeRef.current = selection
                }
                setCustomPickerActive(true)
              }}
              onChange={(e) => {
                const hex = normalizeTextColorHex(e.target.value)
                if (!hex) return
                setCustomColorHex(hex)
                applyColor(hex, true)
              }}
              onBlur={() => {
                setCustomPickerActive(false)
                lockedRangeRef.current = null
              }}
            />
            {selectionHasColor && (
              <button
                type="button"
                data-testid="text-color-clear"
                title={t('composer:mentionInput.clearColorTitle')}
                className="inline-flex h-6 items-center rounded border border-[var(--line)] bg-[var(--bg-deep)] px-1.5 text-[11px] font-medium text-[var(--ink-muted)] transition hover:border-[var(--accent)] hover:text-[var(--accent)] touch-manipulation"
                onPointerDown={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                }}
                onMouseDown={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                }}
                onClick={(e) => {
                  e.stopPropagation()
                  clearSelectedColor()
                }}
              >
                {t('composer:mentionInput.clearColor')}
              </button>
            )}
          </div>,
          portalRoot,
        )}
      {mentionDropdownOpen &&
        portalRoot &&
        createPortal(
          <ul
            ref={mentionListRef}
            id={listId}
            role="listbox"
            aria-label={
              active?.kind === 'player'
                ? t('composer:mentionInput.pickerPlayerAria')
                : t('composer:mentionInput.pickerRoleAria')
            }
            className={`fixed ${portalZIndexClass} max-h-48 overflow-y-auto rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] py-1 shadow-lg`}
            onClick={(e) => e.stopPropagation()}
          >
            {suggestions.map((item, i) => {
              if (item.kind === 'role') {
                const { role } = item
                return (
                  <li
                    key={`role-${role.id}`}
                    role="option"
                    aria-selected={i === activeHighlight}
                  >
                    <button
                      type="button"
                      className={`flex min-h-10 w-full items-center gap-2 px-2.5 py-1.5 text-left text-sm touch-manipulation ${
                        i === activeHighlight
                          ? 'bg-[var(--bg-elevated)] text-[var(--accent-soft)]'
                          : 'text-[var(--ink)]'
                      }`}
                      onMouseDown={(e) => {
                        e.preventDefault()
                      }}
                      onClick={(e) => {
                        e.stopPropagation()
                        applySuggestion(item)
                      }}
                      onMouseEnter={() => setHighlight(i)}
                    >
                      <RoleIcon role={role} size={20} />
                      <span className="min-w-0 flex-1 truncate">
                        {localizeRoleName(role, locale)}
                      </span>
                      <span className="shrink-0 text-[10px] text-[var(--ink-muted)]">
                        {getFactionLabel(role.faction, locale)}
                      </span>
                    </button>
                  </li>
                )
              }

              const { player, role } = item
              const playerColor = resolvePlayerMentionColor(
                role,
                player.alignment,
                player.alignmentColor,
              )
              return (
                <li
                  key={`player-${player.id}`}
                  role="option"
                  aria-selected={i === activeHighlight}
                >
                  <button
                    type="button"
                    className={`flex min-h-10 w-full items-center gap-2 px-2.5 py-1.5 text-left text-sm touch-manipulation ${
                      i === activeHighlight
                        ? 'bg-[var(--bg-elevated)] text-[var(--accent-soft)]'
                        : 'text-[var(--ink)]'
                    }`}
                    onMouseDown={(e) => {
                      e.preventDefault()
                    }}
                    onClick={(e) => {
                      e.stopPropagation()
                      applySuggestion(item)
                    }}
                    onMouseEnter={() => setHighlight(i)}
                  >
                    <span className="w-7 shrink-0 text-xs tabular-nums text-[var(--ink-muted)]">
                      {t('composer:mentionInput.seatBadge', {
                        seat: player.seatIndex + 1,
                      })}
                    </span>
                    {role ? (
                      <RoleIcon role={role} size={20} />
                    ) : (
                      <span
                        aria-hidden="true"
                        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--bg-deep)] text-[10px] tabular-nums text-[var(--ink-muted)]"
                      >
                        {player.seatIndex + 1}
                      </span>
                    )}
                    <span
                      className="min-w-0 flex-1 truncate font-medium"
                      style={playerColor ? { color: playerColor } : undefined}
                    >
                      {player.name}
                    </span>
                    <span className="shrink-0 text-[10px] text-[var(--ink-muted)]">
                      {role
                        ? localizeRoleName(role, locale)
                        : t('composer:mentionInput.unassigned')}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>,
          portalRoot,
        )}
    </div>
  )
}
