import { useId, useMemo, useState } from 'react'
import { LayoutGroup, motion } from 'motion/react'
import type { Match, RoleDef } from '@/domain'
import { resolveSeatRoles } from '@/lib/cognitiveOverride'
import { localizeRoleDef } from '@/lib/roleLocalization'
import { findScriptJinxesWithInPlay } from '@/lib/wikiRoleIndex'
import { useLocale } from '../hooks/useLocale'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import { FACTION_COLOR } from '../lib/factionColor'
import { MOTION_SPRINGS, motionSpring, motionTransition } from '../lib/motionPrefs'
import { RoleIcon } from './RoleIcon'

interface TableRosterOverviewProps {
  match: Match
  selectedPlayerId?: string
  onSelectPlayer: (playerId: string) => void
}

type OverviewTab = 'seats' | 'jinxes'

/**
 * Flexible lower pane in the Round Table right column displaying either
 * a compact 2-column editable seat roster or official/华灯 jinx rules for the script.
 */
export function TableRosterOverview({
  match,
  selectedPlayerId,
  onSelectPlayer,
}: TableRosterOverviewProps) {
  const { locale, t } = useLocale()
  const motionOn = useMotionEnabled()
  const tabUid = useId()
  const [activeTab, setActiveTab] = useState<OverviewTab>('seats')

  const sortedPlayers = useMemo(
    () => [...match.players].sort((a, b) => a.seatIndex - b.seatIndex),
    [match.players],
  )

  const inPlayRoles = useMemo(() => {
    const out: Array<Pick<RoleDef, 'id' | 'name'>> = []
    for (const player of sortedPlayers) {
      const { mainRole, overrideRole } = resolveSeatRoles(
        player,
        match.script.roles,
        locale,
      )
      if (mainRole) out.push(mainRole)
      if (overrideRole) out.push(overrideRole)
    }
    return out
  }, [sortedPlayers, match.script.roles, locale])

  const isCollectionScript =
    match.script.meta?.category === 'collection' ||
    (match.script.origin.kind === 'official-library' &&
      match.script.origin.editionId === 'all-roles')

  const scriptJinxes = useMemo(
    () =>
      findScriptJinxesWithInPlay(
        isCollectionScript ? inPlayRoles : match.script.roles,
        inPlayRoles,
        locale,
      ),
    [isCollectionScript, match.script.roles, inPlayRoles, locale],
  )
  const hasInPlayJinx = scriptJinxes.some((item) => item.bothInPlay)

  return (
    <div
      data-testid="table-roster-overview"
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="flex shrink-0 items-center justify-between gap-2">
        <LayoutGroup id={`table-roster-tabs-${tabUid}`}>
          <div
            role="tablist"
            aria-label={t('editor:rosterOverview.tabsAria')}
            className="inline-flex w-full items-center gap-0.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/65 p-0.5 text-[11px]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'seats'}
              data-testid="table-overview-tab-seats"
              onClick={() => setActiveTab('seats')}
              className={`relative min-h-7 flex-1 whitespace-nowrap rounded-[2px] px-2 py-0.5 transition-colors touch-manipulation ${
                activeTab === 'seats'
                  ? 'font-semibold text-[var(--ink)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {activeTab === 'seats' && (
                <motion.span
                  layoutId={`table-roster-tab-pill-${tabUid}`}
                  aria-hidden="true"
                  transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                  className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-elevated)]"
                />
              )}
              <span className="relative z-10 tabular-nums">
                {t('editor:rosterOverview.tabSeats', {
                  count: sortedPlayers.length,
                })}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'jinxes'}
              data-testid="table-overview-tab-jinxes"
              onClick={() => setActiveTab('jinxes')}
              className={`relative inline-flex min-h-7 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-[2px] px-2 py-0.5 transition-colors touch-manipulation ${
                activeTab === 'jinxes'
                  ? 'font-semibold text-[var(--ink)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {activeTab === 'jinxes' && (
                <motion.span
                  layoutId={`table-roster-tab-pill-${tabUid}`}
                  aria-hidden="true"
                  transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                  className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-elevated)]"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-1 tabular-nums">
                <span>
                  {t('editor:rosterOverview.tabJinxes', {
                    count: scriptJinxes.length,
                  })}
                </span>
                {hasInPlayJinx && (
                  <span
                    aria-hidden="true"
                    className="size-1.5 rotate-45 bg-[var(--accent)]"
                  />
                )}
              </span>
            </button>
          </div>
        </LayoutGroup>
      </div>

      <motion.div
        key={activeTab}
        initial={motionOn ? { opacity: 0, y: 2 } : false}
        animate={{ opacity: 1, y: 0 }}
        transition={motionTransition(motionOn, 0.14)}
        className="mt-2 min-h-0 max-h-64 flex-1 overflow-y-auto overscroll-contain pr-0.5 lg:max-h-none"
      >
        {activeTab === 'seats' ? (
          sortedPlayers.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--ink-muted)]">
              {t('editor:rosterOverview.emptySeats')}
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-1.5">
              {sortedPlayers.map((player) => {
                const { mainRole, overrideRole, trueRole, seatRoleLabel } =
                  resolveSeatRoles(player, match.script.roles, locale)
                const localizedMain = mainRole
                  ? localizeRoleDef(mainRole, locale)
                  : undefined
                const localizedOverride = overrideRole
                  ? localizeRoleDef(overrideRole, locale)
                  : undefined
                const isSelected = selectedPlayerId === player.id

                return (
                  <button
                    key={player.id}
                    type="button"
                    data-testid={`table-roster-seat-${player.id}`}
                    aria-label={t('editor:rosterOverview.editSeatAria', {
                      seat: player.seatIndex + 1,
                      name: player.name,
                    })}
                    onClick={() => onSelectPlayer(player.id)}
                    className={`flex min-w-0 items-center gap-2 rounded-[2px] border px-2 py-1.5 text-left transition-colors touch-manipulation ${
                      isSelected
                        ? 'border-[var(--accent)] bg-[var(--bg-elevated)]'
                        : 'border-[var(--line)]/80 bg-[var(--bg-elevated)]/70 hover:border-[var(--brass)]/75 hover:bg-[var(--bg-elevated)]'
                    }`}
                  >
                    <RoleIcon
                      role={localizedMain}
                      badgeRole={localizedOverride}
                      seatLabel={player.seatIndex + 1}
                      size={22}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-1">
                        <span className="shrink-0 text-[10px] text-[var(--ink-muted)] tabular-nums">
                          {player.seatIndex + 1}.
                        </span>
                        <span className="truncate text-xs font-medium text-[var(--ink)]">
                          {player.name}
                        </span>
                      </div>
                      <span
                        className="block truncate text-[11px] font-medium"
                        style={{
                          color: trueRole
                            ? FACTION_COLOR[trueRole.faction]
                            : 'var(--ink-muted)',
                        }}
                      >
                        {localizedMain
                          ? seatRoleLabel
                          : t('editor:rosterOverview.unassignedRole')}
                      </span>
                    </div>
                  </button>
                )
              })}
            </div>
          )
        ) : scriptJinxes.length === 0 ? (
          <p className="py-6 text-center text-xs text-[var(--ink-muted)]">
            {t('editor:rosterOverview.emptyJinxes')}
          </p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {scriptJinxes.map(({ jinx, bothInPlay }) => (
              <div
                key={`${jinx.roleAId}-${jinx.roleBId}-${jinx.rule}`}
                data-testid={`table-jinx-item-${jinx.roleAId}-${jinx.roleBId}`}
                className={`rounded-[2px] border px-2.5 py-2 ${
                  bothInPlay
                    ? 'border-[var(--brass)]/80 bg-[var(--bg-elevated)]'
                    : 'border-[var(--line)]/75 bg-[var(--bg-deep)]/35'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--ink)]">
                    {jinx.roleAName} × {jinx.roleBName}
                  </span>
                  {bothInPlay ? (
                    <span className="shrink-0 rounded-[2px] border border-[var(--accent)]/45 bg-[var(--accent)]/10 px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)]">
                      {t('editor:rosterOverview.inPlayBadge')}
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                  {jinx.rule}
                </p>
              </div>
            ))}
          </div>
        )}
      </motion.div>
    </div>
  )
}
