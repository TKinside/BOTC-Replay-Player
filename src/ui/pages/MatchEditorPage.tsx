import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { Match } from '@/domain'
import { getMatchService } from '@/application'
import {
  countUnassignedPlayers,
  findNextUnassignedPlayer,
} from '@/lib/roleAssignFlow'
import { useMatch } from '../hooks/useMatch'
import { SeatingCircle } from '../components/SeatingCircle'
import { ScriptJsonImport } from '../components/ScriptJsonImport'
import { AddPlayersPanel } from '../components/AddPlayersPanel'
import { PlayerEditor } from '../components/PlayerEditor'
import { EventLogPanel } from '../components/EventLogPanel'
import { ExportPanel } from '../components/ExportPanel'

type Tab = 'table' | 'log' | 'export'

export function MatchEditorPage() {
  const { matchId } = useParams()
  const { match, loading, error, update } = useMatch(matchId)
  const matchRef = useRef<Match | null>(null)
  const runQueueRef = useRef<Promise<unknown>>(Promise.resolve())
  const assignedInBatchRef = useRef<Set<string>>(new Set())

  const [tab, setTab] = useState<Tab>('table')
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | undefined>()
  const [batchAssignMode, setBatchAssignMode] = useState(false)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)

  useEffect(() => {
    matchRef.current = match
  }, [match])

  const selectedPlayer = useMemo(
    () => match?.players.find((p) => p.id === selectedPlayerId) ?? null,
    [match, selectedPlayerId],
  )
  const unassignedCount = useMemo(
    () => (match ? countUnassignedPlayers(match.players) : 0),
    [match],
  )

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

  function run(action: (current: Match) => Promise<Match>) {
    const task = runQueueRef.current.then(async () => {
      const current = matchRef.current
      if (!current) return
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

  async function exportImage() {
    const current = matchRef.current
    if (!current) return
    setBusy(true)
    setStatus(null)
    try {
      const blob = await service.exportLongImage(current)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${current.script.name}-${current.id}.png`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      setStatus('长图已导出（昵称原样保留）')
    } catch (e) {
      const message = e instanceof Error ? e.message : '导出失败'
      console.error('[MatchEditor] export', message, e)
      setStatus(message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <Link
          to="/"
          className="text-sm text-[var(--accent-soft)] underline-offset-2 hover:underline"
        >
          ← 返回列表
        </Link>
        <span className="truncate text-xs text-[var(--ink-muted)]">
          已自动保存 · {new Date(match.updatedAt).toLocaleTimeString()}
        </span>
      </div>

      <header>
        <h2 className="text-lg font-medium">{match.script.name}</h2>
        <p className="text-sm text-[var(--ink-muted)]">
          {match.players.length} 人 · {match.events.length} 条事件 · 说书人视角
        </p>
      </header>

      <nav className="sticky top-0 z-20 -mx-1 flex gap-1 overflow-x-auto border-b border-[var(--line)] bg-[var(--bg-deep)]/95 px-1 pb-px backdrop-blur-sm">
        {(
          [
            ['table', '圆桌'],
            ['log', '日志'],
            ['export', '导出'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setTab(id)
              setBatchAssignMode(false)
              setSelectedPlayerId(undefined)
              setStatus(null)
            }}
            className={`min-h-11 shrink-0 px-3 py-2 text-sm touch-manipulation ${
              tab === id
                ? 'border-b-2 border-[var(--accent)] text-[var(--ink)]'
                : 'text-[var(--ink-muted)]'
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      {status && (
        <p
          role="alert"
          className="text-sm text-[var(--accent-soft)] whitespace-pre-wrap"
        >
          {status}
        </p>
      )}

      {tab === 'table' && (
        <div className="flex flex-col gap-4">
          <ScriptJsonImport
            disabled={busy}
            headerActions={
              <button
                type="button"
                disabled={busy}
                onClick={startBatchRoleAssign}
                className="min-h-8 rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] leading-none text-[var(--ink)] shadow-sm touch-manipulation transition hover:border-[var(--accent)] disabled:opacity-60"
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

          <AddPlayersPanel
            busy={busy}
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

          {selectedPlayer && (
            <PlayerEditor
              key={selectedPlayer.id}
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
          )}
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
          onRecordEvent={(input) =>
            void run((current) => service.recordEvent(current, input))
          }
        />
      )}

      {tab === 'export' && (
        <ExportPanel
          match={match}
          busy={busy}
          onExportPng={() => void exportImage()}
        />
      )}
    </div>
  )
}
