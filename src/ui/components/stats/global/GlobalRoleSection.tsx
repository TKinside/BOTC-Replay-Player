import { useMemo, useState } from 'react'
import { useLocale } from '../../../hooks/useLocale'
import { FACTION_COLOR } from '../../../lib/factionColor'
import type {
  GlobalStatsFactionFilter,
  GlobalStatsRoleItem,
} from '../../../lib/globalStatsApi'
import { TarotCornerBrackets } from '../../GrimoireOrnaments'
import { CopperplateRankSeal, ObservatoryRateBar } from '../StatsLedgerTabs'

type RoleSortKey = 'appearances' | 'winRate' | 'survivalRate'

const FACTION_OPTIONS = [
  { id: 'all', labelKey: 'stats:global.roles.factionAll' },
  { id: 'townsfolk', labelKey: 'stats:global.roles.factionTownsfolk' },
  { id: 'outsider', labelKey: 'stats:global.roles.factionOutsider' },
  { id: 'minion', labelKey: 'stats:global.roles.factionMinion' },
  { id: 'demon', labelKey: 'stats:global.roles.factionDemon' },
  { id: 'traveler', labelKey: 'stats:global.roles.factionTraveler' },
] as const satisfies ReadonlyArray<{ id: GlobalStatsFactionFilter; labelKey: string }>

/** Role win-rate, pick-rate, and survival leaderboard with faction filter pills. */
export function GlobalRoleSection({
  roles,
  faction,
  onFactionChange,
}: {
  roles: readonly GlobalStatsRoleItem[]
  faction: GlobalStatsFactionFilter
  onFactionChange: (next: GlobalStatsFactionFilter) => void
}) {
  const { locale, t } = useLocale()
  const [sortBy, setSortBy] = useState<RoleSortKey>('appearances')

  const sorted = useMemo(() => {
    const copy = roles.slice()
    copy.sort((a, b) => {
      if (sortBy === 'winRate') return (b.winRate ?? -1) - (a.winRate ?? -1)
      if (sortBy === 'survivalRate') return (b.survivalRate ?? -1) - (a.survivalRate ?? -1)
      return b.appearances - a.appearances
    })
    return copy
  }, [roles, sortBy])

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {FACTION_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              data-testid={`global-role-faction-${opt.id}`}
              onClick={() => onFactionChange(opt.id)}
              className={`min-h-8 rounded-[2px] border px-2.5 py-1 text-xs transition-colors ${
                faction === opt.id
                  ? 'border-[var(--brass)] bg-[var(--bg-elevated)] font-medium text-[var(--accent)]'
                  : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {t(opt.labelKey)}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
          {(['appearances', 'winRate', 'survivalRate'] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setSortBy(key)}
              className={`rounded-[2px] border px-2 py-1 text-[11px] ${
                sortBy === key
                  ? 'border-[var(--brass)] bg-[var(--bg-elevated)] text-[var(--ink)]'
                  : 'border-transparent hover:border-[var(--line)]'
              }`}
            >
              {t(
                key === 'appearances'
                  ? 'stats:global.roles.colAppearances'
                  : key === 'winRate'
                    ? 'stats:global.roles.colWinRate'
                    : 'stats:global.roles.colSurvivalRate',
              )}
            </button>
          ))}
        </div>
      </div>

      {sorted.length === 0 ? (
        <div className="grimoire-card relative px-6 py-12 text-center">
          <TarotCornerBrackets className="z-10" />
          <p className="font-manuscript text-sm text-[var(--ink)]">
            {t('stats:global.roles.empty')}
          </p>
          <p className="mt-1.5 text-xs text-[var(--ink-muted)]">
            {t('stats:global.roles.emptyHint')}
          </p>
        </div>
      ) : (
        <div className="grimoire-card relative overflow-hidden p-3 sm:p-4">
          <TarotCornerBrackets className="z-10" />
          <div className="relative z-10 overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--line)] text-left text-[11px] text-[var(--ink-muted)]">
                  <th className="w-9 py-2 pr-2 text-center font-medium">
                    {t('stats:observatory.colRank', { defaultValue: '#' })}
                  </th>
                  <th className="py-2 pr-3 font-medium">{t('stats:global.roles.colRole')}</th>
                  <th className="px-2 py-2 font-medium">{t('stats:global.roles.colFaction')}</th>
                  <th className="px-2 py-2 text-right font-medium">
                    {t('stats:global.roles.colAppearances')}
                  </th>
                  <th className="px-2 py-2 text-right font-medium">
                    {t('stats:global.roles.colPickRate')}
                  </th>
                  <th className="px-2 py-2 text-right font-medium">
                    {t('stats:global.roles.colWinRate')}
                  </th>
                  <th className="py-2 pl-2 text-right font-medium">
                    {t('stats:global.roles.colSurvivalRate')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]/65 tabular-nums">
                {sorted.map((r, idx) => {
                  const factionColor =
                    FACTION_COLOR[r.faction as keyof typeof FACTION_COLOR] ??
                    FACTION_COLOR.unknown
                  return (
                    <tr key={r.roleKey} className="hover:bg-[var(--bg-deep)]/45">
                      <td className="w-9 py-2 pr-2 text-center">
                        <CopperplateRankSeal rank={idx + 1} />
                      </td>
                      <td className="py-2 pr-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className="font-medium"
                            style={{ color: factionColor }}
                          >
                            {locale === 'en' ? r.nameEn : r.nameZh}
                          </span>
                          {!r.isOfficial ? (
                            <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/70 px-1 py-0.5 text-[10px] text-[var(--ink-muted)]">
                              {t('stats:global.badge.custom')}
                            </span>
                          ) : null}
                          {r.lowDiversity ? (
                            <span className="rounded-[2px] border border-[var(--brass)]/45 bg-[#F7F0DE] px-1 py-0.5 text-[10px] text-[#7A5C22]">
                              {t('stats:global.badge.lowDiversity')}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-2 py-2 text-[var(--ink-muted)]">
                        {t(`common:faction.${r.faction}`, { defaultValue: r.faction })}
                      </td>
                      <td className="px-2 py-2 text-right font-medium text-[var(--ink)]">
                        {r.appearances}
                      </td>
                      <td className="px-2 py-2 text-right text-[var(--ink-muted)]">
                        {r.pickRate !== null ? `${r.pickRate.toFixed(1)}%` : '—'}
                      </td>
                      <td className="px-2 py-2 text-right font-medium text-[var(--ink)]">
                        {r.winRate !== null ? (
                          <div className="ml-auto flex w-20 flex-col items-end gap-1">
                            <span>{r.winRate.toFixed(1)}%</span>
                            <ObservatoryRateBar
                              ratio={r.winRate / 100}
                              color={factionColor}
                              className="h-[3px]"
                            />
                          </div>
                        ) : (
                          <span className="text-[var(--ink-muted)]">—</span>
                        )}
                      </td>
                      <td className="py-2 pl-2 text-right text-[var(--ink-muted)]">
                        {r.survivalRate !== null ? `${r.survivalRate.toFixed(1)}%` : '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
