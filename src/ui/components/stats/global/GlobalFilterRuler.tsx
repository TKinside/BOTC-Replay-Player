import { useLocale } from '../../../hooks/useLocale'
import type {
  GlobalStatsFilterParams,
  GlobalStatsPayload,
  GlobalStatsPlayerBucket,
  GlobalStatsScope,
  GlobalStatsTimeRange,
} from '../../../lib/globalStatsApi'

interface GlobalFilterRulerProps {
  filters: GlobalStatsFilterParams
  availableScripts: GlobalStatsPayload['availableScripts']
  onChange: (patch: Partial<GlobalStatsFilterParams>) => void
  onReset: () => void
}

const SELECT_CLS =
  'min-h-8 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]'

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

  return (
    <section
      aria-label={t('stats:filters.barAria')}
      className="grimoire-sheet flex flex-wrap items-center gap-2.5 px-3 py-2.5 sm:px-4"
    >
      <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
        <span>{t('stats:filters.time')}</span>
        <select
          data-testid="global-filter-time"
          value={filters.timeRange}
          onChange={(e) =>
            onChange({ timeRange: e.target.value as GlobalStatsTimeRange })
          }
          className={SELECT_CLS}
        >
          <option value="all">{t('stats:filters.timeAll')}</option>
          <option value="30d">{t('stats:filters.time30d')}</option>
          <option value="90d">{t('stats:filters.time90d')}</option>
          <option value="year">{t('stats:filters.timeYear')}</option>
        </select>
      </label>

      <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
        <span>{t('stats:global.filters.bucket')}</span>
        <select
          data-testid="global-filter-bucket"
          value={filters.playerBucket}
          onChange={(e) =>
            onChange({ playerBucket: e.target.value as GlobalStatsPlayerBucket })
          }
          className={SELECT_CLS}
        >
          <option value="all">{t('stats:global.filters.bucketAll')}</option>
          <option value="5-6">{t('stats:global.filters.bucket5_6')}</option>
          <option value="7-9">{t('stats:global.filters.bucket7_9')}</option>
          <option value="10-12">{t('stats:global.filters.bucket10_12')}</option>
          <option value="13+">{t('stats:global.filters.bucket13p')}</option>
        </select>
      </label>

      <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
        <span>{t('stats:global.filters.scope')}</span>
        <select
          data-testid="global-filter-scope"
          value={filters.scope}
          onChange={(e) =>
            onChange({ scope: e.target.value as GlobalStatsScope, scriptKey: '' })
          }
          className={SELECT_CLS}
        >
          <option value="all">{t('stats:global.filters.scopeAll')}</option>
          <option value="official">{t('stats:global.filters.scopeOfficial')}</option>
          <option value="custom">{t('stats:global.filters.scopeCustom')}</option>
        </select>
      </label>

      <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
        <span>{t('stats:global.filters.minMatches')}</span>
        <select
          data-testid="global-filter-min"
          value={filters.minMatches}
          onChange={(e) => onChange({ minMatches: Number(e.target.value) })}
          className={SELECT_CLS}
        >
          {[1, 3, 5, 10].map((n) => (
            <option key={n} value={n}>
              {t('stats:global.filters.minOption', { count: n })}
            </option>
          ))}
        </select>
      </label>

      {availableScripts.length > 0 ? (
        <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
          <span>{t('stats:global.filters.script')}</span>
          <select
            data-testid="global-filter-script"
            value={filters.scriptKey}
            onChange={(e) => onChange({ scriptKey: e.target.value })}
            className={`${SELECT_CLS} max-w-[200px]`}
          >
            <option value="">{t('stats:global.filters.scriptAll')}</option>
            {availableScripts.map((s) => (
              <option key={s.scriptKey} value={s.scriptKey}>
                {locale === 'en' ? s.nameEn : s.nameZh}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {isDirty ? (
        <button
          type="button"
          onClick={onReset}
          className="btn-ghost ml-auto min-h-8 px-2.5 py-1 text-xs"
        >
          {t('stats:global.filters.reset')}
        </button>
      ) : null}
    </section>
  )
}
