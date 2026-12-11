import { useState } from 'react'
import { Link } from 'react-router-dom'
import { LayoutGroup, motion } from 'motion/react'
import type { SavedCustomScript } from '@/domain'
import {
  officialRoleLibrary,
  type OfficialEditionId,
} from '@/adapters/script'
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
import { PinStarIcon } from '../DraftingIcons'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { CountUp } from '../stats/CountUp'

export type HomeLaunchScriptChoice =
  | { kind: 'official'; editionId: OfficialEditionId }
  | { kind: 'custom'; scriptId: string }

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

function HomeScriptSelector({
  selectedScript,
  onSelectScript,
  customScripts,
  motionOn,
  pageTransition,
}: {
  selectedScript: HomeLaunchScriptChoice
  onSelectScript: (next: HomeLaunchScriptChoice) => void
  customScripts: readonly SavedCustomScript[]
  motionOn: boolean
  pageTransition: PageTransitionHandler
}) {
  const [sourceTab, setSourceTab] = useState<'official' | 'custom'>(() =>
    selectedScript.kind === 'custom' && customScripts.length > 0
      ? 'custom'
      : 'official',
  )
  const editions = officialRoleLibrary.listEditions()
  const standardEditions = editions.filter((e) => e.category === 'standard')
  const teensyEditions = editions.filter((e) => e.category === 'teensyville')

  const activeCustom =
    selectedScript.kind === 'custom'
      ? customScripts.find((s) => s.id === selectedScript.scriptId)
      : undefined
  const activeEdition =
    selectedScript.kind === 'official'
      ? officialRoleLibrary.getEdition(selectedScript.editionId)
      : undefined
  const summaryLabel = activeCustom
    ? `${activeCustom.name} · ${activeCustom.snapshot.roles.length} 角色`
    : activeEdition
      ? activeEdition.travelerCount > 0
        ? `${activeEdition.name} · ${activeEdition.coreRoleCount}核心 + ${activeEdition.travelerCount}旅行者`
        : `${activeEdition.name} · ${activeEdition.coreRoleCount} 角色（小型）`
      : '暗流涌动'

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-[var(--ink-muted)]">
          开局剧本
        </span>
        <LayoutGroup id="home-script-source">
          <div
            role="tablist"
            aria-label="开局剧本来源"
            className="inline-flex rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-0.5 text-[11px]"
          >
            {(
              [
                ['official', `官方 ${editions.length}`],
                ['custom', `我的 ${customScripts.length}`],
              ] as const
            ).map(([tabId, label]) => {
              const active = sourceTab === tabId
              return (
                <button
                  key={tabId}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`home-script-tab-${tabId}`}
                  onClick={() => setSourceTab(tabId)}
                  className={`relative px-2 py-0.5 transition-colors touch-manipulation ${
                    active
                      ? 'font-semibold text-[var(--ink)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {active ? (
                    <motion.span
                      layoutId="home-script-source-pill"
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/55 bg-[var(--bg-elevated)]"
                      transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                    />
                  ) : null}
                  <span className="relative z-10 tabular-nums">{label}</span>
                </button>
              )
            })}
          </div>
        </LayoutGroup>
      </div>

      {sourceTab === 'official' ? (
        <div className="flex flex-col gap-1.5">
          <div className="grid grid-cols-3 gap-1.5">
            {standardEditions.map((ed) => {
              const active =
                selectedScript.kind === 'official' &&
                selectedScript.editionId === ed.id
              return (
                <button
                  key={ed.id}
                  type="button"
                  aria-pressed={active}
                  data-testid={`home-official-script-${ed.id}`}
                  onClick={() =>
                    onSelectScript({ kind: 'official', editionId: ed.id })
                  }
                  className={`min-h-8 truncate rounded-[2px] border px-2 py-1 text-center text-xs transition-colors touch-manipulation ${
                    active
                      ? 'border-[var(--brass)] bg-[var(--bg-panel)] font-semibold text-[var(--accent)]'
                      : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink)] hover:border-[var(--brass)]/65'
                  }`}
                >
                  {ed.name}
                </button>
              )
            })}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {teensyEditions.map((ed) => {
              const active =
                selectedScript.kind === 'official' &&
                selectedScript.editionId === ed.id
              return (
                <button
                  key={ed.id}
                  type="button"
                  aria-pressed={active}
                  data-testid={`home-official-script-${ed.id}`}
                  onClick={() =>
                    onSelectScript({ kind: 'official', editionId: ed.id })
                  }
                  className={`min-h-8 truncate rounded-[2px] border px-2 py-1 text-center text-xs transition-colors touch-manipulation ${
                    active
                      ? 'border-[var(--brass)] bg-[var(--bg-panel)] font-semibold text-[var(--accent)]'
                      : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink)] hover:border-[var(--brass)]/65'
                  }`}
                >
                  {ed.name}
                </button>
              )
            })}
          </div>
        </div>
      ) : customScripts.length === 0 ? (
        <div className="flex flex-col items-center gap-1.5 rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-panel)]/70 px-3 py-3 text-center">
          <p className="text-[11px] text-[var(--ink-muted)]">
            暂无自制剧本
          </p>
          <Link
            to="/settings#script-library"
            onClick={(e) => pageTransition(e, '/settings#script-library')}
            className="text-[11px] font-medium text-[var(--accent)] underline-offset-2 hover:underline"
          >
            去导入 →
          </Link>
        </div>
      ) : (
        <div className="flex max-h-36 flex-col gap-1 overflow-y-auto pr-0.5">
          {customScripts.map((script) => {
            const active =
              selectedScript.kind === 'custom' &&
              selectedScript.scriptId === script.id
            return (
              <button
                key={script.id}
                type="button"
                aria-pressed={active}
                data-testid={`home-custom-script-${script.id}`}
                onClick={() =>
                  onSelectScript({ kind: 'custom', scriptId: script.id })
                }
                className={`flex min-h-8 items-center justify-between gap-2 rounded-[2px] border px-2.5 py-1 text-left text-xs transition-colors touch-manipulation ${
                  active
                    ? 'border-[var(--brass)] bg-[var(--bg-panel)] font-semibold text-[var(--accent)]'
                    : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink)] hover:border-[var(--brass)]/65'
                }`}
              >
                <span className="flex min-w-0 items-center gap-1">
                  {script.pinned ? (
                    <PinStarIcon
                      filled
                      className="size-3 shrink-0 text-[var(--brass)]"
                    />
                  ) : null}
                  <span className="truncate">{script.name}</span>
                </span>
                <span className="shrink-0 text-[10px] text-[var(--ink-muted)] tabular-nums">
                  {script.snapshot.roles.length} 角色
                </span>
              </button>
            )
          })}
        </div>
      )}

      <p className="truncate text-[11px] text-[var(--ink-muted)] tabular-nums">
        已选：{summaryLabel}
      </p>
    </div>
  )
}

function NewMatchDeskCard({
  settings,
  creating,
  selectedScript,
  onSelectScript,
  customScripts,
  motionOn,
  onCreateMatch,
  pageTransition,
}: {
  settings: AppSettings
  creating: boolean
  selectedScript: HomeLaunchScriptChoice
  onSelectScript: (next: HomeLaunchScriptChoice) => void
  customScripts: readonly SavedCustomScript[]
  motionOn: boolean
  onCreateMatch: () => void
  pageTransition: PageTransitionHandler
}) {
  const customDefaultsActive = hasCustomNewMatchDefaults(settings)
  const customSummary = buildCustomDefaultsSummary(settings)
  const seatDesc =
    settings.defaultSeatCount > 0
      ? `${settings.defaultSeatCount} 人`
      : '空桌'
  const namingDesc = describePlayerNameFormat(getPlayerNameFormatConfig(settings))
  const phaseDesc = INITIAL_PHASE_LABELS[settings.initialPhaseMode]

  return (
    <section className="grimoire-sheet p-4">
      <TarotCornerBrackets />
      <div className="relative z-10 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="heading-card flex items-center gap-1.5">
            <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--accent)]" />
            新建对局
          </h3>
          <Link
            to="/settings#seating-defaults"
            onClick={(e) => pageTransition(e, '/settings#seating-defaults')}
            className="text-[11px] font-medium text-[var(--accent)] underline-offset-2 hover:underline"
          >
            默认设置
          </Link>
        </div>

        <HomeScriptSelector
          selectedScript={selectedScript}
          onSelectScript={onSelectScript}
          customScripts={customScripts}
          motionOn={motionOn}
          pageTransition={pageTransition}
        />

        <button
          type="button"
          disabled={creating}
          onClick={onCreateMatch}
          data-testid="home-create-match-btn"
          className="btn-primary min-h-11 w-full px-4 py-2.5 text-sm shadow-xs"
        >
          {creating ? '创建中…' : '+ 新建对局'}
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
            <span>默认：{customSummary}</span>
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
            胜率统计
          </h3>
          <Link
            to="/stats"
            onClick={(e) => pageTransition(e, '/stats')}
            className="text-[11px] font-medium text-[var(--crystal)] underline-offset-2 hover:underline"
          >
            详情 →
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-px border border-[var(--line)] bg-[var(--line)]">
          <div className="bg-[var(--bg-panel)]/75 px-3 py-2">
            <p className="text-[11px] text-[var(--ink-muted)]">总对局</p>
            <p className="font-manuscript text-base font-semibold text-[var(--ink)] tabular-nums">
              <CountUp value={summaryStats.totalMatches} />
            </p>
          </div>
          <div className="bg-[var(--bg-panel)]/75 px-3 py-2">
            <p className="text-[11px] text-[var(--ink-muted)]">已完结</p>
            <p className="font-manuscript text-base font-semibold text-[var(--ink)] tabular-nums">
              <CountUp value={summaryStats.finishedMatches} />
            </p>
          </div>
          <div className="bg-[var(--bg-panel)]/75 px-3 py-2">
            <p className="text-[11px] text-[var(--ink-muted)]">玩家</p>
            <p className="font-manuscript text-base font-semibold text-[var(--ink)] tabular-nums">
              <CountUp value={summaryStats.uniquePlayerCount} />
            </p>
          </div>
          <div className="bg-[var(--bg-panel)]/75 px-3 py-2">
            <p className="text-[11px] text-[var(--ink-muted)]">剧本</p>
            <p className="font-manuscript text-base font-semibold text-[var(--ink)] tabular-nums">
              <CountUp value={summaryStats.uniqueScriptCount} />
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
            暂无已完结对局
          </p>
        )}
      </div>
    </section>
  )
}

function QuickUtilitiesCard({
  motionOn,
  customScriptCount,
  pageTransition,
}: {
  motionOn: boolean
  customScriptCount: number
  pageTransition: PageTransitionHandler
}) {
  return (
    <section className="grimoire-sheet p-4">
      <TarotCornerBrackets />
      <div className="relative z-10 flex flex-col gap-2">
        <h3 className="heading-card flex items-center gap-1.5">
          <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--crystal)]" />
          快捷入口
        </h3>
        <div className="flex flex-col divide-y divide-[var(--line)]/75 text-xs">
          <Link
            to="/settings#script-library"
            onClick={(e) => pageTransition(e, '/settings#script-library')}
            className="flex min-h-9 items-center justify-between py-1.5 text-[var(--ink)] transition-colors hover:text-[var(--accent)] touch-manipulation"
          >
            <span>我的剧本库</span>
            <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
              {customScriptCount > 0 ? `${customScriptCount} 套 →` : '管理 →'}
            </span>
          </Link>
          <Link
            to="/settings#settings-backup-heading"
            onClick={(e) => pageTransition(e, '/settings#settings-backup-heading')}
            className="flex min-h-9 items-center justify-between py-1.5 text-[var(--ink)] transition-colors hover:text-[var(--accent)] touch-manipulation"
          >
            <span>备份与恢复</span>
            <span className="text-[var(--ink-muted)]">→</span>
          </Link>
          <Link
            to="/settings#export-style"
            onClick={(e) => pageTransition(e, '/settings#export-style')}
            className="flex min-h-9 items-center justify-between py-1.5 text-[var(--ink)] transition-colors hover:text-[var(--accent)] touch-manipulation"
          >
            <span>导出与日志</span>
            <span className="text-[var(--ink-muted)]">→</span>
          </Link>
          <button
            type="button"
            disabled={!motionOn}
            data-testid="home-replay-opening-btn"
            onClick={() => requestOpeningPlayback()}
            className="flex min-h-9 items-center justify-between py-1.5 text-left text-[var(--ink)] transition-colors hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50 touch-manipulation"
          >
            <span>开场动画</span>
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
  selectedScript,
  onSelectScript,
  customScripts,
  summaryStats,
  motionOn,
  onCreateMatch,
  pageTransition,
}: {
  settings: AppSettings
  creating: boolean
  selectedScript: HomeLaunchScriptChoice
  onSelectScript: (next: HomeLaunchScriptChoice) => void
  customScripts: readonly SavedCustomScript[]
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
        selectedScript={selectedScript}
        onSelectScript={onSelectScript}
        customScripts={customScripts}
        motionOn={motionOn}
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
        customScriptCount={customScripts.length}
        pageTransition={pageTransition}
      />
    </aside>
  )
}
