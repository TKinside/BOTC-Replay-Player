import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react'
import type { RoleDef } from '@/domain'
import {
  activeComposerMentionAt,
  filterPlayersForMention,
  filterRolesForMention,
  insertMention,
  insertPlayerMention,
  resolvePlayerMentionColor,
  type PlayerWithAlignment,
} from '@/lib/customTextCompose'
import { FACTION_LABEL } from '../lib/factionColor'
import { RoleIcon } from './RoleIcon'

type Props = {
  value: string
  onChange: (value: string) => void
  roles: readonly RoleDef[]
  players?: readonly PlayerWithAlignment[]
  rows?: number
  placeholder?: string
  className?: string
  autoFocus?: boolean
  'aria-label'?: string
}

type MentionSuggestion =
  | { kind: 'role'; role: RoleDef }
  | { kind: 'player'; player: PlayerWithAlignment; role?: RoleDef }

/**
 * Textarea that offers script-role autocomplete after `@` and player
 * autocomplete after `&`.
 */
export function RoleMentionInput({
  value,
  onChange,
  roles,
  players = [],
  rows = 3,
  placeholder,
  className = '',
  autoFocus,
  'aria-label': ariaLabel,
}: Props) {
  const listId = useId()
  const taRef = useRef<HTMLTextAreaElement>(null)
  const [cursor, setCursor] = useState(0)
  const [dismissedKey, setDismissedKey] = useState<string | null>(null)
  const [highlight, setHighlight] = useState(0)
  const pendingCursor = useRef<number | null>(null)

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

  useLayoutEffect(() => {
    if (pendingCursor.current == null || !taRef.current) return
    const pos = pendingCursor.current
    pendingCursor.current = null
    taRef.current.focus()
    taRef.current.setSelectionRange(pos, pos)
    setCursor(pos)
  }, [value])

  function applySuggestion(item: MentionSuggestion) {
    const next =
      item.kind === 'role'
        ? insertMention(value, cursor, item.role.name)
        : insertPlayerMention(value, cursor, item.player.name)
    if (next.value === value) {
      pendingCursor.current = null
      if (taRef.current) {
        taRef.current.focus()
        taRef.current.setSelectionRange(next.cursor, next.cursor)
      }
      setCursor(next.cursor)
    } else {
      pendingCursor.current = next.cursor
      onChange(next.value)
    }
    // Keep the completed `@角色名` or `&玩家名` from re-opening the picker until typed again.
    const after = activeComposerMentionAt(next.value, next.cursor)
    setDismissedKey(
      after
        ? `${after.kind}:${after.start}:${after.query}`
        : `applied:${item.kind}:${item.kind === 'role' ? item.role.id : item.player.id}`,
    )
    setHighlight(0)
  }

  function syncCursorFromEvent(el: HTMLTextAreaElement) {
    setCursor(el.selectionStart ?? 0)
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

  return (
    <div className="relative">
      <textarea
        ref={taRef}
        autoFocus={autoFocus}
        className={className}
        rows={rows}
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel}
        aria-autocomplete="list"
        aria-controls={open ? listId : undefined}
        aria-expanded={open && suggestions.length > 0}
        onChange={(e) => {
          pendingCursor.current = null
          onChange(e.target.value)
          setCursor(e.target.selectionStart ?? e.target.value.length)
        }}
        onKeyDown={onKeyDown}
        onClick={(e) => syncCursorFromEvent(e.currentTarget)}
        onKeyUp={(e) => syncCursorFromEvent(e.currentTarget)}
        onSelect={(e) => syncCursorFromEvent(e.currentTarget)}
      />
      {open && suggestions.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          aria-label={active?.kind === 'player' ? '引用玩家' : '引用角色'}
          className="absolute bottom-full left-0 z-10 mb-1 max-h-48 w-full overflow-y-auto rounded-md border border-[var(--line)] bg-[var(--bg-panel)] py-1 shadow-lg"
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
                      applySuggestion(item)
                    }}
                    onMouseEnter={() => setHighlight(i)}
                  >
                    <RoleIcon role={role} size={20} />
                    <span className="min-w-0 flex-1 truncate">{role.name}</span>
                    <span className="shrink-0 text-[10px] text-[var(--ink-muted)]">
                      {FACTION_LABEL[role.faction] ?? role.faction}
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
                    applySuggestion(item)
                  }}
                  onMouseEnter={() => setHighlight(i)}
                >
                  <span className="w-7 shrink-0 text-xs tabular-nums text-[var(--ink-muted)]">
                    {player.seatIndex + 1}号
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
                    {role ? role.name : '未分配'}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
