import { Link } from 'react-router-dom'
import { motion } from 'motion/react'
import type { MatchStatsSummary } from '@/lib/matchStats'
import { describePlayerNameFormat } from '@/lib/quickAddPlayers'
import {
  getPlayerNameFormatConfig,
  hasCustomNewMatchDefaults,
  type AppSettings,
  type InitialPhaseMode,
} from '../../lib/appSettings'
import {
  MOTION_SPRINGS,
  motionSpring,
} from '../../lib/motionPrefs'
import { requestOpeningPlayback } from '../../lib/openingIntro'
import { TarotCornerBrackets } from '../GrimoireOrnaments'

type PageTransitionHandler = (
  e: React.MouseEvent<HTMLAnchorElement>,
  to: string,
) => void

const INITIAL_PHASE_LABELS: Record<InitialPhaseMode, string> = {
  'setup-only': '仅准备阶段',
  'setup-and-night1': '准备 + 第 1 夜',
  'night1-only': '直接第 1 夜',
}

function buildCustomDefaultsSummary(settings: AppSettings): string {
  if (!hasCustomNewMatchDefaults(settings)) return ''
  const parts: string[] = []
  if (settings.defaultSeatCount > 0) {
    parts.push(`${settings.defaultSeatCount}人`)
  }
  const nameFormat = getPlayerNameFormatConfig(settings)
  if (settings.defaultPlayerNameTemplate !== 'x-hao-player') {
    parts.push(describePlayerNameFormat(nameFormat))
  }
  if (settings.initialPhaseMode === 'setup-and-night1') {
    parts.push('准备+第1夜')
  } else if (settings.initialPhaseMode === 'night1-only') {
    parts.push('直接第1夜')
  }
  return parts.join(' · ')
}

function NewMatchDeskCard({
  settings,
  creating,
  onCreateMatch,
  pageTransition,
}: {
  settings: AppSettings
  creating: boolean
  onCreateMatch: () => void
  pageTransition: PageTransitionHandler
}) {
  const customDefaultsActive = hasCustomNewMatchDefaults(settings)
  const customSummary = buildCustomDefaultsSummary(settings)
  const seatDesc =
    settings.defaultSeatCount > 0
      ? `${settings.defaultSeatCount} 人预设席位`
      : '空圆桌（进局加人）'
  const namingDesc = describePlayerNameFormat(getPlayerNameFormatConfig(settings))
  const phaseDesc = INITIAL_PHASE_LABELS[settings.initialPhaseMode]

  return (
    <section className="grimoire-sheet p-4">
      <TarotCornerBrackets />
      <div className="relative z-10 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="heading-card flex items-center gap-1.5">
            <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--accent)]" />
            开局工作台
          </h3>
          <Link
            to="/settings#seating-defaults"
            onClick={(e) => pageTransition(e, '/settings#seating-defaults')}
            className="text-[11px] font-medium text-[var(--accent)] underline-offset-2 hover:underline"
          >
            调整预设
          </Link>
        </div>

        <button
          type="button"
          disabled={creating}
          onClick={onCreateMatch}
          data-testid="home-create-match-btn"
          className="btn-primary min-h-11 w-full px-4 py-2.5 text-sm shadow-xs"
        >
          {creating ? '正在创建新局…' : '+ 新建对局'}
        </button>

        <dl className="divide-y divide-[var(--line)]/75 border-t border-[var(--line)]/80 pt-1 text-xs">
          <div className="flex items-center justify-between gap-2 py-1.5">
            <dt className="text-[var(--ink-muted)]">默认座次</dt>
            <dd className="font-medium text-[var(--ink)] tabular-nums">{seatDesc}</dd>
          </div>
          <div className="flex items-center justify-between gap-2 py-1.5">
            <dt className="text-[var(--ink-muted)]">昵称格式</dt>
            <dd className="truncate font-medium text-[var(--ink)]">{namingDesc}</dd>
          </div>
          <div className="flex items-center justify-between gap-2 py-1.5">
            <dt className="text-[var(--ink-muted)]">初始阶段</dt>
            <dd className="font-medium text-[var(--ink)]">{phaseDesc}</dd>
          </div>
        </dl>

        {customDefaultsActive && customSummary ? (
          <p
            data-testid="new-match-defaults-summary"
            className="flex flex-wrap items-center justify-between gap-1.5 rounded-[2px] border border-[var(--brass)]/35 bg-[var(--bg-panel)] px-2.5 py-1.5 text-[11px] text-[var(--ink-muted)]"
          >
            <span>建局默认：{customSummary}</span>
            <Link
              to="/settings#seating-defaults"
              onClick={(e) => pageTransition(e, '/settings#seating-defaults')}
              className="font-medium text-[var(--accent)] underline-offset-2 hover:underline"
            >
              调整
            </Link>
          </p>
        ) : null}
      </div>
    </section>
  )
}

function CareerRulerCard({
  summaryStats,
  motionOn,
  pageTransition,
}: {
  summaryStats: MatchStatsSummary
  motionOn: boolean
  pageTransition: PageTransitionHandler
}) {
  const goodPct =
    summaryStats.goodWinRate !== null
      ? Math.round(summaryStats.goodWinRate * 100)
      : null
  const evilPct =
    summaryStats.evilWinRate !== null ? 100 - (goodPct ?? 0) : null

  return (
    <section aria-label="对局统计摘要" className="grimoire-sheet p-4">
      <TarotCornerBrackets />
      <div className="relative z-10 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="heading-card flex items-center gap-1.5">
            <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--brass)]" />
            生涯与胜率标尺
          </h3>
          <Link
            to="/stats"
            onClick={(e) => pageTransition(e, '/stats')}
            className="text-[11px] font-medium text-[var(--crystal)] underline-offset-2 hover:underline"
          >
            完整统计 →
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-px border border-[var(--line)] bg-[var(--line)]">
          <div className="bg-[var(--bg-panel)]/75 px-3 py-2">
            <p className="text-[11px] text-[var(--ink-muted)]">总对局</p>
            <p className="font-manuscript text-base font-semibold text-[var(--ink)] tabular-nums">
              {summaryStats.totalMatches}
            </p>
          </div>
          <div className="bg-[var(--bg-panel)]/75 px-3 py-2">
            <p className="text-[11px] text-[var(--ink-muted)]">已完结</p>
            <p className="font-manuscript text-base font-semibold text-[var(--ink)] tabular-nums">
              {summaryStats.finishedMatches}
            </p>
          </div>
          <div className="bg-[var(--bg-panel)]/75 px-3 py-2">
            <p className="text-[11px] text-[var(--ink-muted)]">出场玩家</p>
            <p className="font-manuscript text-base font-semibold text-[var(--ink)] tabular-nums">
              {summaryStats.uniquePlayerCount}
            </p>
          </div>
          <div className="bg-[var(--bg-panel)]/75 px-3 py-2">
            <p className="text-[11px] text-[var(--ink-muted)]">记录剧本</p>
            <p className="font-manuscript text-base font-semibold text-[var(--ink)] tabular-nums">
              {summaryStats.uniqueScriptCount}
            </p>
          </div>
        </div>

        {goodPct !== null && evilPct !== null ? (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[11px] font-medium tabular-nums">
              <span className="text-[var(--good)]">
                善良 {summaryStats.goodWins} ({goodPct}%)
              </span>
              <span className="text-[var(--evil)]">
                邪恶 {summaryStats.evilWins} ({evilPct}%)
              </span>
            </div>
            <div className="relative h-2 w-full overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]">
              <motion.div
                initial={false}
                animate={{ scaleX: goodPct / 100 }}
                transition={motionSpring(motionOn, MOTION_SPRINGS.gentle)}
                style={{ transformOrigin: 'left center' }}
                className="absolute inset-y-0 left-0 w-full bg-[var(--good)]"
              />
              <motion.div
                initial={false}
                animate={{ scaleX: evilPct / 100 }}
                transition={motionSpring(motionOn, MOTION_SPRINGS.gentle)}
                style={{ transformOrigin: 'right center' }}
                className="absolute inset-y-0 right-0 w-full bg-[var(--evil)]"
              />
            </div>
          </div>
        ) : (
          <p className="text-xs text-[var(--ink-muted)]">
            {summaryStats.totalMatches === 0
              ? '创建并完结对局后，此处将呈现善恶胜率标尺与玩家生涯统计。'
              : '尚无已分胜负的完结场次，标尺将在首个结局诞生后展开。'}
          </p>
        )}
      </div>
    </section>
  )
}

function QuickUtilitiesCard({
  motionOn,
  pageTransition,
}: {
  motionOn: boolean
  pageTransition: PageTransitionHandler
}) {
  return (
    <section className="grimoire-sheet p-4">
      <TarotCornerBrackets />
      <div className="relative z-10 flex flex-col gap-2">
        <h3 className="heading-card flex items-center gap-1.5">
          <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--crystal)]" />
          说书人工具
        </h3>
        <div className="flex flex-col divide-y divide-[var(--line)]/75 text-xs">
          <Link
            to="/settings#settings-backup-heading"
            onClick={(e) => pageTransition(e, '/settings#settings-backup-heading')}
            className="flex min-h-9 items-center justify-between py-1.5 text-[var(--ink)] transition-colors hover:text-[var(--accent)] touch-manipulation"
          >
            <span>备份导出与恢复</span>
            <span className="text-[var(--ink-muted)]">→</span>
          </Link>
          <Link
            to="/settings#export-style"
            onClick={(e) => pageTransition(e, '/settings#export-style')}
            className="flex min-h-9 items-center justify-between py-1.5 text-[var(--ink)] transition-colors hover:text-[var(--accent)] touch-manipulation"
          >
            <span>长图与日志风格</span>
            <span className="text-[var(--ink-muted)]">→</span>
          </Link>
          <button
            type="button"
            disabled={!motionOn}
            data-testid="home-replay-opening-btn"
            onClick={() => requestOpeningPlayback()}
            className="flex min-h-9 items-center justify-between py-1.5 text-left text-[var(--ink)] transition-colors hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50 touch-manipulation"
          >
            <span>重播开场钟楼动画</span>
            <span className="text-[11px] text-[var(--ink-muted)]">
              {motionOn ? '预览' : '动效已关'}
            </span>
          </button>
        </div>
      </div>
    </section>
  )
}

export function StorytellerHomeRail({
  settings,
  creating,
  summaryStats,
  motionOn,
  onCreateMatch,
  pageTransition,
}: {
  settings: AppSettings
  creating: boolean
  summaryStats: MatchStatsSummary
  motionOn: boolean
  onCreateMatch: () => void
  pageTransition: PageTransitionHandler
}) {
  return (
    <aside
      aria-label="说书人快捷工具栏"
      className="flex flex-col gap-4 xl:sticky xl:top-5"
    >
      <NewMatchDeskCard
        settings={settings}
        creating={creating}
        onCreateMatch={onCreateMatch}
        pageTransition={pageTransition}
      />
      <CareerRulerCard
        summaryStats={summaryStats}
        motionOn={motionOn}
        pageTransition={pageTransition}
      />
      <QuickUtilitiesCard
        motionOn={motionOn}
        pageTransition={pageTransition}
      />
    </aside>
  )
}
