import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useLocale } from '../../../hooks/useLocale'
import { useMinimumLoadingDuration } from '../../../hooks/useMinimumLoadingDuration'
import { useMotionEnabled } from '../../../hooks/useMotionLevel'
import {
  fetchGlobalScriptDetail,
  type GlobalScriptDetailPayload,
  type GlobalStatsFactionFilter,
  type GlobalStatsFilterParams,
  type GlobalStatsScriptItem,
} from '../../../lib/globalStatsApi'
import {
  countGlobalRolesByFaction,
  DEFAULT_ROLE_SORT,
  DEFAULT_SCRIPT_SORT,
  filterAndSortGlobalRoles,
  filterAndSortGlobalScripts,
  scriptDefaultSortDir,
  toggleSortState,
  type GlobalRoleSortKey,
  type GlobalScriptSortKey,
  type SortState,
} from '../../../lib/globalStatsSort'
import { FACTION_COLOR } from '../../../lib/factionColor'
import { motionExitTransition, motionTransition } from '../../../lib/motionPrefs'
import { TarotCornerBrackets } from '../../GrimoireOrnaments'
import { AstrolabeLoader } from '../../motion/AstrolabeLoader'
import { CopperplateRankSeal, ObservatoryRateBar } from '../StatsLedgerTabs'
import {
  GlobalSortPillBar,
  SortableColumnHeader,
  type SortPillOption,
} from './GlobalSortControls'

const BUCKET_LABEL_KEYS = {
  '5-6': 'stats:global.filters.bucket5_6',
  '7-9': 'stats:global.filters.bucket7_9',
  '10-12': 'stats:global.filters.bucket10_12',
  '13+': 'stats:global.filters.bucket13p',
} as const

const FACTION_OPTIONS = [
  { id: 'all', labelKey: 'stats:global.roles.factionAll' },
  { id: 'townsfolk', labelKey: 'stats:global.roles.factionTownsfolk' },
  { id: 'outsider', labelKey: 'stats:global.roles.factionOutsider' },
  { id: 'minion', labelKey: 'stats:global.roles.factionMinion' },
  { id: 'demon', labelKey: 'stats:global.roles.factionDemon' },
  { id: 'traveler', labelKey: 'stats:global.roles.factionTraveler' },
] as const satisfies ReadonlyArray<{ id: GlobalStatsFactionFilter; labelKey: string }>

function ScriptDetailDrawer({
  scriptKey,
  filters,
  isGlobalFilterActive,
  onToggleGlobalFilter,
  onClose,
}: {
  scriptKey: string
  filters: Pick<GlobalStatsFilterParams, 'timeRange' | 'playerBucket' | 'minMatches'>
  isGlobalFilterActive: boolean
  onToggleGlobalFilter: (scriptKey: string) => void
  onClose: () => void
}) {
  const { locale, t } = useLocale()
  const motionOn = useMotionEnabled()
  const { timeRange, playerBucket, minMatches } = filters
  const [detail, setDetail] = useState<GlobalScriptDetailPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  const [roleQuery, setRoleQuery] = useState('')
  const [roleFaction, setRoleFaction] = useState<GlobalStatsFactionFilter>('all')
  const [roleSort, setRoleSort] = useState<SortState<GlobalRoleSortKey>>(DEFAULT_ROLE_SORT)

  const requestKey = `${scriptKey}:${timeRange}:${playerBucket}:${minMatches}`
  const loading = loadedKey !== requestKey
  const showDetailLoading = useMinimumLoadingDuration(loading, 240)

  useEffect(() => {
    const controller = new AbortController()
    void fetchGlobalScriptDetail(
      scriptKey,
      { timeRange, playerBucket, minMatches },
      controller.signal,
    )
      .then((res) => {
        if (!controller.signal.aborted) {
          setDetail(res)
          setError(null)
          setLoadedKey(requestKey)
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setDetail(null)
          setError(err instanceof Error ? err.message : t('stats:global.loadFailed'))
          setLoadedKey(requestKey)
        }
      })
    return () => controller.abort()
  }, [scriptKey, timeRange, playerBucket, minMatches, requestKey, t])

  const factionCounts = useMemo(
    () => countGlobalRolesByFaction(detail?.roles ?? []),
    [detail?.roles],
  )

  const visibleRoles = useMemo(
    () =>
      filterAndSortGlobalRoles(detail?.roles ?? [], {
        faction: roleFaction,
        query: roleQuery,
        sort: roleSort,
      }),
    [detail?.roles, roleFaction, roleQuery, roleSort],
  )

  function handleRoleSort(key: GlobalRoleSortKey) {
    setRoleSort((cur) => toggleSortState(cur, key))
  }

  return (
    <motion.div
      data-testid="global-script-detail"
      style={{ transformOrigin: 'top center' }}
      initial={motionOn ? { opacity: 0, rotateX: -5, y: -6 } : false}
      animate={{ opacity: 1, rotateX: 0, y: 0 }}
      exit={
        motionOn
          ? {
              opacity: 0,
              rotateX: -3,
              y: -4,
              pointerEvents: 'none',
              transition: motionExitTransition(motionOn, 0.13),
            }
          : { opacity: 0, pointerEvents: 'none' }
      }
      transition={motionTransition(motionOn, 0.22)}
      className="grimoire-sheet relative space-y-4 overflow-hidden pt-4 pr-4 pb-6 pl-5"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-[3px] bg-[var(--crystal)]"
      />
      <TarotCornerBrackets className="z-10" />
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-2.5">
        <h4 className="font-manuscript text-base font-semibold text-[var(--ink)]">
          {!showDetailLoading && detail
            ? locale === 'en'
              ? detail.script.nameEn
              : detail.script.nameZh
            : t('stats:global.scripts.detailLoading')}
        </h4>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="global-script-apply-filter-btn"
            aria-pressed={isGlobalFilterActive}
            onClick={() => onToggleGlobalFilter(scriptKey)}
            className={`min-h-8 rounded-[2px] border px-2.5 py-1 text-xs transition-colors touch-manipulation ${
              isGlobalFilterActive
                ? 'border-[var(--brass)] bg-[var(--brass)]/14 font-medium text-[var(--accent)]'
                : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink)] hover:border-[var(--brass)]'
            }`}
          >
            {isGlobalFilterActive
              ? t('stats:global.scripts.clearGlobalFilterBtn')
              : t('stats:global.scripts.applyGlobalFilterBtn')}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary min-h-8 px-2.5 py-1 text-xs"
          >
            {t('stats:global.scripts.detailClose')}
          </button>
        </div>
      </div>

      {showDetailLoading ? (
        <div className="relative z-10 flex justify-center py-6">
          <AstrolabeLoader
            label={t('stats:global.scripts.detailLoading')}
            delayMs={0}
          />
        </div>
      ) : error || !detail ? (
        <p className="relative z-10 py-4 text-center text-xs text-[var(--danger)]">
          {error ?? t('stats:global.loadFailed')}
        </p>
      ) : (
        <div className="relative z-10 space-y-4">
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {detail.playerBuckets.map((b) => (
              <div
                key={b.bucket}
                className="flex flex-col gap-1.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-xs tabular-nums"
              >
                <div className="font-medium text-[var(--ink)]">
                  {t(BUCKET_LABEL_KEYS[b.bucket])}
                </div>
                <div className="text-[var(--ink-muted)]">
                  {t('stats:global.overview.matchesCount', { count: b.matches })}
                  {b.goodRate !== null ? (
                    <>
                      {' · '}
                      <span className="text-[var(--good)]">{b.goodRate.toFixed(1)}%</span>
                      {' / '}
                      <span className="text-[var(--evil)]">{(100 - b.goodRate).toFixed(1)}%</span>
                    </>
                  ) : null}
                </div>
                <ObservatoryRateBar
                  ratio={b.matches > 0 && b.goodRate !== null ? b.goodRate / 100 : null}
                  color="var(--good)"
                  secondaryColor="var(--evil)"
                  className="mt-0.5 h-[3px]"
                />
              </div>
            ))}
          </div>

          <div className="space-y-2.5 pb-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h5 className="text-xs font-semibold text-[var(--ink)]">
                {t('stats:global.scripts.detailRolesHeading')}
              </h5>
              <input
                type="search"
                data-testid="global-script-detail-role-search"
                value={roleQuery}
                onChange={(e) => setRoleQuery(e.target.value)}
                placeholder={t('stats:global.roles.searchPlaceholder')}
                aria-label={t('stats:global.roles.searchAria')}
                className="min-h-8 w-48 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {FACTION_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`global-script-detail-faction-${opt.id}`}
                  aria-pressed={roleFaction === opt.id}
                  onClick={() => setRoleFaction(opt.id)}
                  className={`min-h-7 rounded-[2px] border px-2 py-0.5 text-[11px] transition-colors touch-manipulation ${
                    roleFaction === opt.id
                      ? 'border-[var(--brass)] bg-[var(--bg-elevated)] font-medium text-[var(--accent)]'
                      : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span>{t(opt.labelKey)}</span>
                  <span className="ml-1 font-mono text-[10px] opacity-75 tabular-nums">
                    {factionCounts[opt.id]}
                  </span>
                </button>
              ))}
            </div>

            {visibleRoles.length === 0 ? (
              <p className="rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-deep)]/35 px-4 py-6 text-center text-xs text-[var(--ink-muted)]">
                {t('stats:global.roles.filteredEmpty')}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--line)] text-left text-[11px] text-[var(--ink-muted)]">
                      <th className="py-1.5 pr-3 font-medium">
                        {t('stats:global.roles.colRole')}
                      </th>
                      <SortableColumnHeader
                        label={t('stats:global.roles.colAppearances')}
                        active={roleSort.key === 'appearances'}
                        dir={roleSort.dir}
                        testId="global-script-detail-col-appearances"
                        className="px-2 py-1.5"
                        onClick={() => handleRoleSort('appearances')}
                      />
                      <SortableColumnHeader
                        label={t('stats:global.roles.colPickRate')}
                        active={roleSort.key === 'pickRate'}
                        dir={roleSort.dir}
                        testId="global-script-detail-col-pickRate"
                        className="px-2 py-1.5"
                        onClick={() => handleRoleSort('pickRate')}
                      />
                      <SortableColumnHeader
                        label={t('stats:global.roles.colWinRate')}
                        active={roleSort.key === 'winRate'}
                        dir={roleSort.dir}
                        testId="global-script-detail-col-winRate"
                        className="px-2 py-1.5"
                        onClick={() => handleRoleSort('winRate')}
                      />
                      <SortableColumnHeader
                        label={t('stats:global.roles.colSurvivalRate')}
                        active={roleSort.key === 'survivalRate'}
                        dir={roleSort.dir}
                        testId="global-script-detail-col-survivalRate"
                        className="py-1.5 pl-2"
                        onClick={() => handleRoleSort('survivalRate')}
                      />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]/60 tabular-nums">
                    {visibleRoles.map((r) => (
                      <tr key={r.roleKey}>
                        <td className="py-1.5 pr-3">
                          <span
                            className="font-medium"
                            style={{
                              color:
                                FACTION_COLOR[r.faction as keyof typeof FACTION_COLOR] ??
                                FACTION_COLOR.unknown,
                            }}
                          >
                            {locale === 'en' ? r.nameEn : r.nameZh}
                          </span>
                        </td>
                        <td className="px-2 py-1.5 text-right text-[var(--ink)]">
                          {r.appearances}
                        </td>
                        <td className="px-2 py-1.5 text-right text-[var(--ink-muted)]">
                          {r.pickRate !== null ? `${r.pickRate.toFixed(1)}%` : '—'}
                        </td>
                        <td className="px-2 py-1.5 text-right text-[var(--ink)]">
                          {r.winRate !== null ? `${r.winRate.toFixed(1)}%` : '—'}
                        </td>
                        <td className="py-1.5 pl-2 text-right text-[var(--ink-muted)]">
                          {r.survivalRate !== null ? `${r.survivalRate.toFixed(1)}%` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </motion.div>
  )
}

/** Qualified script leaderboard table with search, balance sort, and expandable drill-down panel. */
export function GlobalScriptSection({
  scripts,
  filters,
  activeGlobalScriptKey,
  onToggleGlobalScriptFilter,
}: {
  scripts: readonly GlobalStatsScriptItem[]
  filters: Pick<GlobalStatsFilterParams, 'timeRange' | 'playerBucket' | 'minMatches'>
  activeGlobalScriptKey: string
  onToggleGlobalScriptFilter: (scriptKey: string) => void
}) {
  const { locale, t } = useLocale()
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [hideLowDiversity, setHideLowDiversity] = useState(false)
  const [sort, setSort] = useState<SortState<GlobalScriptSortKey>>(DEFAULT_SCRIPT_SORT)

  const sortOptions = useMemo<readonly SortPillOption<GlobalScriptSortKey>[]>(
    () => [
      { key: 'matches', label: t('stats:global.scripts.colMatches') },
      { key: 'storytellerCount', label: t('stats:global.scripts.colStorytellers') },
      { key: 'goodRate', label: t('stats:global.scripts.colGoodRate') },
      {
        key: 'balance',
        label: t('stats:global.scripts.sortBalance'),
        title: t('stats:global.scripts.sortBalanceHint'),
      },
      { key: 'avgPlayers', label: t('stats:global.scripts.colAvgPlayers') },
    ],
    [t],
  )

  const visibleScripts = useMemo(
    () =>
      filterAndSortGlobalScripts(scripts, {
        query,
        hideLowDiversity,
        sort,
      }),
    [scripts, query, hideLowDiversity, sort],
  )

  function handleSort(key: GlobalScriptSortKey) {
    setSort((cur) => toggleSortState(cur, key, scriptDefaultSortDir))
  }

  if (scripts.length === 0) {
    return (
      <div className="grimoire-card relative px-6 py-12 text-center">
        <TarotCornerBrackets className="z-10" />
        <p className="font-manuscript text-sm text-[var(--ink)]">
          {t('stats:global.scripts.empty')}
        </p>
        <p className="mt-1.5 text-xs text-[var(--ink-muted)]">
          {t('stats:global.scripts.emptyHint')}
        </p>
      </div>
    )
  }

  const hasLocalFilter = query.trim() !== '' || hideLowDiversity

  return (
    <div className="space-y-3.5">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            data-testid="global-script-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('stats:global.scripts.searchPlaceholder')}
            aria-label={t('stats:global.scripts.searchAria')}
            className="min-h-8 w-48 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
          />
          <button
            type="button"
            data-testid="global-script-hide-low-diversity"
            aria-pressed={hideLowDiversity}
            onClick={() => setHideLowDiversity((cur) => !cur)}
            className={`min-h-8 rounded-[2px] border px-2.5 py-1 text-xs transition-colors touch-manipulation ${
              hideLowDiversity
                ? 'border-[var(--brass)] bg-[var(--bg-elevated)] font-medium text-[var(--accent)]'
                : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            {t('stats:global.filters.hideLowDiversity')}
          </button>
        </div>

        <GlobalSortPillBar
          ariaLabel={t('stats:global.scripts.sortAria')}
          sort={sort}
          options={sortOptions}
          testIdPrefix="global-script-sort"
          onSelect={handleSort}
        />
      </div>

      {visibleScripts.length === 0 ? (
        <div className="grimoire-card relative space-y-2.5 px-6 py-10 text-center">
          <TarotCornerBrackets className="z-10" />
          <p className="relative z-10 text-xs text-[var(--ink-muted)]">
            {t('stats:global.scripts.filteredEmpty')}
          </p>
          {hasLocalFilter ? (
            <button
              type="button"
              onClick={() => {
                setQuery('')
                setHideLowDiversity(false)
              }}
              className="btn-secondary relative z-10 min-h-8 px-3 py-1 text-xs"
            >
              {t('stats:global.filters.clearLocal')}
            </button>
          ) : null}
        </div>
      ) : (
        <div className="grimoire-card relative overflow-hidden p-3 sm:p-4">
          <TarotCornerBrackets className="z-10" />
          <p className="relative z-10 mb-2.5 text-[11px] text-[var(--ink-muted)]">
            {t('stats:global.scripts.drilldownHint')}
          </p>
          <div className="relative z-10 overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--line)] text-left text-[11px] text-[var(--ink-muted)]">
                  <th className="w-9 py-2 pr-2 text-center font-medium">
                    {t('stats:observatory.colRank', { defaultValue: '#' })}
                  </th>
                  <th className="py-2 pr-3 font-medium">
                    {t('stats:global.scripts.colScript')}
                  </th>
                  <th className="px-2 py-2 font-medium">
                    {t('stats:global.scripts.colType')}
                  </th>
                  <SortableColumnHeader
                    label={t('stats:global.scripts.colMatches')}
                    active={sort.key === 'matches'}
                    dir={sort.dir}
                    testId="global-script-col-matches"
                    className="px-2 py-2"
                    onClick={() => handleSort('matches')}
                  />
                  <SortableColumnHeader
                    label={t('stats:global.scripts.colStorytellers')}
                    active={sort.key === 'storytellerCount'}
                    dir={sort.dir}
                    testId="global-script-col-storytellerCount"
                    className="px-2 py-2"
                    onClick={() => handleSort('storytellerCount')}
                  />
                  <SortableColumnHeader
                    label={t('stats:global.scripts.colGoodRate')}
                    active={sort.key === 'goodRate'}
                    dir={sort.dir}
                    testId="global-script-col-goodRate"
                    className="px-2 py-2"
                    onClick={() => handleSort('goodRate')}
                  />
                  <SortableColumnHeader
                    label={t('stats:global.scripts.colAvgPlayers')}
                    active={sort.key === 'avgPlayers'}
                    dir={sort.dir}
                    testId="global-script-col-avgPlayers"
                    className="py-2 pl-2"
                    onClick={() => handleSort('avgPlayers')}
                  />
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]/65 tabular-nums">
                {visibleScripts.map((s, idx) => {
                  const active = selectedKey === s.scriptKey
                  const isGlobalFiltered = activeGlobalScriptKey === s.scriptKey
                  return (
                    <tr
                      key={s.scriptKey}
                      data-testid={`global-script-row-${s.scriptKey}`}
                      onClick={() => setSelectedKey(active ? null : s.scriptKey)}
                      className={`cursor-pointer transition-colors ${
                        active
                          ? 'bg-[var(--brass)]/12'
                          : isGlobalFiltered
                            ? 'bg-[var(--crystal)]/8 hover:bg-[var(--crystal)]/12'
                            : 'hover:bg-[var(--bg-deep)]/55'
                      }`}
                    >
                      <td className="w-9 py-2.5 pr-2 text-center">
                        <CopperplateRankSeal rank={idx + 1} />
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-manuscript text-sm font-medium text-[var(--ink)]">
                            {locale === 'en' ? s.nameEn : s.nameZh}
                          </span>
                          {isGlobalFiltered ? (
                            <span className="rounded-[2px] border border-[var(--crystal)]/40 bg-[var(--crystal)]/10 px-1.5 py-0.5 text-[10px] text-[var(--crystal)]">
                              {t('stats:global.scripts.activeGlobalFilterBadge')}
                            </span>
                          ) : null}
                          {s.lowDiversity ? (
                            <span className="rounded-[2px] border border-[var(--brass)]/45 bg-[#F7F0DE] px-1.5 py-0.5 text-[10px] text-[#7A5C22]">
                              {t('stats:global.badge.lowDiversity')}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-2 py-2.5">
                        <span
                          className={`rounded-[2px] border px-1.5 py-0.5 text-[10px] ${
                            s.isOfficial
                              ? 'border-[var(--crystal)]/35 bg-[var(--crystal)]/10 text-[var(--crystal)]'
                              : 'border-[var(--line)] bg-[var(--bg-deep)]/70 text-[var(--ink-muted)]'
                          }`}
                        >
                          {s.isOfficial
                            ? t('stats:global.badge.official')
                            : t('stats:global.badge.custom')}
                        </span>
                      </td>
                      <td className="px-2 py-2.5 text-right font-medium text-[var(--ink)]">
                        {s.matches}
                      </td>
                      <td className="px-2 py-2.5 text-right text-[var(--ink-muted)]">
                        {s.storytellerCount}
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        {s.goodRate !== null ? (
                          <div className="ml-auto flex w-20 flex-col items-end gap-1">
                            <span className="font-medium text-[var(--good)]">
                              {s.goodRate.toFixed(1)}%
                            </span>
                            <ObservatoryRateBar
                              ratio={s.goodRate / 100}
                              color="var(--good)"
                              secondaryColor="var(--evil)"
                              className="h-[3px]"
                            />
                          </div>
                        ) : (
                          <span className="text-[var(--ink-muted)]">—</span>
                        )}
                      </td>
                      <td className="py-2.5 pl-2 text-right text-[var(--ink-muted)]">
                        {s.avgPlayers.toFixed(1)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div style={{ perspective: 1200 }}>
        <AnimatePresence mode="popLayout" initial={false}>
          {selectedKey ? (
            <ScriptDetailDrawer
              key={selectedKey}
              scriptKey={selectedKey}
              filters={filters}
              isGlobalFilterActive={activeGlobalScriptKey === selectedKey}
              onToggleGlobalFilter={onToggleGlobalScriptFilter}
              onClose={() => setSelectedKey(null)}
            />
          ) : null}
        </AnimatePresence>
      </div>
    </div>
  )
}
