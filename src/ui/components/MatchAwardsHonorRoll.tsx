import type { CustomAwardDef, Match } from '@/domain'
import { AWARD_TONE_PALETTE, groupMatchAwards } from '@/lib/customAwards'
import { useLocale } from '../hooks/useLocale'
import { FACTION_COLOR } from '../lib/factionColor'
import { AwardBadgeIcon } from './AwardBadgeIcon'
import { RoleIcon } from './RoleIcon'

export interface MatchAwardsHonorRollProps {
  match: Pick<Match, 'meta' | 'players' | 'script'>
  awards?: readonly CustomAwardDef[]
  onOpenManage?: () => void
  className?: string
  testId?: string
}

/** Grouped copperplate honor roll showing awarded players, icons, descriptions, and per-grant notes. */
export function MatchAwardsHonorRoll({
  match,
  awards = [],
  onOpenManage,
  className = '',
  testId = 'match-awards-honor-roll',
}: MatchAwardsHonorRollProps) {
  const { locale, t } = useLocale()
  const groups = groupMatchAwards(match, awards, locale)
  if (groups.length === 0) return null

  const totalGrants = groups.reduce((sum, g) => sum + g.recipients.length, 0)

  return (
    <section
      data-testid={testId}
      aria-label={t('editor:awards.honorRollTitle')}
      className={`rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] p-3 sm:p-4 ${className}`.trim()}
    >
      <header className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)]/75 pb-2">
        <div className="flex items-center gap-2">
          <AwardBadgeIcon
            icon="medal"
            size={15}
            className="text-[var(--brass)]"
          />
          <h3 className="text-xs font-semibold text-[var(--ink)] sm:text-sm">
            {t('editor:awards.honorRollTitle')}
          </h3>
          <span className="rounded-[2px] border border-[var(--brass)]/50 bg-[var(--bg-panel)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-muted)] tabular-nums">
            {totalGrants}
          </span>
        </div>
        {onOpenManage ? (
          <button
            type="button"
            data-testid="honor-roll-manage-btn"
            onClick={onOpenManage}
            className="btn-secondary min-h-7 px-2.5 text-[11px] text-[var(--brass)] touch-manipulation"
          >
            {t('editor:awards.editBtn')}
          </button>
        ) : null}
      </header>

      <div className="flex flex-col gap-2.5">
        {groups.map((group) => {
          const style = AWARD_TONE_PALETTE[group.tone]
          return (
            <div
              key={group.awardId}
              data-testid={`honor-roll-group-${group.awardId}`}
              className="rounded-[2px] border border-[var(--line)]/85 bg-[var(--bg-panel)]/65 px-3 py-2"
              style={{ borderLeftWidth: 3, borderLeftColor: style.bar }}
            >
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span
                  className="inline-flex items-center gap-1.5 text-xs font-semibold"
                  style={{ color: style.ink }}
                >
                  <AwardBadgeIcon icon={group.icon} size={14} />
                  <span>{group.name}</span>
                </span>
                {group.description ? (
                  <span className="text-[11px] text-[var(--ink-muted)]">
                    {group.description}
                  </span>
                ) : null}
              </div>

              <ul className="mt-1.5 flex flex-col gap-1">
                {group.recipients.map((rec) => {
                  const hasRole = Boolean(rec.role || rec.overrideRole)
                  const roleNameColor = rec.role
                    ? FACTION_COLOR[rec.role.faction]
                    : undefined
                  return (
                    <li
                      key={`${group.awardId}::${rec.playerId}`}
                      className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {hasRole ? (
                          <span className="text-[10px] text-[var(--ink-muted)] tabular-nums">
                            {rec.seatNumber}
                          </span>
                        ) : null}
                        <RoleIcon
                          role={rec.role ?? rec.overrideRole}
                          badgeRole={rec.role ? rec.overrideRole : undefined}
                          seatLabel={String(rec.seatNumber)}
                          size={20}
                        />
                        <span className="font-medium text-[var(--ink)]">
                          {rec.playerName}
                        </span>
                        {rec.role ? (
                          <span
                            className="text-[11px]"
                            style={roleNameColor ? { color: roleNameColor } : undefined}
                          >
                            ({rec.role.name})
                          </span>
                        ) : null}
                      </span>
                      {rec.note ? (
                        <span className="text-[11px] text-[var(--ink-muted)]">
                          — {rec.note}
                        </span>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })}
      </div>
    </section>
  )
}
