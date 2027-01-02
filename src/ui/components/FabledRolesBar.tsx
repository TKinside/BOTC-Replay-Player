import { useEffect, useId, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, useIsPresent } from 'motion/react'
import type { RoleDef } from '@/domain'
import {
  listOfficialSpecialFabledRoles,
  listScriptFabledRoles,
} from '@/lib/grimoireSetup'
import { getRoleMentionSearchNames, localizeRoleDef } from '@/lib/roleLocalization'
import { useLocale } from '../hooks/useLocale'
import { GrimoireDialogSurface } from './motion/GrimoireDialog'
import { RoleIcon } from './RoleIcon'

interface FabledRolesBarProps {
  roles: readonly RoleDef[]
  fabledRoleIds: readonly string[]
  disabled?: boolean
  embedded?: boolean
  onChangeFabled: (nextRoleIds: string[]) => void
  onWriteToSetup?: () => void
}

function FabledRolePickerDialog({
  scriptFabled,
  officialSpecial,
  selectedIds,
  onToggleRole,
  onClose,
}: {
  scriptFabled: readonly RoleDef[]
  officialSpecial: readonly RoleDef[]
  selectedIds: readonly string[]
  onToggleRole: (roleId: string) => void
  onClose: () => void
}) {
  const { t } = useLocale()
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

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
  const scriptIdSet = useMemo(
    () => new Set(scriptFabled.map((r) => r.id)),
    [scriptFabled],
  )

  const matchesQuery = (role: RoleDef, cleanQ: string): boolean => {
    if (!cleanQ) return true
    if (
      getRoleMentionSearchNames(role).some((name) =>
        name.toLowerCase().includes(cleanQ),
      )
    ) {
      return true
    }
    return Boolean(role.ability?.toLowerCase().includes(cleanQ))
  }

  const groups = useMemo(() => {
    const cleanQ = query.trim().toLowerCase()
    const inScript = scriptFabled.filter((r) => matchesQuery(r, cleanQ))
    const officialFabled = officialSpecial.filter(
      (r) =>
        r.faction === 'fabled' &&
        !scriptIdSet.has(r.id) &&
        matchesQuery(r, cleanQ),
    )
    const officialLoric = officialSpecial.filter(
      (r) =>
        r.faction === 'loric' &&
        !scriptIdSet.has(r.id) &&
        matchesQuery(r, cleanQ),
    )
    return (
      [
        { key: 'script' as const, list: inScript },
        { key: 'official-fabled' as const, list: officialFabled },
        { key: 'official-loric' as const, list: officialLoric },
      ] as const
    ).filter((g) => g.list.length > 0)
  }, [query, scriptFabled, officialSpecial, scriptIdSet])

  const groupLabels: Record<'script' | 'official-fabled' | 'official-loric', string> = {
    script: t('editor:fabled.groupScript'),
    'official-fabled': t('editor:fabled.groupOfficialFabled'),
    'official-loric': t('editor:fabled.groupOfficialLoric'),
  }

  return (
    <GrimoireDialogSurface
      variant="center"
      zIndexClass="z-50"
      ariaLabelledBy={titleId}
      onBackdropClick={() => {
        if (isPresent) onClose()
      }}
      panelClassName="grimoire-card flex max-h-[82dvh] w-full max-w-lg flex-col overflow-hidden p-4 shadow-xl"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] pb-2.5">
        <div className="min-w-0">
          <h3
            id={titleId}
            className="font-manuscript text-sm font-semibold text-[var(--ink)]"
          >
            {t('editor:fabled.pickerTitle')}
          </h3>
          <p className="text-[11px] text-[var(--ink-muted)]">
            {t('editor:fabled.pickerSubtitle')}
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
          data-testid="fabled-picker-search-input"
          placeholder={t('editor:fabled.searchPlaceholder')}
          aria-label={t('editor:fabled.searchPlaceholder')}
          className="min-h-8 min-w-0 flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
        />
      </div>

      <div className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
        {groups.length === 0 ? (
          <p className="py-6 text-center text-xs text-[var(--ink-muted)]">
            {t('editor:fabled.emptySearch')}
          </p>
        ) : (
          groups.map((group) => (
            <div key={group.key} className="space-y-1.5">
              <p className="text-[11px] font-medium text-[var(--ink-muted)]">
                {groupLabels[group.key]} ({group.list.length})
              </p>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {group.list.map((role) => {
                  const selected = selectedSet.has(role.id)
                  const isLoric = role.faction === 'loric'
                  return (
                    <button
                      key={role.id}
                      type="button"
                      aria-pressed={selected}
                      data-testid={`fabled-picker-option-${role.id}`}
                      title={
                        role.ability ? `${role.name}：${role.ability}` : role.name
                      }
                      onClick={() => onToggleRole(role.id)}
                      className={`flex items-start gap-2 rounded-[2px] border px-2 py-1.5 text-left transition-colors ${
                        selected
                          ? 'border-[var(--brass)] bg-[var(--bg-panel)] shadow-xs'
                          : 'border-[var(--line)]/75 bg-[var(--bg-elevated)] hover:border-[var(--brass)]/75'
                      }`}
                    >
                      <RoleIcon role={role} size={24} className="mt-0.5 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className="truncate text-xs font-medium"
                            style={{
                              color: isLoric ? 'var(--crystal)' : '#7A5B22',
                            }}
                          >
                            {role.name}
                          </span>
                          <span className="shrink-0 text-[10px] font-medium text-[var(--ink-muted)]">
                            {selected
                              ? '✓'
                              : isLoric
                                ? t('editor:fabled.badgeLoric')
                                : t('editor:fabled.badgeFabled')}
                          </span>
                        </div>
                        {role.ability ? (
                          <p className="mt-0.5 line-clamp-2 text-[10.5px] leading-snug text-[var(--ink-muted)]">
                            {role.ability}
                          </p>
                        ) : null}
                      </div>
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

/**
 * Compact parchment bar for configuring match Fabled / Loric roles, aligned
 * with `DemonBluffsBar` styling and supporting 1-click Setup logging with abilities.
 */
export function FabledRolesBar({
  roles,
  fabledRoleIds,
  disabled = false,
  embedded = false,
  onChangeFabled,
  onWriteToSetup,
}: FabledRolesBarProps) {
  const { locale, t } = useLocale()
  const [pickerOpen, setPickerOpen] = useState(false)

  const scriptFabled = useMemo(
    () => listScriptFabledRoles(roles, locale),
    [roles, locale],
  )
  const officialSpecial = useMemo(
    () => listOfficialSpecialFabledRoles(locale),
    [locale],
  )

  const roleById = useMemo(() => {
    const map = new Map<string, RoleDef>()
    for (const r of officialSpecial) map.set(r.id, r)
    for (const r of roles) {
      if (!map.has(r.id)) map.set(r.id, localizeRoleDef(r, locale))
    }
    for (const r of scriptFabled) map.set(r.id, r)
    return map
  }, [officialSpecial, roles, scriptFabled, locale])

  const selectedRoles = useMemo(
    () =>
      fabledRoleIds
        .map((id) => roleById.get(id))
        .filter((r): r is RoleDef => Boolean(r)),
    [fabledRoleIds, roleById],
  )

  function handleToggleRole(roleId: string) {
    if (fabledRoleIds.includes(roleId)) {
      onChangeFabled(fabledRoleIds.filter((id) => id !== roleId))
    } else {
      onChangeFabled([...fabledRoleIds, roleId])
    }
  }

  function handleRemoveRole(roleId: string) {
    onChangeFabled(fabledRoleIds.filter((id) => id !== roleId))
  }

  return (
    <>
      <section
        data-testid="fabled-roles-bar"
        className={
          embedded
            ? 'flex flex-col gap-1.5'
            : 'grimoire-sheet flex flex-col gap-1.5 px-3.5 py-2'
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="size-1.5 rotate-45 bg-[var(--brass)]"
            />
            <span className="text-xs font-semibold text-[var(--ink)]">
              {t('editor:fabled.title')}
            </span>
            {selectedRoles.length > 0 ? (
              <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-muted)] tabular-nums">
                {selectedRoles.length}
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={disabled}
              data-testid="fabled-roles-add-btn"
              onClick={() => setPickerOpen(true)}
              className="btn-ghost min-h-7 border border-[var(--line)]/85 px-2 text-[11px] font-medium text-[var(--ink)] hover:border-[var(--brass)]"
            >
              {t('editor:fabled.addBtn')}
            </button>
            {selectedRoles.length > 0 && onWriteToSetup ? (
              <button
                type="button"
                disabled={disabled}
                data-testid="fabled-roles-write-setup-btn"
                onClick={onWriteToSetup}
                className="btn-secondary min-h-7 px-2.5 text-[11px] font-medium"
              >
                {t('editor:fabled.writeToSetupBtn')}
              </button>
            ) : null}
          </div>
        </div>

        {selectedRoles.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {selectedRoles.map((role) => {
              const isLoric = role.faction === 'loric'
              const tooltipText = role.ability
                ? `${role.name}：${role.ability}`
                : role.name
              return (
                <div
                  key={role.id}
                  data-testid={`fabled-role-chip-${role.id}`}
                  title={tooltipText}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] py-1 pr-1 pl-1.5"
                >
                  <RoleIcon role={role} size={20} className="shrink-0" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <span
                        className="truncate text-xs font-medium"
                        style={{
                          color: isLoric ? 'var(--crystal)' : '#7A5B22',
                        }}
                      >
                        {role.name}
                      </span>
                      <span
                        className={`shrink-0 rounded-[2px] border px-1 py-px text-[9px] font-medium leading-none ${
                          isLoric
                            ? 'border-[var(--crystal)]/40 bg-[var(--crystal)]/10 text-[var(--crystal)]'
                            : 'border-[var(--brass)]/45 bg-[var(--brass)]/12 text-[#7A5B22]'
                        }`}
                      >
                        {isLoric
                          ? t('editor:fabled.badgeLoric')
                          : t('editor:fabled.badgeFabled')}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={disabled}
                    aria-label={t('editor:fabled.removeAria', {
                      role: role.name,
                    })}
                    data-testid={`fabled-role-remove-${role.id}`}
                    onClick={() => handleRemoveRole(role.id)}
                    className="inline-flex size-4 shrink-0 items-center justify-center rounded text-xs text-[var(--ink-muted)] hover:bg-[var(--bg-deep)] hover:text-[var(--danger)]"
                  >
                    ×
                  </button>
                </div>
              )
            })}
          </div>
        ) : (
          <p className="text-[11px] text-[var(--ink-muted)]">
            {t('editor:fabled.emptyHint')}
          </p>
        )}
      </section>

      {typeof document !== 'undefined'
        ? createPortal(
            <AnimatePresence>
              {pickerOpen ? (
                <FabledRolePickerDialog
                  key="fabled-role-picker-dialog"
                  scriptFabled={scriptFabled}
                  officialSpecial={officialSpecial}
                  selectedIds={fabledRoleIds}
                  onToggleRole={handleToggleRole}
                  onClose={() => setPickerOpen(false)}
                />
              ) : null}
            </AnimatePresence>,
            document.body,
          )
        : null}
    </>
  )
}
