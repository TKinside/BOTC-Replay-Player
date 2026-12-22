import { useState } from 'react'
import { useLocale } from '../../../hooks/useLocale'
import type { MyContributionStatusPayload } from '../../../lib/globalStatsApi'
import { TarotCornerBrackets } from '../../GrimoireOrnaments'
import { GrimoireConfirmDialog } from '../../motion/GrimoireConfirmDialog'

interface GlobalContributionBarProps {
  status: MyContributionStatusPayload | null
  busy: boolean
  onToggleOptIn: (next: boolean) => Promise<void>
  onBatchInclude: (include: boolean) => Promise<void>
  onToggleMatch: (clientId: string, include: boolean) => Promise<void>
}

/** Compact opt-in status bar and collapsible per-match toggle drawer for global stats. */
export function GlobalContributionBar({
  status,
  busy,
  onToggleOptIn,
  onBatchInclude,
  onToggleMatch,
}: GlobalContributionBarProps) {
  const { t } = useLocale()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [confirmBatchOpen, setConfirmBatchOpen] = useState(false)
  const [confirmDisableOpen, setConfirmDisableOpen] = useState(false)

  if (!status) return null

  return (
    <section
      data-testid="global-contrib-bar"
      className="grimoire-card relative space-y-2.5 p-3.5 sm:p-4"
    >
      <TarotCornerBrackets className="z-10" />
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-[2px] border px-2 py-0.5 text-[11px] font-medium ${
                status.statsOptIn && !status.statsExcluded
                  ? 'border-[#166534]/35 bg-[#EAF4ED] text-[#166534]'
                  : 'border-[var(--line)] bg-[var(--bg-deep)]/80 text-[var(--ink-muted)]'
              }`}
            >
              {status.statsOptIn
                ? t('stats:global.contrib.statusOn')
                : t('stats:global.contrib.statusOff')}
            </span>
            <span className="text-xs font-medium text-[var(--ink)] tabular-nums">
              {t('stats:global.contrib.summary', {
                included: status.includedMatches,
                total: status.totalCloudMatches,
                eligible: status.eligibleIncludedMatches,
              })}
            </span>
          </div>
          <p className="text-[11px] leading-snug text-[var(--ink-muted)]">
            {t('stats:global.contrib.privacyHint')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {status.statsOptIn && status.unincludedEligibleMatches > 0 ? (
            <button
              type="button"
              disabled={busy}
              data-testid="global-contrib-batch-btn"
              onClick={() => setConfirmBatchOpen(true)}
              className="btn-secondary min-h-8 px-3 py-1 text-xs"
            >
              {t('stats:global.contrib.batchBtn', {
                count: status.unincludedEligibleMatches,
              })}
            </button>
          ) : null}

          <button
            type="button"
            disabled={busy}
            data-testid="global-contrib-drawer-btn"
            onClick={() => setDrawerOpen((v) => !v)}
            className="btn-secondary min-h-8 px-3 py-1 text-xs"
          >
            {drawerOpen
              ? t('stats:global.contrib.hideMatchesBtn')
              : t('stats:global.contrib.manageMatchesBtn', {
                  count: status.totalCloudMatches,
                })}
          </button>

          {status.statsOptIn ? (
            <button
              type="button"
              disabled={busy}
              data-testid="global-contrib-disable-btn"
              onClick={() => setConfirmDisableOpen(true)}
              className="btn-ghost min-h-8 px-2.5 py-1 text-xs text-[var(--accent)]"
            >
              {t('stats:global.contrib.disableBtn')}
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              data-testid="global-contrib-enable-btn"
              onClick={() => void onToggleOptIn(true)}
              className="btn-primary min-h-8 px-3.5 py-1 text-xs"
            >
              {t('stats:global.contrib.enableBtn')}
            </button>
          )}
        </div>
      </div>

      {status.statsExcluded ? (
        <p className="relative z-10 rounded-[2px] border border-[var(--accent)]/35 bg-[#F4E6E3] px-3 py-1.5 text-xs text-[var(--accent)]">
          {t('stats:global.contrib.excludedBanner')}
        </p>
      ) : null}

      {drawerOpen ? (
        <div
          data-testid="global-contrib-drawer"
          className="relative z-10 max-h-64 space-y-1.5 overflow-y-auto border-t border-[var(--line)]/75 pt-2.5"
        >
          {status.matches.length === 0 ? (
            <p className="py-2 text-xs text-[var(--ink-muted)]">
              {t('stats:global.contrib.emptyCloudMatches')}
            </p>
          ) : (
            status.matches.map((item) => (
              <label
                key={item.clientId}
                className="flex cursor-pointer items-center justify-between gap-3 rounded-[2px] border border-[var(--line)]/75 bg-[var(--bg-elevated)] px-3 py-1.5 text-xs transition-colors hover:border-[var(--brass)]/60"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={item.includeInGlobalStats}
                    data-testid={`global-contrib-match-${item.clientId}`}
                    onChange={(e) => void onToggleMatch(item.clientId, e.target.checked)}
                  />
                  <span className="truncate font-medium text-[var(--ink)]">
                    {item.title || item.scriptName}
                  </span>
                  <span className="hidden shrink-0 text-[11px] text-[var(--ink-muted)] sm:inline">
                    {item.scriptName} · {item.playerCount}P
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5 text-[10px]">
                  <span
                    className={`rounded-[2px] border px-1.5 py-0.5 ${
                      item.isEligible
                        ? 'border-[#166534]/30 bg-[#EAF4ED] text-[#166534]'
                        : 'border-[var(--line)] bg-[var(--bg-deep)]/70 text-[var(--ink-muted)]'
                    }`}
                  >
                    {item.isEligible
                      ? t('stats:global.contrib.matchEligible')
                      : t('stats:global.contrib.matchIneligible')}
                  </span>
                  <span className="text-[var(--ink-muted)]">
                    {item.playedAt.slice(0, 10)}
                  </span>
                </span>
              </label>
            ))
          )}
        </div>
      ) : null}

      <GrimoireConfirmDialog
        open={confirmBatchOpen}
        dialogKey="global-stats-batch-include"
        title={t('stats:global.contrib.batchConfirmTitle')}
        description={t('stats:global.contrib.batchConfirmDesc', {
          count: status.unincludedEligibleMatches,
        })}
        confirmLabel={t('stats:global.contrib.batchBtn', {
          count: status.unincludedEligibleMatches,
        })}
        onCancel={() => setConfirmBatchOpen(false)}
        onConfirm={() => {
          setConfirmBatchOpen(false)
          void onBatchInclude(true)
        }}
      />

      <GrimoireConfirmDialog
        open={confirmDisableOpen}
        dialogKey="global-stats-disable-opt-in"
        title={t('stats:global.contrib.disableConfirmTitle')}
        description={t('stats:global.contrib.disableConfirmDesc')}
        confirmLabel={t('stats:global.contrib.disableBtn')}
        tone="danger"
        onCancel={() => setConfirmDisableOpen(false)}
        onConfirm={() => {
          setConfirmDisableOpen(false)
          void onToggleOptIn(false)
        }}
      />
    </section>
  )
}
