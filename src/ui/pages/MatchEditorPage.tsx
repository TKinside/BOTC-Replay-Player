import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import {
  OUTCOME_SOURCE_META_KEY,
  resolveMatchOutcome,
  type Match,
} from '@/domain'
import { getMatchService } from '@/application'
import {
  countUnassignedPlayers,
  findNextUnassignedPlayer,
} from '@/lib/roleAssignFlow'
import { useAppSettings } from '../hooks/useAppSettings'
import { useCustomScripts } from '../hooks/useCustomScripts'
import { useMatch } from '../hooks/useMatch'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import { usePageTransition } from '../hooks/usePageTransition'
import {
  MOTION_SPRINGS,
  motionExitTransition,
  motionSpring,
  motionTransition,
} from '../lib/motionPrefs'
import { computeAssignProgressRatio } from '../lib/dialogMotion'
import {
  resolveEditorTabDirection,
  type TransitionDirection,
} from '../lib/pageTransition'
import {
  getLongImageStyleConfig,
  getPlayerNameFormatConfig,
} from '../lib/appSettings'
import {
  normalizeLongImageStyle,
  type LongImageStyleConfig,
} from '@/lib/exportStyle'
import { PinStarIcon } from '../components/DraftingIcons'
import {
  DraftingRuleDivider,
  TarotCornerBrackets,
} from '../components/GrimoireOrnaments'
import { SeatingCircle } from '../components/SeatingCircle'
import { ScriptJsonImport } from '../components/ScriptJsonImport'
import { ScriptLibraryModal } from '../components/ScriptLibraryModal'
import { AddPlayersPanel } from '../components/AddPlayersPanel'
import { PlayerEditor } from '../components/PlayerEditor'
import { EventLogPanel } from '../components/EventLogPanel'
import { OutcomeStampBadge } from '../components/motion/OutcomeStampBadge'
import {
  ExportPanel,
  type ExportResultInfo,
} from '../components/ExportPanel'
import { resolveMatchStatusBadge } from '../lib/matchStatusBadge'

type Tab = 'table' | 'log' | 'export'

function parseInitialEditorTab(raw: string | null): Tab {
  if (raw === 'log' || raw === 'export' || raw === 'table') return raw
  return 'table'
}

export function MatchEditorPage() {
  const { matchId } = useParams()
  const [searchParams] = useSearchParams()
  const { settings } = useAppSettings()
  const {
    scripts: customScripts,
    importFromJsonText: importCustomScriptJson,
    saveFromSnapshot: saveScriptToLibrary,
    renameScript: renameCustomScript,
    togglePin: togglePinCustomScript,
    markUsed: markCustomScriptUsed,
    deleteScript: deleteCustomScript,
  } = useCustomScripts()
  const motionOn = useMotionEnabled()
  const pageTransition = usePageTransition()
  const { match, loading, error, update } = useMatch(matchId)
  const matchRef = useRef<Match | null>(null)
  const runQueueRef = useRef<Promise<unknown>>(Promise.resolve())
  const assignedInBatchRef = useRef<Set<string>>(new Set())

  const [tabState, setTabState] = useState<{
    active: Tab
    dir: TransitionDirection
  }>(() => ({
    active: parseInitialEditorTab(searchParams.get('tab')),
    dir: 'none',
  }))
  const tab = tabState.active
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | undefined>()
  const [batchAssignMode, setBatchAssignMode] = useState(false)
  const [busy, setBusy] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportProgress, setExportProgress] = useState<string | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const [lastExport, setLastExport] = useState<ExportResultInfo | null>(null)
  const exportAbortRef = useRef<AbortController | null>(null)
  const lastExportUrlRef = useRef<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [scriptLibraryOpen, setScriptLibraryOpen] = useState(false)
  const [styleOverridesMatchId, setStyleOverridesMatchId] = useState(matchId)
  const [exportStyleOverrides, setExportStyleOverrides] = useState<
    Partial<LongImageStyleConfig>
  >({})

  if (styleOverridesMatchId !== matchId) {
    setStyleOverridesMatchId(matchId)
    setExportStyleOverrides({})
    setTabState({
      active: parseInitialEditorTab(searchParams.get('tab')),
      dir: 'none',
    })
  }

  const globalExportStyle = useMemo(
    () => getLongImageStyleConfig(settings),
    [settings],
  )
  const effectiveExportStyle = useMemo(
    () =>
      normalizeLongImageStyle({
        ...globalExportStyle,
        ...exportStyleOverrides,
      }),
    [globalExportStyle, exportStyleOverrides],
  )

  useEffect(() => {
    matchRef.current = match
  }, [match])

  useEffect(() => {
    return () => {
      exportAbortRef.current?.abort()
      if (lastExportUrlRef.current) {
        URL.revokeObjectURL(lastExportUrlRef.current)
        lastExportUrlRef.current = null
      }
    }
  }, [])

  const selectedPlayer = useMemo(
    () => match?.players.find((p) => p.id === selectedPlayerId) ?? null,
    [match, selectedPlayerId],
  )
  const unassignedCount = useMemo(
    () => (match ? countUnassignedPlayers(match.players) : 0),
    [match],
  )
  const resolvedOutcome = useMemo(
    () => (match ? resolveMatchOutcome(match) : null),
    [match],
  )
  const outcomeSelectValue = useMemo(() => {
    if (
      !match ||
      !match.outcome ||
      match.meta?.[OUTCOME_SOURCE_META_KEY] !== 'manual'
    ) {
      return 'auto'
    }
    if (match.outcome.winner === 'good') return 'good'
    if (match.outcome.winner === 'evil') return 'evil'
    if (match.outcome.winner === 'unset') return 'ongoing'
    const note = match.outcome.note?.trim() ?? ''
    return !note || note === '平局' || note === 'draw' ? 'draw' : 'custom'
  }, [match])

  if (loading) {
    return <p className="text-sm text-[var(--ink-muted)]">加载对局…</p>
  }

  if (error || !match) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-[var(--danger)]">{error ?? '对局不存在'}</p>
        <Link to="/" className="text-sm text-[var(--accent-soft)]">
          ← 返回列表
        </Link>
      </div>
    )
  }

  const service = getMatchService()

  function run(action: (current: Match) => Promise<Match>): Promise<Match | undefined> {
    const task = runQueueRef.current.then(async () => {
      const current = matchRef.current
      if (!current) return undefined
      setBusy(true)
      setStatus(null)
      try {
        const next = await action(current)
        matchRef.current = next
        update(next)
        return next
      } catch (e) {
        const message = e instanceof Error ? e.message : '操作失败'
        console.error('[MatchEditor]', message, e)
        setStatus(message)
        return undefined
      } finally {
        setBusy(false)
      }
    })
    runQueueRef.current = task.catch(() => undefined)
    return task
  }

  function startBatchRoleAssign() {
    const current = matchRef.current ?? match
    if (!current) return
    if (current.players.length === 0) {
      setStatus('圆桌尚无玩家，请先在下方添加玩家')
      return
    }
    if (current.script.roles.length === 0) {
      setStatus('当前脚本暂无角色，请先导入脚本 JSON')
      return
    }
    assignedInBatchRef.current.clear()
    const first = findNextUnassignedPlayer(current.players)
    if (!first) {
      setBatchAssignMode(false)
      setSelectedPlayerId(undefined)
      setStatus('全部玩家都已指派角色')
      return
    }
    setStatus(null)
    setBatchAssignMode(true)
    setSelectedPlayerId(first.id)
  }

  function handleClosePlayerEditor() {
    assignedInBatchRef.current.clear()
    setBatchAssignMode(false)
    setSelectedPlayerId(undefined)
  }

  function handleCompleteRoleAssign(assignedPlayerId: string) {
    if (!batchAssignMode) {
      setSelectedPlayerId(undefined)
      return
    }
    assignedInBatchRef.current.add(assignedPlayerId)
    const current = matchRef.current ?? match
    const assignedSeat = current?.players.find(
      (p) => p.id === assignedPlayerId,
    )
    const effectivePlayers = current
      ? current.players.map((p) =>
          assignedInBatchRef.current.has(p.id) && !p.roleId
            ? { ...p, roleId: '__pending__' }
            : p,
        )
      : []
    const nextUnassigned = findNextUnassignedPlayer(effectivePlayers, {
      afterSeatIndex: assignedSeat?.seatIndex,
      excludePlayerId: assignedPlayerId,
    })
    if (nextUnassigned) {
      setSelectedPlayerId(nextUnassigned.id)
    } else {
      assignedInBatchRef.current.clear()
      setBatchAssignMode(false)
      setSelectedPlayerId(undefined)
      setStatus('全部玩家都已指派角色')
    }
  }

  function handleSkipBatchSeat(skippedPlayerId: string) {
    const current = matchRef.current ?? match
    const skippedSeat = current?.players.find((p) => p.id === skippedPlayerId)
    const effectivePlayers = current
      ? current.players.map((p) =>
          assignedInBatchRef.current.has(p.id) && !p.roleId
            ? { ...p, roleId: '__pending__' }
            : p,
        )
      : []
    const nextUnassigned = findNextUnassignedPlayer(effectivePlayers, {
      afterSeatIndex: skippedSeat?.seatIndex,
      excludePlayerId: skippedPlayerId,
    })
    if (nextUnassigned) {
      setSelectedPlayerId(nextUnassigned.id)
    } else {
      assignedInBatchRef.current.clear()
      setBatchAssignMode(false)
      setSelectedPlayerId(undefined)
    }
  }

  function cancelExport() {
    exportAbortRef.current?.abort()
  }

  async function exportImage() {
    if (exporting) return
    const current = matchRef.current ?? match
    if (!current) return

    exportAbortRef.current?.abort()
    const controller = new AbortController()
    exportAbortRef.current = controller

    setExporting(true)
    setExportProgress('正在准备导出…')
    setExportError(null)
    setStatus(null)

    let timedOut = false
    const outerTimeout = window.setTimeout(() => {
      timedOut = true
      controller.abort()
    }, 40_000)

    try {
      const blob = await service.exportLongImage(current, {
        signal: controller.signal,
        onProgress: (p) => setExportProgress(p.label),
        style: effectiveExportStyle,
      })
      const url = URL.createObjectURL(blob)
      if (lastExportUrlRef.current) {
        URL.revokeObjectURL(lastExportUrlRef.current)
      }
      lastExportUrlRef.current = url
      const filename = `${current.script.name}-${current.id}.png`
      setLastExport({ url, filename, sizeBytes: blob.size })

      const a = document.createElement('a')
      a.href = url
      a.download = filename
      a.style.display = 'none'
      document.body.appendChild(a)
      a.click()
      a.remove()

      setStatus('长图已导出（昵称原样保留）')
    } catch (e) {
      const message = timedOut
        ? '长图导出超时，请稍后重试'
        : e instanceof Error
          ? e.message
          : '导出失败'
      console.error('[MatchEditor] export', message, e)
      setExportError(message)
      setStatus(message)
    } finally {
      window.clearTimeout(outerTimeout)
      if (exportAbortRef.current === controller) {
        exportAbortRef.current = null
      }
      setExporting(false)
      setExportProgress(null)
    }
  }

  return (
    <div className="flex flex-col gap-4 lg:gap-5">
      <div className="grimoire-sheet px-3 py-2 sm:px-4 sm:py-2.5 lg:sticky lg:top-0 lg:z-30">
        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <Link
              to="/"
              onClick={(e) => pageTransition(e, '/')}
              className="text-xs font-medium text-[var(--accent-soft)] underline-offset-2 hover:underline"
            >
              ← 返回对局列表
            </Link>
            <span aria-hidden="true" className="text-[var(--line)]">
              |
            </span>
            <h2 className="heading-card max-w-[18rem] truncate sm:max-w-[24rem]">
              {match.title || match.script.name}
            </h2>
            <span className="rounded border border-[var(--line)] bg-[var(--bg-deep)]/70 px-2 py-0.5 text-[11px] text-[var(--ink-muted)] tabular-nums">
              {match.script.name} · {match.players.length} 人
            </span>
            <OutcomeStampBadge status={resolveMatchStatusBadge(match)} />
          </div>

          <LayoutGroup id="grimoire-editor-tabs">
            <nav
              aria-label="对局工作台切换"
              className="flex flex-wrap items-center gap-1"
            >
              {(
                [
                  ['table', '圆桌'],
                  ['log', '编写日志'],
                  ['export', '长图导出'],
                ] as const
              ).map(([id, label]) => {
                const active = tab === id
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setTabState((prev) => ({
                        active: id,
                        dir: resolveEditorTabDirection(prev.active, id),
                      }))
                      setBatchAssignMode(false)
                      setSelectedPlayerId(undefined)
                      setStatus(null)
                    }}
                    className={`relative min-h-9 shrink-0 px-3 py-1.5 text-sm transition-colors touch-manipulation ${
                      active
                        ? 'font-semibold text-[var(--ink)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {label}
                    {active ? (
                      <motion.span
                        layoutId="grimoire-editor-tab-indicator"
                        data-testid="editor-tab-indicator"
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-1.5 bottom-0.5 flex items-center justify-center"
                        transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                      >
                        <span className="h-[1.5px] w-full bg-[var(--brass)]" />
                        <span className="absolute size-1.5 rotate-45 bg-[var(--accent)]" />
                      </motion.span>
                    ) : null}
                  </button>
                )
              })}
            </nav>
          </LayoutGroup>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
              <span className="shrink-0">胜负</span>
              <select
                aria-label="对局胜负"
                disabled={busy}
                value={outcomeSelectValue}
                onChange={(e) => {
                  const val = e.target.value
                  if (val === 'custom') return
                  void run((current) => {
                    if (val === 'auto') {
                      return service.setOutcome(current, undefined)
                    }
                    if (val === 'good') {
                      return service.setOutcome(
                        current,
                        { winner: 'good' },
                        'manual',
                      )
                    }
                    if (val === 'evil') {
                      return service.setOutcome(
                        current,
                        { winner: 'evil' },
                        'manual',
                      )
                    }
                    if (val === 'draw') {
                      return service.setOutcome(
                        current,
                        { winner: 'other', note: '平局' },
                        'manual',
                      )
                    }
                    return service.setOutcome(
                      current,
                      { winner: 'unset' },
                      'manual',
                    )
                  })
                }}
                className="min-h-8 rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-1 text-xs font-medium text-[var(--ink)]"
              >
                <option value="auto">
                  自动（
                  {resolvedOutcome
                    ? resolvedOutcome.kind === 'good'
                      ? '善良阵营胜'
                      : resolvedOutcome.kind === 'evil'
                        ? '邪恶阵营胜'
                        : resolvedOutcome.note || '已结束'
                    : '未结'}
                  ）
                </option>
                <option value="good">善良阵营胜</option>
                <option value="evil">邪恶阵营胜</option>
                <option value="draw">平局</option>
                <option value="ongoing">进行中（手动）</option>
                {outcomeSelectValue === 'custom' && resolvedOutcome && (
                  <option value="custom">
                    {resolvedOutcome.note || '自定义'}（手动）
                  </option>
                )}
              </select>
            </label>

            <span className="hidden truncate text-[11px] text-[var(--ink-muted)] tabular-nums xl:inline">
              已自动保存 · {new Date(match.updatedAt).toLocaleTimeString()} ·{' '}
              {match.events.length} 条记录
            </span>
          </div>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {status ? (
          <motion.div
            key={status}
            role="alert"
            data-testid="editor-status-banner"
            initial={motionOn ? { opacity: 0, y: -4 } : false}
            animate={{ opacity: 1, y: 0 }}
            exit={
              motionOn
                ? {
                    opacity: 0,
                    y: -4,
                    transition: motionExitTransition(true, 0.12),
                  }
                : { opacity: 0 }
            }
            transition={motionTransition(motionOn, 0.18)}
            className="grimoire-sheet flex items-center justify-between gap-2 border-l-[3px] border-l-[var(--brass)] px-3 py-2 text-sm text-[var(--accent-soft)]"
          >
            <span className="min-w-0 flex-1 whitespace-pre-wrap">{status}</span>
            <button
              type="button"
              onClick={() => setStatus(null)}
              aria-label="关闭提示"
              className="btn-ghost min-h-7 shrink-0 px-2 text-xs"
            >
              关闭
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <div
        key={tab}
        data-tab-panel={tab}
        data-tab-dir={tabState.dir}
        className={
          motionOn && tabState.dir !== 'none' ? 'grimoire-tab-enter' : undefined
        }
      >
        {tab === 'table' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.62fr)_minmax(19rem,1fr)] lg:items-start">
          <div className="flex min-w-0 flex-col gap-3">
            <ScriptJsonImport
              disabled={busy}
              leadingActions={
                <>
                  <button
                    type="button"
                    disabled={busy}
                    data-testid="open-script-library-btn"
                    onClick={() => setScriptLibraryOpen(true)}
                    className="btn-secondary min-h-9 px-3 py-1.5 text-xs font-medium leading-none shadow-xs"
                  >
                    剧本库
                  </button>
                  {match.script.origin.kind === 'townsquare-json'
                    ? (() => {
                        const isSaved = customScripts.some(
                          (s) =>
                            s.name.trim().toLowerCase() ===
                            match.script.name.trim().toLowerCase(),
                        )
                        return (
                          <button
                            type="button"
                            disabled={busy}
                            data-testid="save-current-script-btn"
                            onClick={() => {
                              void (async () => {
                                const { script, replaced } =
                                  await saveScriptToLibrary(match.script)
                                setStatus(
                                  replaced
                                    ? `已更新剧本库中的「${script.name}」`
                                    : `已收藏「${script.name}」至我的剧本库`,
                                )
                              })()
                            }}
                            className="btn-secondary min-h-9 border-[var(--brass)]/65 px-2.5 py-1.5 text-xs font-medium leading-none text-[var(--accent)] shadow-xs"
                          >
                            <PinStarIcon
                              filled={isSaved}
                              className="size-3.5 text-[var(--brass)]"
                            />
                            <span>{isSaved ? '更新剧本库' : '收藏至剧本库'}</span>
                          </button>
                        )
                      })()
                    : null}
                </>
              }
              headerActions={
                <button
                  type="button"
                  disabled={busy}
                  onClick={startBatchRoleAssign}
                  className="btn-secondary min-h-9 px-3 py-1.5 text-xs font-medium leading-none shadow-xs"
                >
                  {match.players.length > 0 && unassignedCount > 0
                    ? `批量指派角色（余 ${unassignedCount}）`
                    : '批量指派角色'}
                </button>
              }
              onImportJson={async (text) => {
                const current = matchRef.current
                if (!current) {
                  return { summary: '对局未加载', failed: true }
                }
                const { match: next, parse } =
                  await service.importScriptIntoMatch(current, text)
                if (!parse.ok) {
                  return {
                    summary: '脚本 JSON 无法解析',
                    warnings: parse.errors,
                    failed: true,
                  }
                }
                if (next) {
                  matchRef.current = next
                  update(next)
                }
                return {
                  summary: `已导入「${parse.snapshot.name}」（${parse.snapshot.roles.length} 角色）`,
                  warnings:
                    parse.warnings.length > 0 ? parse.warnings : undefined,
                }
              }}
            >
              <SeatingCircle
                match={match}
                selectedPlayerId={selectedPlayerId}
                onSelectPlayer={(id) => {
                  setBatchAssignMode(false)
                  setSelectedPlayerId((cur) => (cur === id ? undefined : id))
                }}
              />
            </ScriptJsonImport>

            <div className="grimoire-sheet flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs text-[var(--ink-muted)]">
              <span>
                点击座位编辑 · Tab 跳至下一空位
              </span>
              <span className="tabular-nums">
                {match.players.length} 位玩家 ·{' '}
                {unassignedCount > 0 ? `待指派 ${unassignedCount}` : '已全部指派'}
              </span>
            </div>
          </div>

          <aside className="flex flex-col gap-4 lg:sticky lg:top-16">
            <section className="grimoire-sheet relative overflow-hidden p-5">
              <TarotCornerBrackets />
              <div className="relative z-10">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="heading-section flex items-center gap-2">
                    <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--accent)]" />
                    添加玩家
                  </h3>
                  <span className="text-xs text-[var(--ink-muted)] tabular-nums">
                    当前 {match.players.length} 人
                  </span>
                </div>
                <DraftingRuleDivider className="my-3" />
                <AddPlayersPanel
                  busy={busy}
                  existingNames={match.players.map((p) => p.name)}
                  nameFormat={getPlayerNameFormatConfig(settings)}
                  defaultBatchCount={
                    settings.defaultSeatCount > 0 ? settings.defaultSeatCount : 8
                  }
                  onAddOne={(name) => {
                    // Add only — do not auto-open the seat edit / role modal.
                    void run((current) => service.addPlayer(current, name))
                  }}
                  onAddBatch={(names) => {
                    void run(async (current) => {
                      const next = await service.addPlayers(current, names)
                      setStatus(`已加入 ${names.length} 名玩家`)
                      return next
                    })
                  }}
                />
              </div>
            </section>

            <section className="grimoire-sheet relative overflow-hidden p-4">
              <TarotCornerBrackets />
              <div className="relative z-10 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="heading-card flex items-center gap-1.5">
                    <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--brass)]" />
                    指派进度
                  </h3>
                  <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                    角色库 {match.script.roles.length} 项
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
                  {match.players.length === 0
                    ? '尚未添加玩家'
                    : unassignedCount > 0
                      ? `待指派 ${unassignedCount} 人`
                      : '已全部指派'}
                </p>
                {match.players.length > 0 && (
                  <>
                    <div
                      aria-hidden="true"
                      data-testid="assign-progress-bar"
                      className="h-0.5 w-full overflow-hidden bg-[var(--line)]/70"
                    >
                      <motion.div
                        className="h-full origin-left"
                        style={{
                          backgroundColor:
                            unassignedCount === 0
                              ? 'var(--brass)'
                              : 'var(--crystal)',
                        }}
                        initial={false}
                        animate={{
                          scaleX: computeAssignProgressRatio(
                            match.players.length - unassignedCount,
                            match.players.length,
                          ),
                        }}
                        transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                      />
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={startBatchRoleAssign}
                      className="btn-secondary mt-1 min-h-9 w-full px-3 py-1.5 text-xs font-medium"
                    >
                      {unassignedCount > 0
                        ? `指派剩余 ${unassignedCount} 人`
                        : '批量指派角色'}
                    </button>
                  </>
                )}
              </div>
            </section>
          </aside>

          <AnimatePresence>
            {selectedPlayer ? (
              <PlayerEditor
                key="player-editor-shell"
                match={match}
                player={selectedPlayer}
                batchMode={batchAssignMode}
                batchRemainingCount={unassignedCount}
                onClose={handleClosePlayerEditor}
                onCompleteAssign={handleCompleteRoleAssign}
                onSkipSeat={handleSkipBatchSeat}
              onRename={(playerId, name) =>
                void run((current) =>
                  service.updatePlayer(current, playerId, { name }),
                )
              }
              onAssignRole={(playerId, roleId) =>
                void run((current) =>
                  service.assignRole(current, playerId, roleId),
                )
              }
              onAssignCognitiveOverride={(playerId, cognitiveOverrideRoleId) =>
                void run((current) =>
                  service.assignCognitiveOverrideRole(
                    current,
                    playerId,
                    cognitiveOverrideRoleId,
                  ),
                )
              }
              onClearRoles={(playerId) =>
                void run((current) =>
                  service.updatePlayer(current, playerId, {
                    roleId: undefined,
                    cognitiveOverrideRoleId: undefined,
                  }),
                )
              }
              onRemove={(playerId) =>
                void run(async (current) => {
                  const removedSeat = current.players.find(
                    (p) => p.id === playerId,
                  )
                  const next = await service.removePlayer(current, playerId)
                  if (batchAssignMode) {
                    const nextUnassigned = findNextUnassignedPlayer(
                      next.players,
                      { afterSeatIndex: (removedSeat?.seatIndex ?? 0) - 1 },
                    )
                    if (nextUnassigned) {
                      setSelectedPlayerId(nextUnassigned.id)
                    } else {
                      setBatchAssignMode(false)
                      setSelectedPlayerId(undefined)
                    }
                  } else {
                    setSelectedPlayerId(undefined)
                  }
                  return next
                })
              }
            />
            ) : null}
          </AnimatePresence>
        </div>
      )}

      {tab === 'log' && (
        <EventLogPanel
          match={match}
          onAdvancePhase={() =>
            void run((current) => service.advancePhase(current))
          }
          onRemovePhase={(phaseId) =>
            void run((current) => service.removePhase(current, phaseId))
          }
          onRemoveEvent={(eventId) =>
            void run((current) => service.removeEvent(current, eventId))
          }
          onReorderEvent={(eventId, targetPhaseId, targetIndex) =>
            void run((current) =>
              service.reorderEvent(current, eventId, targetPhaseId, targetIndex),
            )
          }
          onUpdateEvent={(eventId, patch) =>
            void run((current) => service.updateEvent(current, eventId, patch))
          }
          onUpdateStatusOverrides={(overrides) =>
            void run((current) =>
              service.updatePlayerStatusOverrides(current, overrides),
            )
          }
          onRecordEvent={async (input) => {
            const saved = await run((current) =>
              service.recordEvent(current, input),
            )
            return saved?.events[saved.events.length - 1]
          }}
        />
      )}

      {tab === 'export' && (
        <ExportPanel
          match={match}
          busy={exporting}
          progressLabel={exportProgress}
          errorMessage={exportError}
          lastExport={lastExport}
          style={effectiveExportStyle}
          hasOverrides={Object.keys(exportStyleOverrides).length > 0}
          onChangeStyle={(patch) =>
            setExportStyleOverrides((prev) => ({ ...prev, ...patch }))
          }
          onResetOverrides={() => setExportStyleOverrides({})}
          onExportPng={() => void exportImage()}
          onCancelExport={cancelExport}
        />
      )}
      <ScriptLibraryModal
        open={scriptLibraryOpen}
        match={match}
        customScripts={customScripts}
        busy={busy}
        onClose={() => setScriptLibraryOpen(false)}
        onSelectOfficial={async (editionId, clearIncompatibleRoles) => {
          const next = await run((current) =>
            service.applyOfficialEdition(current, editionId, {
              clearIncompatibleRoles,
            }),
          )
          if (next) {
            setStatus(`已切换至官方剧本「${next.script.name}」`)
          }
        }}
        onSelectCustom={async (script, clearIncompatibleRoles) => {
          const next = await run((current) =>
            service.setScriptSnapshot(current, script.snapshot, {
              clearIncompatibleRoles,
            }),
          )
          if (next) {
            void markCustomScriptUsed(script.id)
            setStatus(`已切换至剧本「${next.script.name}」`)
          }
        }}
        onImportCustomJson={importCustomScriptJson}
        onTogglePin={async (id) => {
          await togglePinCustomScript(id)
        }}
        onRenameCustom={async (id, nextName) => {
          await renameCustomScript(id, nextName)
        }}
        onDeleteCustom={async (id) => {
          await deleteCustomScript(id)
        }}
      />
      </div>
    </div>
  )
}
