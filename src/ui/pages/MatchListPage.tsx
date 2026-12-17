import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import type { Match } from '@/domain'
import { getMatchService } from '@/application'
import { computeMatchStats } from '@/lib/matchStats'
import { generateNumberedPlayerNames } from '@/lib/quickAddPlayers'
import { localizeScriptName } from '@/lib/roleLocalization'
import { attachSavedScriptLink } from '@/lib/scriptVersioning'
import { useAppSettings } from '../hooks/useAppSettings'
import { useCustomScripts } from '../hooks/useCustomScripts'
import { useLocale } from '../hooks/useLocale'
import { getPlayerNameFormatConfig } from '../lib/appSettings'
import { loadPlayerAliases } from '../lib/playerAliasStorage'
import {
  countMatchStatuses,
  filterMatches,
  type MatchStatusCounts,
  type MatchStatusFilter,
} from '../lib/matchListUtils'
import {
  MOTION_SPRINGS,
  motionExitTransition,
  motionSpring,
  motionTransition,
} from '../lib/motionPrefs'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import { usePageTransition } from '../hooks/usePageTransition'
import {
  DraftingRuleDivider,
  TarotCornerBrackets,
} from '../components/GrimoireOrnaments'
import { DraftingEmptyEmblem } from '../components/DraftingEmptyEmblem'
import { GrimoireSkeleton } from '../components/GrimoireSkeleton'
import { GrimoireConfirmDialog } from '../components/motion/GrimoireConfirmDialog'
import {
  CompactMatchCard,
  FeaturedMatchCard,
} from '../components/home/MatchArchiveCards'
import {
  HomeScriptSelector,
  resolveSelectedScriptLabel,
  StorytellerHomeRail,
  type HomeLaunchScriptChoice,
} from '../components/home/StorytellerHomeRail'

const STATUS_FILTER_OPTIONS: readonly {
  id: MatchStatusFilter
  labelKey: 'filter.all' | 'filter.ongoing' | 'filter.finished'
}[] = [
  { id: 'all', labelKey: 'filter.all' },
  { id: 'ongoing', labelKey: 'filter.ongoing' },
  { id: 'finished', labelKey: 'filter.finished' },
]

function MatchArchiveToolbar({
  searchQuery,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  counts,
  motionOn,
}: {
  searchQuery: string
  onSearchChange: (next: string) => void
  statusFilter: MatchStatusFilter
  onStatusFilterChange: (next: MatchStatusFilter) => void
  counts: MatchStatusCounts
  motionOn: boolean
}) {
  const { t } = useLocale()
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="relative flex-1 sm:max-w-xs">
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          data-testid="home-search-input"
          aria-label={t('home:searchAria')}
          placeholder={t('home:searchPlaceholder')}
          className="min-h-9 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-1.5 pr-12 text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 focus:border-[var(--brass)] focus:outline-none"
        />
        {searchQuery ? (
          <button
            type="button"
            onClick={() => onSearchChange('')}
            className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-[2px] px-1.5 py-0.5 text-[11px] text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)]"
          >
            {t('common:actions.clear')}
          </button>
        ) : null}
      </div>

      <LayoutGroup id="home-status-filter">
        <div
          role="tablist"
          aria-label={t('home:statusFilterAria')}
          className="inline-flex w-full shrink-0 items-center rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/85 p-0.5 sm:w-auto"
        >
          {STATUS_FILTER_OPTIONS.map((opt) => {
            const active = statusFilter === opt.id
            const count = counts[opt.id]
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`home-filter-${opt.id}`}
                onClick={() => onStatusFilterChange(opt.id)}
                className={`relative flex-1 px-3 py-1 text-xs transition-colors sm:flex-initial touch-manipulation ${
                  active
                    ? 'font-medium text-[var(--ink)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {active ? (
                  <motion.span
                    layoutId="home-status-filter-pill"
                    data-testid="home-status-pill"
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/55 bg-[var(--bg-elevated)] shadow-xs"
                    transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                  />
                ) : null}
                <span className="relative z-10 inline-flex items-center gap-1 whitespace-nowrap">
                  <span>{t(`home:${opt.labelKey}`)}</span>
                  <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                    {count}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
      </LayoutGroup>
    </div>
  )
}

function MatchListEmptyState({
  hasAnyMatches,
  creating,
  onCreateMatch,
  onResetFilters,
}: {
  hasAnyMatches: boolean
  creating: boolean
  onCreateMatch: () => void
  onResetFilters: () => void
}) {
  const { t } = useLocale()
  return (
    <div className="grimoire-sheet relative overflow-hidden px-6 py-12 text-center">
      <TarotCornerBrackets ornate />
      <DraftingEmptyEmblem
        variant={hasAnyMatches ? 'lens' : 'folio'}
        className="relative z-10 mx-auto mb-3 size-11 opacity-80"
      />
      <p className="font-manuscript relative z-10 text-base text-[var(--ink)]">
        {hasAnyMatches ? t('home:empty.noMatches') : t('home:empty.emptyList')}
      </p>
      <div className="relative z-10 mt-4 flex justify-center">
        {hasAnyMatches ? (
          <button
            type="button"
            onClick={onResetFilters}
            className="btn-secondary min-h-9 px-4 text-xs"
          >
            {t('home:empty.resetFilters')}
          </button>
        ) : (
          <button
            type="button"
            disabled={creating}
            onClick={onCreateMatch}
            className="btn-primary min-h-10 px-5 text-xs"
          >
            {creating ? t('home:actions.creating') : t('home:actions.newMatch')}
          </button>
        )}
      </div>
    </div>
  )
}

export function MatchListPage() {
  const { locale, t } = useLocale()
  const navigate = useNavigate()
  const pageTransition = usePageTransition()
  const motionOn = useMotionEnabled()
  const { settings } = useAppSettings()
  const { scripts: customScripts, markUsed } = useCustomScripts()
  const [matches, setMatches] = useState<Match[]>([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [pendingDeleteMatch, setPendingDeleteMatch] = useState<Match | null>(
    null,
  )
  const [deletingMatch, setDeletingMatch] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<MatchStatusFilter>('all')
  const [selectedScript, setSelectedScript] = useState<HomeLaunchScriptChoice>({
    kind: 'official',
    editionId: 'tb',
  })
  const [mobileScriptPickerOpen, setMobileScriptPickerOpen] = useState(false)

  const effectiveSelectedScript: HomeLaunchScriptChoice =
    selectedScript.kind === 'custom' &&
    !customScripts.some((s) => s.id === selectedScript.scriptId)
      ? { kind: 'official', editionId: 'tb' }
      : selectedScript

  const reload = useCallback(async () => {
    setLoading(true)
    try {
      setMatches(await getMatchService().list())
    } catch (e) {
      setError(e instanceof Error ? e.message : t('home:errors.loadFailed'))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const list = await getMatchService().list()
        if (!cancelled) setMatches(list)
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : t('home:errors.loadFailed'))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [t])

  async function createMatch() {
    setCreating(true)
    setError(null)
    try {
      const nameFormat = getPlayerNameFormatConfig(settings)
      const initialSeatNames =
        settings.defaultSeatCount > 0
          ? generateNumberedPlayerNames([], settings.defaultSeatCount, nameFormat)
          : undefined
      const matchOptions = {
        initialSeatNames,
        initialPhaseMode: settings.initialPhaseMode,
      }
      const chosenCustom =
        effectiveSelectedScript.kind === 'custom'
          ? customScripts.find((s) => s.id === effectiveSelectedScript.scriptId)
          : undefined
      let match: Match
      if (chosenCustom) {
        match = await getMatchService().createFromScriptSnapshot(
          attachSavedScriptLink(chosenCustom.snapshot, chosenCustom),
          undefined,
          matchOptions,
        )
        void markUsed(chosenCustom.id)
      } else {
        const editionId =
          effectiveSelectedScript.kind === 'official'
            ? effectiveSelectedScript.editionId
            : 'tb'
        match = await getMatchService().createFromOfficialEdition(
          editionId,
          undefined,
          matchOptions,
        )
      }
      navigate(`/matches/${match.id}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : t('home:errors.createFailed'))
      setCreating(false)
    }
  }

  async function confirmDeleteMatch() {
    if (!pendingDeleteMatch || deletingMatch) return
    const target = pendingDeleteMatch
    setDeletingMatch(true)
    try {
      await getMatchService().delete(target.id)
      setPendingDeleteMatch(null)
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : t('home:errors.deleteFailed'))
    } finally {
      setDeletingMatch(false)
    }
  }

  const summaryStats = useMemo(
    () =>
      computeMatchStats(
        matches,
        { timeRange: 'all', minGames: 1 },
        loadPlayerAliases(),
      ),
    [matches],
  )
  const statusCounts = useMemo(() => countMatchStatuses(matches), [matches])
  const filteredMatches = useMemo(
    () => filterMatches(matches, searchQuery, statusFilter),
    [matches, searchQuery, statusFilter],
  )
  const featuredMatch = filteredMatches[0] ?? null
  const remainingMatches = filteredMatches.slice(1)

  const selectedScriptLabel = resolveSelectedScriptLabel(
    effectiveSelectedScript,
    customScripts,
    locale,
  )

  return (
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px] xl:gap-6">
      <section className="flex min-w-0 flex-col gap-3 sm:gap-4">
        <header className="pt-0.5 sm:pt-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-baseline gap-2">
              <h2 className="heading-page">{t('home:title')}</h2>
              <span className="font-manuscript text-xs tracking-[0.08em] text-[var(--brass)] tabular-nums">
                {t('home:matchCount', { count: matches.length })}
              </span>
            </div>
            <button
              type="button"
              disabled={creating}
              data-testid="mobile-home-new-match-btn"
              onClick={() => void createMatch()}
              className="btn-primary min-h-8 shrink-0 px-3 py-1 text-xs shadow-xs xl:hidden touch-manipulation"
            >
              {creating ? t('home:actions.creating') : t('home:actions.newMatchShort')}
            </button>
          </div>
        </header>

        <DraftingRuleDivider />

        {/* Mobile/Tablet (< xl) collapsible quick script switcher above match cards */}
        <div className="grimoire-sheet px-3 py-2 xl:hidden">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5 text-xs">
              <span
                aria-hidden="true"
                className="size-1.5 shrink-0 rotate-45 bg-[var(--accent)]"
              />
              <span className="shrink-0 text-[var(--ink-muted)]">
                {t('home:rail.launchScript')}
              </span>
              <span
                data-testid="mobile-home-script-label"
                className="truncate font-semibold text-[var(--ink)]"
              >
                {selectedScriptLabel}
              </span>
            </div>
            <button
              type="button"
              data-testid="mobile-home-script-toggle"
              aria-expanded={mobileScriptPickerOpen}
              onClick={() => setMobileScriptPickerOpen((v) => !v)}
              className="btn-ghost min-h-7 shrink-0 px-2 py-0.5 text-xs font-medium text-[var(--accent-soft)] touch-manipulation"
            >
              {mobileScriptPickerOpen
                ? `${t('home:actions.hideScriptPicker')} ▴`
                : `${t('home:actions.changeScript')} ▾`}
            </button>
          </div>

          <AnimatePresence initial={false}>
            {mobileScriptPickerOpen ? (
              <motion.div
                key="mobile-home-script-picker"
                data-testid="mobile-home-script-picker"
                initial={motionOn ? { opacity: 0, y: -4 } : false}
                animate={{ opacity: 1, y: 0, pointerEvents: 'auto' }}
                exit={
                  motionOn
                    ? {
                        opacity: 0,
                        y: -4,
                        pointerEvents: 'none',
                        transition: motionExitTransition(true, 0.14),
                      }
                    : { opacity: 0, pointerEvents: 'none' }
                }
                transition={motionTransition(motionOn, 0.18)}
                className="mt-2 border-t border-[var(--line)]/75 pt-2.5"
              >
                <HomeScriptSelector
                  scopeId="home-script-source-mobile"
                  testIdPrefix="mobile-home"
                  selectedScript={effectiveSelectedScript}
                  onSelectScript={(next) => {
                    setSelectedScript(next)
                    setMobileScriptPickerOpen(false)
                  }}
                  customScripts={customScripts}
                  motionOn={motionOn}
                  pageTransition={pageTransition}
                />
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>

        <MatchArchiveToolbar
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          counts={statusCounts}
          motionOn={motionOn}
        />

        {error ? (
          <p className="whitespace-pre-wrap rounded-[2px] border border-[var(--danger)]/40 bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--danger)]">
            {error}
          </p>
        ) : null}

        {loading ? (
          <GrimoireSkeleton variant="home" label={t('common:loading.generic')} />
        ) : filteredMatches.length === 0 ? (
          <MatchListEmptyState
            hasAnyMatches={matches.length > 0}
            creating={creating}
            onCreateMatch={() => void createMatch()}
            onResetFilters={() => {
              setSearchQuery('')
              setStatusFilter('all')
            }}
          />
        ) : (
          <div className="flex flex-col gap-4">
            <AnimatePresence mode="popLayout" initial={false}>
              {featuredMatch ? (
                <FeaturedMatchCard
                  key={featuredMatch.id}
                  match={featuredMatch}
                  motionOn={motionOn}
                  pageTransition={pageTransition}
                  onDelete={() => setPendingDeleteMatch(featuredMatch)}
                />
              ) : null}
            </AnimatePresence>

            {remainingMatches.length > 0 ? (
              <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <AnimatePresence mode="popLayout" initial={false}>
                  {remainingMatches.map((match, index) => (
                    <CompactMatchCard
                      key={match.id}
                      match={match}
                      index={index}
                      motionOn={motionOn}
                      pageTransition={pageTransition}
                      onDelete={() => setPendingDeleteMatch(match)}
                    />
                  ))}
                </AnimatePresence>
              </ul>
            ) : null}
          </div>
        )}
      </section>

      <StorytellerHomeRail
        settings={settings}
        creating={creating}
        selectedScript={effectiveSelectedScript}
        onSelectScript={setSelectedScript}
        customScripts={customScripts}
        summaryStats={summaryStats}
        motionOn={motionOn}
        onCreateMatch={() => void createMatch()}
        pageTransition={pageTransition}
      />

      <GrimoireConfirmDialog
        open={pendingDeleteMatch !== null}
        dialogKey="delete-match-confirm"
        title={t('home:deleteConfirm.title')}
        description={
          pendingDeleteMatch
            ? t('home:deleteConfirm.description', {
                name:
                  pendingDeleteMatch.title ||
                  localizeScriptName(pendingDeleteMatch.script, locale),
              })
            : ''
        }
        confirmLabel={
          deletingMatch
            ? t('home:deleteConfirm.deleting')
            : t('home:deleteConfirm.title')
        }
        cancelLabel={t('common:actions.cancel')}
        busy={deletingMatch}
        testId="delete-match-confirm-dialog"
        onCancel={() => setPendingDeleteMatch(null)}
        onConfirm={() => void confirmDeleteMatch()}
      />
    </div>
  )
}
