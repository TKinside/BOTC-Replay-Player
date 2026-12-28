import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { animate, useIsPresent } from 'motion/react'
import type { Match, Player, RoleDef } from '@/domain'
import {
  listCognitiveOverrideRoles,
  resolveSeatRoles,
} from '@/lib/cognitiveOverride'
import {
  cycleMatchIndex,
  filterRolesByQuery,
  flattenGroupedRoles,
  groupRolesByFaction,
  shouldAutoCloseAfterRoleAssign,
  shouldAutoFocusRoleSearch,
  shouldShowRoleSearchKeyboardGuide,
} from '@/lib/roleAssignFlow'
import { localizeRoleName, localizeScriptRoles } from '@/lib/roleLocalization'
import { useLocale } from '../hooks/useLocale'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import {
  DIALOG_MOTION_TOKENS,
  resolveSeatStepDirection,
} from '../lib/dialogMotion'
import { getFactionLabel } from '../lib/factionColor'
import { MOTION_EASE } from '../lib/motionPrefs'
import { GrimoireDialogSurface } from './motion/GrimoireDialog'
import { RoleChip } from './RoleChip'
import { RoleIcon } from './RoleIcon'

function canAutoFocusRoleSearch(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return shouldAutoFocusRoleSearch({
    hasFineHoverPointer: window.matchMedia('(hover: hover) and (pointer: fine)')
      .matches,
    hasCoarsePointer: window.matchMedia('(pointer: coarse)').matches,
  })
}

interface PlayerEditorProps {
  match: Match
  player: Player
  /** True when opened via 「批量指派角色」 to auto-advance through unassigned seats. */
  batchMode?: boolean
  /** Remaining unassigned seat count (including current seat) when batchMode is active. */
  batchRemainingCount?: number
  onClose: () => void
  /** Called right after a complete role assignment (triggers auto-close or next seat in batch mode). */
  onCompleteAssign?: (playerId: string) => void
  /** Skip the current seat without assigning in batch mode. */
  onSkipSeat?: (playerId: string) => void
  onRename: (playerId: string, name: string) => void
  onAssignRole: (playerId: string, roleId: string | undefined) => void
  onAssignCognitiveOverride: (
    playerId: string,
    cognitiveOverrideRoleId: string | undefined,
  ) => void
  onClearRoles: (playerId: string) => void
  onRemove: (playerId: string) => void
}

/** Modal editor opened by tapping a seat on the 圆桌 or via 「批量指派角色」. */
export function PlayerEditor({
  match,
  player,
  batchMode = false,
  batchRemainingCount,
  onClose,
  onCompleteAssign,
  onSkipSeat,
  onRename,
  onAssignRole,
  onAssignCognitiveOverride,
  onClearRoles,
  onRemove,
}: PlayerEditorProps) {
  const { locale, t } = useLocale()
  const titleId = useId()
  const overrideCheckboxId = useId()
  const isPresent = useIsPresent()
  const motionOn = useMotionEnabled()
  const panelRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const onCloseRef = useRef(onClose)
  const onRenameRef = useRef(onRename)
  const renameTimerRef = useRef<number | null>(null)
  const pendingRenameRef = useRef<{ playerId: string; name: string } | null>(
    null,
  )
  const prevSeatRef = useRef<{ id: string; seatIndex: number }>({
    id: player.id,
    seatIndex: player.seatIndex,
  })
  const roleButtonRefs = useRef(new Map<string, HTMLButtonElement | null>())
  const [syncedPlayerId, setSyncedPlayerId] = useState(player.id)
  const [nameDraft, setNameDraft] = useState(player.name)
  const [roleQuery, setRoleQuery] = useState('')
  const [isSearchFocused, setIsSearchFocused] = useState(false)
  const [activeMatchIndex, setActiveMatchIndex] = useState(0)
  const [isCognitiveOverride, setIsCognitiveOverride] = useState(
    Boolean(player.cognitiveOverrideRoleId),
  )

  function flushPendingRename() {
    if (renameTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(renameTimerRef.current)
      renameTimerRef.current = null
    }
    const pending = pendingRenameRef.current
    if (pending) {
      pendingRenameRef.current = null
      onRenameRef.current(pending.playerId, pending.name)
    }
  }

  if (syncedPlayerId !== player.id) {
    setSyncedPlayerId(player.id)
    setNameDraft(player.name)
    setRoleQuery('')
    setIsSearchFocused(false)
    setActiveMatchIndex(0)
    setIsCognitiveOverride(Boolean(player.cognitiveOverrideRoleId))
  }

  const localizedScriptRoles = useMemo(
    () => localizeScriptRoles(match.script.roles, locale),
    [locale, match.script.roles],
  )
  const cognitiveOverrideRoles = useMemo(
    () => listCognitiveOverrideRoles(localizedScriptRoles),
    [localizedScriptRoles],
  )
  const { mainRole, overrideRole } = useMemo(
    () => resolveSeatRoles(player, match.script.roles, locale),
    [locale, player, match.script.roles],
  )
  const roles = useMemo(
    () =>
      groupRolesByFaction(filterRolesByQuery(localizedScriptRoles, roleQuery)),
    [localizedScriptRoles, roleQuery],
  )
  const flatMatchedRoles = useMemo(() => flattenGroupedRoles(roles), [roles])
  const safeActiveIndex =
    flatMatchedRoles.length > 0
      ? Math.min(activeMatchIndex, flatMatchedRoles.length - 1)
      : -1
  const activeMatchedRole =
    safeActiveIndex >= 0 ? flatMatchedRoles[safeActiveIndex] : undefined

  const hasAnyRoles = match.script.roles.length > 0
  const overrideChecked =
    isCognitiveOverride || Boolean(player.cognitiveOverrideRoleId)
  const showKeyboardGuide = shouldShowRoleSearchKeyboardGuide({
    isSearchFocused,
    roleQuery,
  })

  useEffect(() => {
    onCloseRef.current = onClose
    onRenameRef.current = onRename
  }, [onClose, onRename])

  useEffect(() => {
    return () => {
      if (renameTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(renameTimerRef.current)
        renameTimerRef.current = null
      }
      const pending = pendingRenameRef.current
      if (pending) {
        pendingRenameRef.current = null
        onRenameRef.current(pending.playerId, pending.name)
      }
    }
  }, [player.id])

  useEffect(() => {
    if (!isPresent) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [isPresent])

  useEffect(() => {
    if (!isPresent) return
    if (searchInputRef.current && canAutoFocusRoleSearch()) {
      searchInputRef.current.focus()
    } else {
      panelRef.current?.focus({ preventScroll: true })
    }
  }, [player.id, isPresent])

  useEffect(() => {
    const prev = prevSeatRef.current
    if (prev.id === player.id) return
    const dir = resolveSeatStepDirection(prev.seatIndex, player.seatIndex)
    prevSeatRef.current = { id: player.id, seatIndex: player.seatIndex }

    const el = bodyRef.current
    if (!el) return
    el.scrollTop = 0
    if (!motionOn) return
    const controls = animate(
      el,
      {
        opacity: [0, 1],
        x: [dir * DIALOG_MOTION_TOKENS.stepSlideOffsetPx, 0],
      },
      { duration: DIALOG_MOTION_TOKENS.stepSlideDuration, ease: MOTION_EASE },
    )
    controls.then(() => {
      el.style.transform = ''
      el.style.opacity = ''
    })
    return () => controls.stop()
  }, [player.id, player.seatIndex, motionOn])

  function handleRoleQueryChange(nextQuery: string) {
    setRoleQuery(nextQuery)
    setActiveMatchIndex(0)
  }

  function handleAssignMainRole(roleId: string) {
    onAssignRole(player.id, roleId)
    if (
      shouldAutoCloseAfterRoleAssign({
        isCognitiveOverride: overrideChecked,
        nextRoleId: roleId,
        nextOverrideRoleId: player.cognitiveOverrideRoleId,
      })
    ) {
      onCompleteAssign?.(player.id)
    } else if (!canAutoFocusRoleSearch()) {
      searchInputRef.current?.blur()
    }
  }

  function handleSelectOverrideRole(roleId: string) {
    const nextOverrideId =
      player.cognitiveOverrideRoleId === roleId ? undefined : roleId
    setIsCognitiveOverride(true)
    onAssignCognitiveOverride(player.id, nextOverrideId)
    if (
      shouldAutoCloseAfterRoleAssign({
        isCognitiveOverride: true,
        nextRoleId: player.roleId,
        nextOverrideRoleId: nextOverrideId,
      })
    ) {
      onCompleteAssign?.(player.id)
    } else if (canAutoFocusRoleSearch()) {
      searchInputRef.current?.focus()
    } else {
      searchInputRef.current?.blur()
    }
  }

  function handleSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return

    if (e.key === 'Tab' && flatMatchedRoles.length > 1) {
      e.preventDefault()
      const nextIndex = cycleMatchIndex(
        safeActiveIndex,
        flatMatchedRoles.length,
        e.shiftKey ? 'prev' : 'next',
      )
      setActiveMatchIndex(nextIndex)
      const nextRole = flatMatchedRoles[nextIndex]
      if (nextRole) {
        roleButtonRefs.current
          .get(nextRole.id)
          ?.scrollIntoView({ block: 'nearest' })
      }
      return
    }

    if (e.key === 'Enter' && activeMatchedRole) {
      e.preventDefault()
      handleAssignMainRole(activeMatchedRole.id)
    }
  }

  function handleToggleCognitiveOverride(checked: boolean) {
    setIsCognitiveOverride(checked)
    if (!checked && player.cognitiveOverrideRoleId) {
      onAssignCognitiveOverride(player.id, undefined)
    }
  }

  function handleClearAllRoles() {
    setIsCognitiveOverride(false)
    onClearRoles(player.id)
  }

  return (
    <GrimoireDialogSurface
      variant="sheet"
      zIndexClass="z-50"
      backdropClassName="p-0 sm:p-4"
      panelRef={panelRef}
      ariaLabelledBy={titleId}
      tabIndex={-1}
      onBackdropClick={onClose}
      panelClassName="relative z-10 flex max-h-[min(88dvh,42rem)] w-full max-w-lg flex-col bg-[var(--bg-elevated)]"
    >
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--line)] bg-[var(--bg-rail)]/55 px-4 py-3">
          <div className="min-w-0">
            <h3 id={titleId} className="heading-card truncate">
              {t('editor:playerEditor.title', {
                seat: player.seatIndex + 1,
                name: nameDraft || player.name,
              })}
              {batchMode ? t('editor:playerEditor.batchBadge') : ''}
            </h3>
            {batchMode ? (
              <p className="truncate text-xs text-[var(--ink-muted)]">
                {t('editor:playerEditor.batchRemaining', {
                  count: batchRemainingCount ?? 1,
                })}
              </p>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {batchMode && onSkipSeat && (
              <button
                type="button"
                onClick={() => onSkipSeat(player.id)}
                className="btn-secondary min-h-10 shrink-0 px-2.5 text-xs text-[var(--ink-muted)]"
              >
                {t('editor:playerEditor.skipSeat')}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="btn-ghost min-h-10 shrink-0 px-3 text-sm"
            >
              {t('editor:playerEditor.close')}
            </button>
          </div>
        </header>

        <div
          ref={bodyRef}
          className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-4 py-3"
        >
          <label className="block text-sm">
            <span className="mb-1 block text-[var(--ink-muted)]">
              {t('editor:playerEditor.nickname')}
            </span>
            <input
              className="min-h-11 w-full rounded border border-[var(--line)] bg-[var(--bg-deep)] px-3 py-2 text-base sm:text-sm"
              value={nameDraft}
              autoComplete="off"
              onChange={(e) => {
                const next = e.target.value
                setNameDraft(next)
                pendingRenameRef.current = { playerId: player.id, name: next }
                if (renameTimerRef.current !== null) {
                  window.clearTimeout(renameTimerRef.current)
                }
                renameTimerRef.current = window.setTimeout(() => {
                  renameTimerRef.current = null
                  const pending = pendingRenameRef.current
                  if (pending) {
                    pendingRenameRef.current = null
                    onRenameRef.current(pending.playerId, pending.name)
                  }
                }, 250)
              }}
              onBlur={flushPendingRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  flushPendingRename()
                }
              }}
            />
          </label>

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-sm text-[var(--ink-muted)]">
                {t('editor:playerEditor.assignRole')}
              </p>
              <button
                type="button"
                className="btn-ghost min-h-10 px-2 text-sm text-[var(--accent-soft)]"
                onClick={handleClearAllRoles}
              >
                {t('editor:playerEditor.clearRole')}
              </button>
            </div>

            {/* Cognitive-override toggle & auto-detected「你以为」role selector */}
            <div className="mb-3 rounded border border-[var(--line)] bg-[var(--bg-deep)]/80 px-3 py-2.5">
              <label
                htmlFor={overrideCheckboxId}
                className="flex cursor-pointer items-center gap-2.5 select-none"
              >
                <input
                  id={overrideCheckboxId}
                  type="checkbox"
                  checked={overrideChecked}
                  onChange={(e) =>
                    handleToggleCognitiveOverride(e.target.checked)
                  }
                  className="size-4 shrink-0 accent-[#6d3b9e]"
                />
                <span className="text-sm font-medium text-[var(--ink)]">
                  {t('editor:playerEditor.isOverride')}
                </span>
              </label>

              {overrideChecked && (
                <div className="mt-3 flex flex-col gap-3 border-t border-[var(--line)] pt-3">
                  {/* Combined dual-disc live preview */}
                  <div className="flex items-center gap-3 rounded border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-2">
                    <div className="shrink-0 pr-1 pb-0.5">
                      <RoleIcon
                        role={mainRole}
                        badgeRole={overrideRole}
                        size={48}
                        seatLabel={mainRole ? undefined : player.seatIndex + 1}
                      />
                    </div>
                    <div className="min-w-0 flex-1 text-xs leading-relaxed">
                      <div className="truncate text-[var(--ink)]">
                        <span className="text-[var(--ink-muted)]">
                          {t('editor:playerEditor.mainPerceived')}
                        </span>
                        <span className="font-medium">
                          {mainRole?.name ?? t('editor:playerEditor.pickBelow')}
                        </span>
                      </div>
                      <div className="truncate text-[var(--ink)]">
                        <span className="text-[var(--ink-muted)]">
                          {t('editor:playerEditor.overrideTrue')}
                        </span>
                        <span className="font-semibold text-[var(--ink)]">
                          {overrideRole?.name ?? t('editor:playerEditor.pickBelow')}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Auto-detected cognitive-override roles from current script JSON */}
                  <section aria-label={t('editor:playerEditor.overrideSectionAria')}>
                    <p className="mb-1.5 text-xs text-[var(--ink-muted)]">
                      {t('editor:playerEditor.pickOverridePrompt', {
                        count: cognitiveOverrideRoles.length,
                      })}
                    </p>
                    {cognitiveOverrideRoles.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {cognitiveOverrideRoles.map((role) => {
                          const active =
                            player.cognitiveOverrideRoleId === role.id
                          return (
                            <button
                              key={role.id}
                              type="button"
                              aria-pressed={active}
                              onClick={() => handleSelectOverrideRole(role.id)}
                              className={`inline-flex min-h-10 items-center gap-1.5 rounded border px-2 py-1 text-xs touch-manipulation transition-colors ${
                                active
                                  ? 'border-[#6D3F8C]/70 bg-[#6D3F8C]/10 font-medium text-[var(--ink)]'
                                  : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink)] hover:border-[#6D3F8C]/50'
                              }`}
                            >
                              <RoleIcon
                                role={role}
                                discVariant="override"
                                size={24}
                              />
                              <span>{localizeRoleName(role, locale)}</span>
                            </button>
                          )
                        })}
                      </div>
                    ) : (
                      <p className="text-xs text-[var(--ink-muted)]">
                        {t('editor:playerEditor.noOverrideDetected')}
                      </p>
                    )}
                  </section>
                </div>
              )}
            </div>

            {overrideChecked && (
              <p className="mb-2 text-xs font-medium text-[var(--ink-muted)]">
                {t('editor:playerEditor.pickPerceivedPrompt')}
              </p>
            )}

            {hasAnyRoles && (
              <div className="mb-3">
                <label className="block text-sm">
                  <span className="sr-only">
                    {t('editor:playerEditor.searchRolesSr')}
                  </span>
                  <input
                    ref={searchInputRef}
                    type="search"
                    enterKeyHint="done"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder={
                      overrideChecked
                        ? t('editor:playerEditor.searchOverridePlaceholder')
                        : t('editor:playerEditor.searchRolePlaceholder')
                    }
                    value={roleQuery}
                    onFocus={() => setIsSearchFocused(true)}
                    onBlur={() => setIsSearchFocused(false)}
                    onChange={(e) => handleRoleQueryChange(e.target.value)}
                    onKeyDown={handleSearchKeyDown}
                    className="min-h-11 w-full rounded border border-[var(--line)] bg-[var(--bg-deep)] px-3 py-2 text-base sm:text-sm"
                  />
                </label>
                {showKeyboardGuide && activeMatchedRole && (
                  <p className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)]">
                    <span>
                      {t('editor:playerEditor.enterAssign')}
                      <strong className="font-medium text-[var(--ink)]">
                        {localizeRoleName(activeMatchedRole, locale)}
                      </strong>
                      {locale === 'en' ? '"' : '」'}
                      {flatMatchedRoles.length > 1
                        ? t('editor:playerEditor.tabSwitchCount', {
                            current: safeActiveIndex + 1,
                            total: flatMatchedRoles.length,
                          })
                        : ''}
                    </span>
                  </p>
                )}
              </div>
            )}
            <section
              aria-label={
                overrideChecked
                  ? t('editor:playerEditor.overrideListAria')
                  : t('editor:playerEditor.roleListAria')
              }
              className="flex flex-col gap-3"
            >
              {roles.map(([faction, list]) => {
                const defaultAlign =
                  faction === 'townsfolk' || faction === 'outsider'
                    ? {
                        label: t('editor:playerEditor.defaultGood'),
                        color: 'var(--good)',
                      }
                    : faction === 'minion' || faction === 'demon'
                      ? {
                          label: t('editor:playerEditor.defaultEvil'),
                          color: 'var(--evil)',
                        }
                      : null
                return (
                  <div key={faction}>
                    <p className="mb-1 flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
                      <span>
                        {getFactionLabel(
                          faction as RoleDef['faction'],
                          locale,
                        )}
                      </span>
                      {defaultAlign && (
                        <span style={{ color: defaultAlign.color }}>
                          · {defaultAlign.label}
                        </span>
                      )}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {list.map((role) => {
                        const isAssigned = player.roleId === role.id
                        const isKeyboardActive =
                          showKeyboardGuide &&
                          activeMatchedRole?.id === role.id
                        return (
                          <button
                            key={role.id}
                            ref={(el) => {
                              roleButtonRefs.current.set(role.id, el)
                            }}
                            type="button"
                            aria-pressed={isAssigned}
                            data-active-match={
                              isKeyboardActive ? 'true' : undefined
                            }
                            onClick={() => handleAssignMainRole(role.id)}
                            className={`min-h-10 rounded border px-0.5 py-0.5 touch-manipulation transition-colors ${
                              isKeyboardActive
                                ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] ring-2 ring-[var(--accent-soft)]/50'
                                : isAssigned
                                  ? 'border-[var(--accent-soft)]'
                                  : 'border-transparent hover:border-[var(--line)]'
                            }`}
                          >
                            <RoleChip role={role} />
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
              {!hasAnyRoles && (
                <p className="text-xs text-[var(--ink-muted)]">
                  {t('editor:playerEditor.emptyScript')}
                </p>
              )}
              {hasAnyRoles && roles.length === 0 && (
                <p className="text-xs text-[var(--ink-muted)]">
                  {t('editor:playerEditor.noMatchRole', {
                    query: roleQuery.trim(),
                  })}
                </p>
              )}
            </section>
          </div>
        </div>

        <footer className="shrink-0 border-t border-[var(--line)] px-4 py-3">
          <button
            type="button"
            className="btn-ghost-danger min-h-11 w-full border-[var(--danger)]/45 px-3 py-2 text-sm text-[var(--danger)]"
            onClick={() => onRemove(player.id)}
          >
            {t('editor:playerEditor.removeSeat')}
          </button>
        </footer>
    </GrimoireDialogSurface>
  )
}
