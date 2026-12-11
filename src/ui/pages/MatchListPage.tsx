import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import type { Match } from '@/domain'
import { getMatchService } from '@/application'
import { computeMatchStats } from '@/lib/matchStats'
import { generateNumberedPlayerNames } from '@/lib/quickAddPlayers'
import { useAppSettings } from '../hooks/useAppSettings'
import { useCustomScripts } from '../hooks/useCustomScripts'
import { getPlayerNameFormatConfig } from '../lib/appSettings'
import { loadPlayerAliases } from '../lib/playerAliasStorage'
import {
  countMatchStatuses,
  filterMatches,
  type MatchStatusCounts,
  type MatchStatusFilter,
} from '../lib/matchListUtils'
import { MOTION_SPRINGS, motionSpring } from '../lib/motionPrefs'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import { usePageTransition } from '../hooks/usePageTransition'
import {
  DraftingRuleDivider,
  TarotCornerBrackets,
} from '../components/GrimoireOrnaments'
import {
  CompactMatchCard,
  FeaturedMatchCard,
} from '../components/home/MatchArchiveCards'
import {
  StorytellerHomeRail,
  type HomeLaunchScriptChoice,
} from '../components/home/StorytellerHomeRail'

const STATUS_FILTER_OPTIONS: readonly {
  id: MatchStatusFilter
  label: string
}[] = [
  { id: 'all', label: '全部' },
  { id: 'ongoing', label: '进行中' },
  { id: 'finished', label: '已完结' },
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
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="relative flex-1 sm:max-w-xs">
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          data-testid="home-search-input"
          aria-label="筛选对局"
          placeholder="搜索标题、剧本、玩家或角色…"
          className="min-h-9 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-1.5 pr-12 text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 focus:border-[var(--brass)] focus:outline-none"
        />
        {searchQuery ? (
          <button
            type="button"
            onClick={() => onSearchChange('')}
            className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-[2px] px-1.5 py-0.5 text-[11px] text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)]"
          >
            清空
          </button>
        ) : null}
      </div>

      <LayoutGroup id="home-status-filter">
        <div
          role="tablist"
          aria-label="对局状态筛选"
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
                  <span>{opt.label}</span>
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
  return (
    <div className="grimoire-sheet relative overflow-hidden px-6 py-12 text-center">
      <TarotCornerBrackets ornate />
      <p className="font-manuscript relative z-10 text-base text-[var(--ink)]">
        {hasAnyMatches ? '当前筛选条件下无匹配对局' : '卷宗尚空，静待首局落笔'}
      </p>
      <p className="relative z-10 mt-1.5 text-xs text-[var(--ink-muted)]">
        {hasAnyMatches
          ? '可清空关键词或切换全部状态查看已有记录。'
          : '可在右侧选择内置官方剧本或个人剧本库开局，进入圆桌后也可随时切换或导入 JSON。'}
      </p>
      <div className="relative z-10 mt-4 flex justify-center">
        {hasAnyMatches ? (
          <button
            type="button"
            onClick={onResetFilters}
            className="btn-secondary min-h-9 px-4 text-xs"
          >
            重置筛选
          </button>
        ) : (
          <button
            type="button"
            disabled={creating}
            onClick={onCreateMatch}
            className="btn-primary min-h-10 px-5 text-xs"
          >
            {creating ? '创建中…' : '+ 新建第一局对局'}
          </button>
        )}
      </div>
    </div>
  )
}

export function MatchListPage() {
  const navigate = useNavigate()
  const pageTransition = usePageTransition()
  const motionOn = useMotionEnabled()
  const { settings } = useAppSettings()
  const { scripts: customScripts, markUsed } = useCustomScripts()
  const [matches, setMatches] = useState<Match[]>([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<MatchStatusFilter>('all')
  const [selectedScript, setSelectedScript] = useState<HomeLaunchScriptChoice>({
    kind: 'official',
    editionId: 'tb',
  })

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
      setError(e instanceof Error ? e.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const list = await getMatchService().list()
        if (!cancelled) setMatches(list)
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : '加载失败')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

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
          chosenCustom.snapshot,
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
      setError(e instanceof Error ? e.message : '创建失败')
      setCreating(false)
    }
  }

  async function removeMatch(id: string) {
    if (!confirm('删除该对局？此操作不可撤销。')) return
    await getMatchService().delete(id)
    await reload()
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

  return (
    <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
      <section className="flex min-w-0 flex-col gap-4">
        <header className="flex flex-col gap-1.5 pt-1">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="heading-page">对局卷宗</h2>
            <span className="font-manuscript text-xs tracking-[0.08em] text-[var(--brass)] tabular-nums">
              共 {matches.length} 份记录
            </span>
          </div>
          <p className="text-xs text-[var(--ink-muted)]">
            复盘数据持久保存于本地浏览器。进入任意对局可切换圆桌布置、实时日志记录与长图导出。
          </p>
        </header>

        <DraftingRuleDivider />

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
          <p className="py-10 text-center text-sm text-[var(--ink-muted)]">
            正在加载对局…
          </p>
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
                  onDelete={() => void removeMatch(featuredMatch.id)}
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
                      onDelete={() => void removeMatch(match.id)}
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
    </div>
  )
}
