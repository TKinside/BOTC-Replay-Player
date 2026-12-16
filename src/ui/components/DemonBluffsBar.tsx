import { useEffect, useId, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, useIsPresent } from 'motion/react'
import type { RoleDef } from '@/domain'
import {
  findConflictingBluffRoleIds,
  listEligibleBluffRoles,
} from '@/lib/grimoireSetup'
import { getRoleMentionSearchNames, localizeRoleDef } from '@/lib/roleLocalization'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import { useLocale } from '../hooks/useLocale'
import { getFactionLabel } from '../lib/factionColor'
import { GrimoireDialogSurface } from './motion/GrimoireDialog'
import { RoleIcon } from './RoleIcon'

const BLUFF_SLOT_INDICES = [0, 1, 2] as const

interface DemonBluffsBarProps {
  roles: readonly RoleDef[]
  players: readonly Pick<EffectivePlayer, 'roleId' | 'cognitiveOverrideRoleId'>[]
  bluffRoleIds: readonly string[]
  disabled?: boolean
  embedded?: boolean
  onChangeBluffs: (nextRoleIds: string[]) => void
  onWriteToSetup?: () => void
}

function BluffRolePickerDialog({
  slotIndex,
  roles,
  players,
  currentBluffs,
  onPick,
  onClose,
}: {
  slotIndex: number
  roles: readonly RoleDef[]
  players: readonly Pick<EffectivePlayer, 'roleId' | 'cognitiveOverrideRoleId'>[]
  currentBluffs: readonly string[]
  onPick: (slotIdx: number, roleId: string | null) => void
  onClose: () => void
}) {
  const { locale, t } = useLocale()
  const titleId = useId()
  const isPresent = useIsPresent()
  const [query, setQuery] = useState('')

  useEffect(() => {
    if (!isPresent) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKey)
    }
  }, [isPresent, onClose])

  const eligible = useMemo(
    () => listEligibleBluffRoles(roles, players, locale),
    [roles, players, locale],
  )

  const currentSlotRoleId = currentBluffs[slotIndex]
  const takenOtherSlots = useMemo(() => {
    const out = new Set<string>()
    currentBluffs.forEach((id, idx) => {
      if (idx !== slotIndex && id) out.add(id)
    })
    return out
  }, [currentBluffs, slotIndex])

  const filtered = useMemo(() => {
    const cleanQ = query.trim().toLowerCase()
    return eligible.filter((r) => {
      if (takenOtherSlots.has(r.id)) return false
      if (!cleanQ) return true
      return getRoleMentionSearchNames(r).some((name) =>
        name.toLowerCase().includes(cleanQ),
      )
    })
  }, [eligible, takenOtherSlots, query])

  const townsfolkList = filtered.filter((r) => r.faction === 'townsfolk')
  const outsiderList = filtered.filter((r) => r.faction === 'outsider')

  return (
    <GrimoireDialogSurface
      variant="center"
      zIndexClass="z-50"
      ariaLabelledBy={titleId}
      onBackdropClick={() => {
        if (isPresent) onClose()
      }}
      panelClassName="grimoire-card flex max-h-[82dvh] w-full max-w-md flex-col overflow-hidden p-4 shadow-xl"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] pb-2.5">
        <div className="min-w-0">
          <h3 id={titleId} className="font-manuscript text-sm font-semibold text-[var(--ink)]">
            {t('editor:bluffs.pickerTitle', { index: slotIndex + 1 })}
          </h3>
          <p className="text-[11px] text-[var(--ink-muted)]">
            {t('editor:bluffs.pickerSubtitle')}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="btn-ghost min-h-8 px-2.5 text-xs"
        >
          {t('common:actions.close')}
        </button>
      </div>

      <div className="mt-2.5 flex items-center gap-2">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('editor:bluffs.searchPlaceholder')}
          aria-label={t('editor:bluffs.searchPlaceholder')}
          className="min-h-8 min-w-0 flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
        />
        {currentSlotRoleId && slotIndex !== null ? (
          <button
            type="button"
            data-testid="demon-bluff-clear-slot-btn"
            onClick={() => {
              onPick(slotIndex, null)
              onClose()
            }}
            className="btn-ghost-danger min-h-8 px-2 text-xs text-[var(--danger)]"
          >
            {t('editor:bluffs.clearSlot')}
          </button>
        ) : null}
      </div>

      <div className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
        {filtered.length === 0 ? (
          <p className="py-6 text-center text-xs text-[var(--ink-muted)]">
            {t('editor:bluffs.emptyEligible')}
          </p>
        ) : (
          [
            { key: 'townsfolk' as const, list: townsfolkList },
            { key: 'outsider' as const, list: outsiderList },
          ]
            .filter((g) => g.list.length > 0)
            .map((group) => (
              <div key={group.key} className="space-y-1.5">
                <p className="text-[11px] font-medium text-[var(--ink-muted)]">
                  {getFactionLabel(group.key, locale)} ({group.list.length})
                </p>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {group.list.map((role) => {
                    const selected = role.id === currentSlotRoleId
                    return (
                      <button
                        key={role.id}
                        type="button"
                        data-testid={`demon-bluff-option-${role.id}`}
                        onClick={() => {
                          if (slotIndex !== null) {
                            onPick(slotIndex, role.id)
                          }
                          onClose()
                        }}
                        className={`flex items-center gap-2 rounded-[2px] border px-2 py-1.5 text-left transition-colors ${
                          selected
                            ? 'border-[var(--brass)] bg-[var(--bg-panel)]'
                            : 'border-[var(--line)]/75 bg-[var(--bg-elevated)] hover:border-[var(--brass)]/75'
                        }`}
                      >
                        <RoleIcon role={role} size={24} />
                        <span
                          className="min-w-0 truncate text-xs font-medium"
                          style={{
                            color:
                              role.faction === 'outsider'
                                ? 'var(--crystal)'
                                : 'var(--ink)',
                          }}
                        >
                          {role.name}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            ))
        )}
      </div>
    </GrimoireDialogSurface>
  )
}

/** 3-slot Demon Bluffs bar with in-play conflict hint and 1-click Setup logging. */
export function DemonBluffsBar({
  roles,
  players,
  bluffRoleIds,
  disabled = false,
  embedded = false,
  onChangeBluffs,
  onWriteToSetup,
}: DemonBluffsBarProps) {
  const { locale, t } = useLocale()
  const [editingSlot, setEditingSlot] = useState<number | null>(null)

  const roleById = useMemo(
    () => new Map(roles.map((r) => [r.id, localizeRoleDef(r, locale)])),
    [roles, locale],
  )
  const conflicts = useMemo(
    () => findConflictingBluffRoleIds(bluffRoleIds, players),
    [bluffRoleIds, players],
  )

  function handleSlotPick(slotIdx: number, nextRoleId: string | null) {
    const slots: Array<string | undefined> = [
      bluffRoleIds[0],
      bluffRoleIds[1],
      bluffRoleIds[2],
    ]
    slots[slotIdx] = nextRoleId ?? undefined
    const compact = slots.filter((id): id is string => Boolean(id))
    onChangeBluffs(compact)
  }

  return (
    <>
      <section
        data-testid="demon-bluffs-bar"
        className={
          embedded
            ? 'flex flex-col gap-2'
            : 'grimoire-sheet flex flex-col gap-2 px-3.5 py-2.5'
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="size-1.5 rotate-45 bg-[var(--accent)]"
            />
            <span className="text-xs font-semibold text-[var(--ink)]">
              {t('editor:bluffs.title')}
            </span>
            {conflicts.size > 0 ? (
              <span
                data-testid="demon-bluffs-conflict-badge"
                className="rounded-[2px] border border-[var(--brass)]/70 bg-[var(--bg-deep)] px-1.5 py-0.5 text-[10px] font-medium text-[#8B5E1A]"
              >
                {t('editor:bluffs.inPlayConflictHint', {
                  count: conflicts.size,
                })}
              </span>
            ) : null}
          </div>

          {bluffRoleIds.length > 0 && onWriteToSetup ? (
            <button
              type="button"
              disabled={disabled}
              data-testid="demon-bluffs-write-setup-btn"
              onClick={onWriteToSetup}
              className="btn-secondary min-h-7 px-2.5 text-[11px] font-medium"
            >
              {t('editor:bluffs.writeToSetupBtn')}
            </button>
          ) : null}
        </div>

        <div className={embedded ? 'grid grid-cols-3 gap-1.5' : 'grid grid-cols-3 gap-2'}>
          {BLUFF_SLOT_INDICES.map((slotIdx) => {
            const roleId = bluffRoleIds[slotIdx]
            const role = roleId ? roleById.get(roleId) : undefined
            const hasConflict = Boolean(roleId && conflicts.has(roleId))
            return (
              <div
                key={slotIdx}
                className={`relative flex items-center rounded-[2px] border transition-colors ${
                  hasConflict
                    ? 'border-[var(--brass)] bg-[#F7EEDB]/75'
                    : role
                      ? 'border-[var(--line)] bg-[var(--bg-elevated)]'
                      : 'border-dashed border-[var(--line)]/85 bg-[var(--bg-panel)]/55'
                }`}
              >
                <button
                  type="button"
                  disabled={disabled}
                  data-testid={`demon-bluff-slot-${slotIdx}`}
                  onClick={() => setEditingSlot(slotIdx)}
                  className={
                    embedded
                      ? 'flex min-h-8 min-w-0 flex-1 items-center gap-1.5 px-1.5 py-1 text-left transition-colors hover:bg-[var(--bg-deep)]/45'
                      : 'flex min-h-9 min-w-0 flex-1 items-center gap-2 px-2 py-1 text-left transition-colors hover:bg-[var(--bg-deep)]/45'
                  }
                >
                  {role ? (
                    <>
                      <RoleIcon role={role} size={embedded ? 18 : 22} />
                      <div className="min-w-0 flex-1">
                        <span
                          className="block truncate text-xs font-medium"
                          style={{
                            color:
                              role.faction === 'outsider'
                                ? 'var(--crystal)'
                                : 'var(--ink)',
                          }}
                        >
                          {role.name}
                        </span>
                        {hasConflict ? (
                          <span className="block truncate text-[9px] font-medium text-[#8B5E1A]">
                            {t('editor:bluffs.alreadyInPlay')}
                          </span>
                        ) : null}
                      </div>
                    </>
                  ) : (
                    <span className="w-full truncate text-center text-[11px] text-[var(--ink-muted)]">
                      {t('editor:bluffs.addSlot', { index: slotIdx + 1 })}
                    </span>
                  )}
                </button>
                {role ? (
                  <button
                    type="button"
                    disabled={disabled}
                    aria-label={t('editor:bluffs.clearSlotAria', {
                      role: role.name,
                    })}
                    data-testid={`demon-bluff-remove-${slotIdx}`}
                    onClick={() => handleSlotPick(slotIdx, null)}
                    className={
                      embedded
                        ? 'mr-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded text-[11px] text-[var(--ink-muted)] hover:bg-[var(--bg-deep)] hover:text-[var(--danger)]'
                        : 'mr-1 inline-flex size-5 shrink-0 items-center justify-center rounded text-xs text-[var(--ink-muted)] hover:bg-[var(--bg-deep)] hover:text-[var(--danger)]'
                    }
                  >
                    ×
                  </button>
                ) : null}
              </div>
            )
          })}
        </div>
      </section>

      {typeof document !== 'undefined'
        ? createPortal(
            <AnimatePresence>
              {editingSlot !== null ? (
                <BluffRolePickerDialog
                  key={`bluff-slot-${editingSlot}`}
                  slotIndex={editingSlot}
                  roles={roles}
                  players={players}
                  currentBluffs={bluffRoleIds}
                  onPick={handleSlotPick}
                  onClose={() => setEditingSlot(null)}
                />
              ) : null}
            </AnimatePresence>,
            document.body,
          )
        : null}
    </>
  )
}
