import { useLocale } from '../../../hooks/useLocale'
import type {
  GlobalStatsFilterParams,
  GlobalStatsPayload,
  GlobalStatsPlayerBucket,
  GlobalStatsScope,
  GlobalStatsTimeRange,
} from '../../../lib/globalStatsApi'
import {
  StatsFilterSelectPopover,
  type StatsFilterOption,
} from '../StatsFilterSelect'

interface GlobalFilterRulerProps {
  filters: GlobalStatsFilterParams
  availableScripts: GlobalStatsPayload['availableScripts']
  onChange: (patch: Partial<GlobalStatsFilterParams>) => void
  onReset: () => void
}

const MIN_MATCH_OPTIONS = [1, 3, 5, 10, 20] as const

/** Architectural filter bar for cross-filtering global stats leaderboard dimensions. */
export function GlobalFilterRuler({
  filters,
  availableScripts,
  onChange,
  onReset,
}: GlobalFilterRulerProps) {
  const { locale, t } = useLocale()
  const isDirty =
    filters.timeRange !== 'all' ||
    filters.playerBucket !== 'all' ||
    filters.scope !== 'all' ||
    filters.minMatches !== 3 ||
    filters.scriptKey !== ''

  const timeOptions: StatsFilterOption<GlobalStatsTimeRange>[] = [
    { value: 'all', label: t('stats:filters.timeAll') },
    { value: '30d', label: t('stats:filters.time30d') },
    { value: '90d', label: t('stats:filters.time90d') },
    { value: 'year', label: t('stats:filters.timeYear') },
  ]

  const bucketOptions: StatsFilterOption<GlobalStatsPlayerBucket>[] = [
    { value: 'all', label: t('stats:global.filters.bucketAll') },
    { value: '5-6', label: t('stats:global.filters.bucket5_6') },
    { value: '7-9', label: t('stats:global.filters.bucket7_9') },
    { value: '10-12', label: t('stats:global.filters.bucket10_12') },
    { value: '13+', label: t('stats:global.filters.bucket13p') },
  ]

  const scopeOptions: StatsFilterOption<GlobalStatsScope>[] = [
    { value: 'all', label: t('stats:global.filters.scopeAll') },
    { value: 'official', label: t('stats:global.filters.scopeOfficial') },
    { value: 'custom', label: t('stats:global.filters.scopeCustom') },
  ]

  const minOptions: StatsFilterOption<number>[] = MIN_MATCH_OPTIONS.map((n) => ({
    value: n,
    label: t('stats:global.filters.minOption', { count: n }),
  }))

  const scriptOptions: StatsFilterOption<string>[] = [
    { value: '', label: t('stats:global.filters.scriptAll') },
    ...availableScripts.map((s) => ({
      value: s.scriptKey,
      label: locale === 'en' ? s.nameEn : s.nameZh,
    })),
  ]

  return (
    <section
      aria-label={t('stats:filters.barAria')}
      className="grimoire-sheet flex flex-col gap-2 px-3 py-2.5 sm:sticky sm:top-2 sm:z-20 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3 sm:px-4 sm:py-3"
    >
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
        <StatsFilterSelectPopover
          label={t('stats:filters.time')}
          ariaLabel={t('stats:filters.timeAria')}
          value={filters.timeRange}
          options={timeOptions}
          isActiveFilter={filters.timeRange !== 'all'}
          triggerTestId="global-filter-time"
          menuTestId="global-filter-time-menu"
          onChange={(timeRange) => onChange({ timeRange })}
        />

        <StatsFilterSelectPopover
          label={t('stats:global.filters.bucket')}
          ariaLabel={t('stats:global.filters.bucket')}
          value={filters.playerBucket}
          options={bucketOptions}
          isActiveFilter={filters.playerBucket !== 'all'}
          triggerTestId="global-filter-bucket"
          menuTestId="global-filter-bucket-menu"
          onChange={(playerBucket) => onChange({ playerBucket })}
        />

        <StatsFilterSelectPopover
          label={t('stats:global.filters.scope')}
          ariaLabel={t('stats:global.filters.scope')}
          value={filters.scope}
          options={scopeOptions}
          isActiveFilter={filters.scope !== 'all'}
          triggerTestId="global-filter-scope"
          menuTestId="global-filter-scope-menu"
          onChange={(scope) => onChange({ scope, scriptKey: '' })}
        />

        <StatsFilterSelectPopover
          label={t('stats:global.filters.minMatches')}
          ariaLabel={t('stats:global.filters.minMatches')}
          value={filters.minMatches}
          options={minOptions}
          isActiveFilter={filters.minMatches !== 3}
          triggerTestId="global-filter-min"
          menuTestId="global-filter-min-menu"
          onChange={(minMatches) => onChange({ minMatches })}
        />

        {availableScripts.length > 0 ? (
          <StatsFilterSelectPopover
            label={t('stats:global.filters.script')}
            ariaLabel={t('stats:global.filters.script')}
            value={filters.scriptKey}
            options={scriptOptions}
            isActiveFilter={filters.scriptKey !== ''}
            triggerTestId="global-filter-script"
            menuTestId="global-filter-script-menu"
            searchable
            searchPlaceholder={t('stats:global.filters.scriptSearchPlaceholder')}
            searchEmptyText={t('stats:global.filters.scriptSearchEmpty')}
            onChange={(scriptKey) => onChange({ scriptKey })}
          />
        ) : null}
      </div>

      {isDirty ? (
        <button
          type="button"
          data-testid="global-filter-reset"
          onClick={onReset}
          className="btn-ghost min-h-8 border border-[var(--line)]/80 px-2.5 py-1 text-xs text-[var(--accent-soft)] hover:text-[var(--accent)] sm:ml-auto"
        >
          {t('stats:global.filters.reset')}
        </button>
      ) : null}
    </section>
  )
}
