import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { AWARD_TONE_PALETTE } from '@/lib/customAwards'
import type { AwardStatRow, PlayerAwardSummaryRow } from '@/lib/matchStats'
import { useCustomAwards } from '../../hooks/useCustomAwards'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { usePageTransition } from '../../hooks/usePageTransition'
import {
  MOTION_EASE,
  MOTION_EASE_IN,
  MOTION_SPRINGS,
  motionSpring,
} from '../../lib/motionPrefs'
import { AwardBadgeIcon } from '../AwardBadgeIcon'
import { DraftingEmptyEmblem } from '../DraftingEmptyEmblem'
import { CopperplateRankSeal } from './StatsLedgerTabs'

type AwardsViewMode = 'by-award' | 'by-player'

function formatRate(rate: number | null): string {
  if (rate === null) return '—'
  return `${Math.round(rate * 100)}%`
}

export function StatsAwardsSection({
  awards,
  playerAwards,
  totalAwardGrants,
}: {
  awards: readonly AwardStatRow[]
  playerAwards: readonly PlayerAwardSummaryRow[]
  totalAwardGrants: number
}) {
  const { t } = useLocale()
  const { awards: customAwards } = useCustomAwards()
  const iconById = useMemo(
    () => new Map(customAwards.map((a) => [a.id, a.icon])),
    [customAwards],
  )
  const motionOn = useMotionEnabled()
  const pageTransition = usePageTransition()
  const [mode, setMode] = useState<AwardsViewMode>('by-award')

  if (totalAwardGrants === 0 || awards.length === 0) {
    return (
      <div
        data-testid="stats-awards-empty"
        className="grimoire-sheet flex flex-col items-center gap-2.5 px-6 py-12 text-center"
      >
        <DraftingEmptyEmblem variant="folio" className="size-10 opacity-75" />
        <p className="font-manuscript text-base text-[var(--ink)]">
          {t('stats:awards.emptyTitle')}
        </p>
        <p className="max-w-md text-xs leading-relaxed text-[var(--ink-muted)]">
          {t('stats:awards.emptyHint')}
        </p>
        <Link
          to="/settings#settings-awards-heading"
          onClick={(e) => pageTransition(e, '/settings#settings-awards-heading')}
          className="btn-secondary mt-1 min-h-9 px-4 text-xs"
        >
          {t('stats:awards.manageLink')}
        </Link>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <LayoutGroup id="stats-awards-mode">
          <div
            role="tablist"
            aria-label={t('stats:awards.modeAria')}
            className="inline-flex rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-0.5 text-xs"
          >
            {(['by-award', 'by-player'] as const).map((item) => {
              const active = mode === item
              return (
                <button
                  key={item}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`stats-awards-mode-${item}`}
                  onClick={() => setMode(item)}
                  className={`relative min-h-8 rounded-[2px] px-3 py-1 font-medium transition-colors touch-manipulation ${
                    active ? 'text-[var(--ink)]' : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {active ? (
                    <motion.span
                      layoutId="stats-awards-mode-pill"
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/65 bg-[var(--bg-elevated)]"
                      transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                    />
                  ) : null}
                  <span className="relative z-10">
                    {item === 'by-award'
                      ? t('stats:awards.modeByAward')
                      : t('stats:awards.modeByPlayer')}
                  </span>
                </button>
              )
            })}
          </div>
        </LayoutGroup>

        <div className="flex items-center gap-3 text-xs text-[var(--ink-muted)] tabular-nums">
          <span>
            {t('stats:awards.totalSummary', {
              grants: totalAwardGrants,
              awards: awards.length,
            })}
          </span>
          <Link
            to="/settings#settings-awards-heading"
            onClick={(e) => pageTransition(e, '/settings#settings-awards-heading')}
            className="font-medium text-[var(--crystal)] hover:underline"
          >
            {t('stats:awards.manageLink')}
          </Link>
        </div>
      </div>

      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          key={mode}
          initial={motionOn ? { opacity: 0, x: mode === 'by-player' ? 10 : -10 } : false}
          animate={{ opacity: 1, x: 0 }}
          exit={
            motionOn
              ? {
                  opacity: 0,
                  x: mode === 'by-player' ? -10 : 10,
                  pointerEvents: 'none',
                  transition: { duration: 0.13, ease: MOTION_EASE_IN },
                }
              : { opacity: 0, pointerEvents: 'none' }
          }
          transition={motionOn ? { duration: 0.19, ease: MOTION_EASE } : { duration: 0 }}
        >
          {mode === 'by-award' ? (
            <div
              data-testid="stats-awards-by-award-panel"
              className="grid grid-cols-1 gap-3.5 lg:grid-cols-2"
            >
              {awards.map((award) => {
                const style = AWARD_TONE_PALETTE[award.tone]
                const maxCount = Math.max(1, award.topRecipients[0]?.count ?? 1)
                return (
                  <article
                    key={award.awardId}
                    data-testid={`stats-award-card-${award.awardId}`}
                    className="grimoire-sheet flex flex-col gap-3 p-4"
                    style={{ borderTopWidth: 2, borderTopColor: style.bar }}
                  >
                    <header className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--line)]/75 pb-2.5">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <AwardBadgeIcon
                            icon={iconById.get(award.awardId)}
                            size={15}
                            style={{ color: style.ink }}
                          />
                          <h3 className="text-sm font-semibold" style={{ color: style.ink }}>
                            {award.name}
                          </h3>
                          {award.archived ? (
                            <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)]">
                              {t('stats:awards.archivedBadge')}
                            </span>
                          ) : null}
                        </div>
                        {award.description ? (
                          <p className="mt-1 pl-6 text-[11px] text-[var(--ink-muted)]">
                            {award.description}
                          </p>
                        ) : null}
                      </div>
                      <span className="shrink-0 text-[11px] text-[var(--ink-muted)] tabular-nums">
                        {t('stats:awards.awardMeta', {
                          grants: award.totalCount,
                          matches: award.matchCount,
                        })}
                      </span>
                    </header>

                    <div className="flex flex-col gap-2">
                      {award.topRecipients.slice(0, 6).map((rec, idx) => (
                        <div
                          key={rec.playerKey}
                          className="grid grid-cols-[1.5rem_minmax(0,7rem)_minmax(0,1fr)_auto] items-center gap-2 text-xs"
                        >
                          <div className="flex items-center justify-center">
                            <CopperplateRankSeal rank={idx + 1} />
                          </div>
                          <span className="truncate font-medium text-[var(--ink)]">
                            {rec.displayName}
                          </span>
                          <div className="h-2 overflow-hidden rounded-[2px] border border-[var(--line)]/80 bg-[var(--bg-deep)]/70">
                            <motion.div
                              initial={false}
                              animate={{ scaleX: Math.max(0.04, rec.count / maxCount) }}
                              transition={motionSpring(motionOn, MOTION_SPRINGS.gentle)}
                              style={{
                                transformOrigin: 'left center',
                                backgroundColor: style.bar,
                              }}
                              className="h-full w-full"
                            />
                          </div>
                          <span className="whitespace-nowrap text-[11px] text-[var(--ink-muted)] tabular-nums">
                            <strong className="font-semibold text-[var(--ink)]">
                              {rec.count}
                            </strong>
                            {' · '}
                            {formatRate(rec.awardRate)}
                          </span>
                        </div>
                      ))}
                    </div>

                    {award.recentMatches.length > 0 ? (
                      <div className="border-t border-[var(--line)]/70 pt-2.5">
                        <p className="mb-1.5 text-[10px] font-medium text-[var(--ink-muted)]">
                          {t('stats:awards.recentMatchesLabel')}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {award.recentMatches.slice(0, 5).map((ref) => (
                            <Link
                              key={ref.matchId}
                              to={`/matches/${ref.matchId}`}
                              onClick={(e) => pageTransition(e, `/matches/${ref.matchId}`)}
                              className="inline-flex max-w-full items-center gap-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-0.5 text-[11px] text-[var(--ink-muted)] transition-colors hover:border-[var(--brass)]/65 hover:text-[var(--ink)]"
                            >
                              <span className="shrink-0 tabular-nums">{ref.dateLabel}</span>
                              <span>·</span>
                              <span className="truncate font-medium text-[var(--ink)]">
                                {ref.recipientNames.join(' / ')}
                              </span>
                            </Link>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </article>
                )
              })}
            </div>
          ) : (
            <div
              data-testid="stats-awards-by-player-panel"
              className="grimoire-sheet overflow-x-auto"
            >
              <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--line)] bg-[var(--bg-panel)]/70 text-[11px] text-[var(--ink-muted)]">
                    <th className="w-11 px-2.5 py-2.5 text-center font-medium">
                      {t('stats:observatory.colRank')}
                    </th>
                    <th className="px-3.5 py-2.5 font-medium">{t('stats:awards.colPlayer')}</th>
                    <th className="px-3 py-2.5 text-right font-medium">{t('stats:awards.colTotal')}</th>
                    <th className="px-3 py-2.5 text-right font-medium">{t('stats:awards.colGames')}</th>
                    <th className="px-3 py-2.5 text-right font-medium">{t('stats:awards.colRate')}</th>
                    <th className="px-3.5 py-2.5 font-medium">{t('stats:awards.colBreakdown')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]/65">
                  {playerAwards.map((row, idx) => (
                    <tr key={row.playerKey} className="hover:bg-[var(--bg-panel)]/45">
                      <td className="px-2.5 py-2.5 text-center">
                        <div className="flex items-center justify-center">
                          <CopperplateRankSeal rank={idx + 1} />
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 font-semibold text-[var(--ink)]">
                        {row.displayName}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-[var(--ink)] tabular-nums">
                        {row.totalAwards}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[var(--ink-muted)] tabular-nums">
                        {row.games}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[var(--ink-muted)] tabular-nums">
                        {row.games > 0 ? (row.totalAwards / row.games).toFixed(1) : '—'}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="flex flex-wrap gap-1.5">
                          {row.awards.map((item) => {
                            const style = AWARD_TONE_PALETTE[item.tone]
                            return (
                              <span
                                key={item.awardId}
                                className="inline-flex items-center gap-1 rounded-[2px] border px-1.5 py-0.5 text-[11px] tabular-nums"
                                style={{
                                  borderColor: style.border,
                                  backgroundColor: style.bg,
                                  color: style.ink,
                                }}
                              >
                                <AwardBadgeIcon
                                  icon={iconById.get(item.awardId)}
                                  size={12}
                                />
                                <span className="font-medium">{item.name}</span>
                                <span>×{item.count}</span>
                                {item.archived ? (
                                  <span className="text-[10px] opacity-75">
                                    ({t('stats:awards.archivedBadge')})
                                  </span>
                                ) : null}
                              </span>
                            )
                          })}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  )
}
