import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { motion } from 'motion/react'
import { formatPhaseLabel, type Match, type Phase } from '@/domain'
import { resolvePlayerMentionColor } from '@/lib/customTextCompose'
import type { PlayerStatusSyncResult } from '@/lib/playerStatusSync'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import { toParchmentMentionInk } from '../lib/factionColor'
import { isEditableEventTarget } from '../lib/logShortcuts'
import { buildPrivateChatEventInput } from '../lib/logToolbarUtils'
import { MOTION_DURATION, motionTransition } from '../lib/motionPrefs'
import type { RecordEventInput } from '../lib/recordComposerMachine'
import { EventLogText } from './EventLogText'
import { RoleMentionInput } from './RoleMentionInput'

interface PrivateChatModalProps {
  match: Match
  phase: Phase
  players: readonly EffectivePlayer[]
  liveStatusSync?: PlayerStatusSyncResult
  enableQuickPickDigits?: boolean
  autoCommitOnClose?: boolean
  onCommit: (input: RecordEventInput) => Promise<unknown> | void
  onClose: () => void
}

function participantOrdinalLabel(index: number): string {
  if (index === 0) return '甲'
  if (index === 1) return '乙'
  return String(index + 1)
}

/**
 * Lightweight dedicated quick-log modal for two-or-more-player private chats.
 * Reuses `private-chat` log syntax, RoleMentionInput (@/& + coloring),
 * and supports rapid continuous entry via「提交并录下一组」.
 */
export function PrivateChatModal({
  match,
  phase,
  players,
  liveStatusSync,
  enableQuickPickDigits = true,
  autoCommitOnClose = false,
  onCommit,
  onClose,
}: PrivateChatModalProps) {
  const motionOn = useMotionEnabled()
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [content, setContent] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [loggedBatchCount, setLoggedBatchCount] = useState(0)

  const sortedPlayers = useMemo(
    () => players.slice().sort((a, b) => a.seatIndex - b.seatIndex),
    [players],
  )
  const playerById = useMemo(
    () => new Map(sortedPlayers.map((p) => [p.id, p])),
    [sortedPlayers],
  )

  const previewInput = useMemo(
    () =>
      buildPrivateChatEventInput({
        phaseId: phase.id,
        participantIds: selectedIds,
        content,
        match,
        players: sortedPlayers,
      }),
    [phase.id, selectedIds, content, match, sortedPlayers],
  )

  function toggleParticipant(playerId: string) {
    setSelectedIds((prev) =>
      prev.includes(playerId)
        ? prev.filter((id) => id !== playerId)
        : [...prev, playerId],
    )
  }

  function appendMentionToken(playerId: string) {
    const p = playerById.get(playerId)
    if (!p) return
    const token = `&${p.name} `
    setContent((cur) => {
      if (!cur) return token
      return /\s$/.test(cur) ? `${cur}${token}` : `${cur} ${token}`
    })
  }

  async function submitEntry(keepOpen: boolean) {
    if (!previewInput || submitting) return
    setSubmitting(true)
    try {
      await onCommit(previewInput)
      if (keepOpen) {
        setSelectedIds([])
        setContent('')
        setLoggedBatchCount((c) => c + 1)
      } else {
        onClose()
      }
    } finally {
      setSubmitting(false)
    }
  }

  function handleRequestClose() {
    if (submitting) return
    if (autoCommitOnClose && previewInput) {
      void submitEntry(false)
      return
    }
    onClose()
  }

  const keyHandlerRef = useRef<{
    onRequestClose: () => void
    onQuickDigit: (idx: number) => void
    enableQuickPickDigits: boolean
  }>({
    onRequestClose: () => {},
    onQuickDigit: () => {},
    enableQuickPickDigits,
  })

  useEffect(() => {
    keyHandlerRef.current = {
      onRequestClose: handleRequestClose,
      onQuickDigit: (idx: number) => {
        const target = sortedPlayers[idx]
        if (target) toggleParticipant(target.id)
      },
      enableQuickPickDigits,
    }
  })

  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return
        e.preventDefault()
        e.stopPropagation()
        keyHandlerRef.current.onRequestClose()
        return
      }
      if (
        keyHandlerRef.current.enableQuickPickDigits &&
        !isEditableEventTarget(e.target) &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey &&
        /^[1-9]$/.test(e.key)
      ) {
        e.preventDefault()
        keyHandlerRef.current.onQuickDigit(Number(e.key) - 1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  function handleModalKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && previewInput) {
      e.preventDefault()
      void submitEntry(e.shiftKey)
    }
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center p-0 sm:items-center sm:p-3"
      style={{ background: 'var(--overlay)' }}
      role="presentation"
      onClick={handleRequestClose}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="private-chat-modal-title"
        data-testid="private-chat-modal"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleModalKeyDown}
        initial={motionOn ? { opacity: 0, y: 8, scale: 0.985 } : false}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={motionTransition(motionOn, MOTION_DURATION.enter)}
        className="grimoire-card flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-2xl sm:max-w-xl sm:rounded-lg shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-panel)] px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <h3
              id="private-chat-modal-title"
              className="heading-card truncate"
            >
              记录私聊内容
            </h3>
            <span className="shrink-0 rounded border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-0.5 text-[11px] text-[var(--ink-muted)]">
              {formatPhaseLabel(phase.kind, phase.index)}
            </span>
            {loggedBatchCount > 0 && (
              <span
                data-testid="private-chat-batch-toast"
                className="shrink-0 rounded border border-[var(--good)]/35 bg-[var(--good)]/10 px-2 py-0.5 text-[11px] font-medium text-[var(--good)] tabular-nums"
              >
                已录入 {loggedBatchCount} 组
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {autoCommitOnClose && previewInput && (
              <button
                type="button"
                data-testid="private-chat-discard"
                disabled={submitting}
                onClick={onClose}
                className="btn-ghost h-8 shrink-0 px-2 text-xs text-[var(--ink-muted)]"
              >
                放弃
              </button>
            )}
            <button
              type="button"
              onClick={handleRequestClose}
              title={autoCommitOnClose ? '关闭并自动写入已选私聊内容' : '关闭'}
              className="btn-ghost h-8 shrink-0 px-2.5 text-xs"
            >
              关闭
            </button>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
          {/* Selected participants summary */}
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--ink)]">
                私聊双方（点击下方座位选择，至少 2 人）
              </span>
              {selectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="text-[11px] text-[var(--ink-muted)] underline-offset-2 hover:text-[var(--ink)] hover:underline"
                >
                  清空已选
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-2">
              {selectedIds.length === 0 ? (
                <>
                  <span className="rounded border border-dashed border-[var(--line-ornament)] px-2 py-0.5 text-xs text-[var(--ink-muted)]">
                    甲 · 待点选
                  </span>
                  <span aria-hidden className="text-xs text-[var(--ink-muted)]">
                    ↔
                  </span>
                  <span className="rounded border border-dashed border-[var(--line-ornament)] px-2 py-0.5 text-xs text-[var(--ink-muted)]">
                    乙 · 待点选
                  </span>
                </>
              ) : (
                <>
                  {selectedIds.map((pid, idx) => {
                    const p = playerById.get(pid)
                    if (!p) return null
                    const role = match.script.roles.find((r) => r.id === p.roleId)
                    const color = toParchmentMentionInk(
                      resolvePlayerMentionColor(role, p.alignment, p.alignmentColor),
                    )
                    return (
                      <span
                        key={pid}
                        className="inline-flex items-center gap-1 rounded border border-[var(--accent)]/40 bg-[var(--bg-elevated)] px-2 py-0.5 text-xs font-medium"
                      >
                        <span className="rounded bg-[var(--accent)]/15 px-1 text-[10px] font-semibold text-[var(--accent)]">
                          {participantOrdinalLabel(idx)}
                        </span>
                        <span style={color ? { color } : undefined}>
                          {match.settings.showSeatNumbers
                            ? `${p.seatIndex + 1}.${p.name}`
                            : p.name}
                        </span>
                        <button
                          type="button"
                          aria-label={`移除 ${p.name}`}
                          onClick={() => toggleParticipant(pid)}
                          className="ml-0.5 inline-flex size-4 items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-black/10 hover:text-[var(--ink)]"
                        >
                          ×
                        </button>
                      </span>
                    )
                  })}
                  {selectedIds.length === 1 && (
                    <>
                      <span aria-hidden className="text-xs text-[var(--ink-muted)]">
                        ↔
                      </span>
                      <span className="rounded border border-dashed border-[var(--line-ornament)] px-2 py-0.5 text-xs text-[var(--ink-muted)]">
                        乙 · 请再选 1 位玩家
                      </span>
                    </>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Seat selection grid */}
          {sortedPlayers.length === 0 ? (
            <p className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 px-3 py-3 text-xs text-[var(--ink-muted)]">
              当前圆桌尚无玩家，请先在「圆桌」添加玩家
            </p>
          ) : (
            <div
              data-testid="private-chat-seat-grid"
              className="grid max-h-48 grid-cols-2 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-3"
            >
              {sortedPlayers.map((p, idx) => {
                const role = match.script.roles.find((r) => r.id === p.roleId)
                const color = toParchmentMentionInk(
                  resolvePlayerMentionColor(role, p.alignment, p.alignmentColor),
                )
                const dead = Boolean(liveStatusSync?.byPlayerId.get(p.id)?.dead)
                const selectedIndex = selectedIds.indexOf(p.id)
                const isSelected = selectedIndex !== -1
                return (
                  <button
                    key={p.id}
                    type="button"
                    data-testid={`private-chat-seat-${p.id}`}
                    aria-pressed={isSelected}
                    onClick={() => toggleParticipant(p.id)}
                    className={`flex min-h-10 items-center justify-between gap-1.5 rounded-md border px-2.5 py-1.5 text-left transition active:scale-[0.98] touch-manipulation ${
                      isSelected
                        ? 'border-[var(--accent)] bg-[var(--accent)]/[0.08] ring-1 ring-[var(--accent)]/30'
                        : 'border-[var(--line)] bg-[var(--bg-deep)]/45 hover:border-[var(--accent-soft)] hover:bg-[var(--bg-elevated)]'
                    } ${dead ? 'opacity-70' : ''}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block truncate text-xs font-medium ${
                          dead ? 'line-through' : ''
                        }`}
                        style={color ? { color } : undefined}
                      >
                        {match.settings.showSeatNumbers
                          ? `${p.seatIndex + 1}. `
                          : ''}
                        {p.name}
                      </span>
                      <span className="block truncate text-[10px] text-[var(--ink-muted)]">
                        {role?.name ?? '未指派'}
                        {dead ? ' · 死' : ''}
                      </span>
                    </span>
                    {isSelected ? (
                      <span className="inline-flex size-5 shrink-0 items-center justify-center rounded bg-[var(--accent)] text-[10px] font-bold text-[#fbf8f0]">
                        {participantOrdinalLabel(selectedIndex)}
                      </span>
                    ) : (
                      enableQuickPickDigits &&
                      idx < 9 && (
                        <kbd className="hidden shrink-0 rounded border border-[var(--line)] bg-[var(--bg-panel)] px-1 py-0.5 text-[10px] leading-none text-[var(--ink-muted)] lg:inline-flex">
                          {idx + 1}
                        </kbd>
                      )
                    )}
                  </button>
                )
              })}
            </div>
          )}

          {/* Content textarea + quick participant mention buttons */}
          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
              <label
                htmlFor="private-chat-content-input"
                className="text-xs font-medium text-[var(--ink)]"
              >
                私聊内容（可选 · 支持 @角色 / &玩家 与划选着色）
              </label>
              {selectedIds.length > 0 && (
                <div className="flex flex-wrap items-center gap-1">
                  {selectedIds.map((pid) => {
                    const p = playerById.get(pid)
                    if (!p) return null
                    return (
                      <button
                        key={pid}
                        type="button"
                        onClick={() => appendMentionToken(pid)}
                        className="rounded border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-0.5 text-[11px] text-[var(--ink)] transition hover:border-[var(--brass)]"
                        title={`在正文中插入 ${p.name} 引用`}
                      >
                        + {p.seatIndex + 1}.{p.name}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            <RoleMentionInput
              id="private-chat-content-input"
              value={content}
              onChange={setContent}
              roles={match.script.roles}
              players={sortedPlayers}
              rows={3}
              aria-label="私聊内容"
              placeholder="例如：交换首夜信息，1号声称洗衣妇…"
              className="block w-full rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-3 py-2 text-base leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 transition-colors focus:border-[var(--brass)] focus:outline-none sm:text-sm"
            />
          </div>

          {/* Live formatted preview */}
          {previewInput && previewInput.text && (
            <div
              data-testid="private-chat-preview"
              className="rounded-md border border-[var(--line-ornament)]/60 bg-[var(--bg-panel)] px-3 py-2 text-xs leading-relaxed text-[var(--ink)]"
            >
              <span className="mr-1.5 text-[10px] font-medium text-[var(--ink-muted)]">
                日志预览
              </span>
              <EventLogText
                text={previewInput.text}
                roles={match.script.roles}
                players={sortedPlayers}
              />
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] bg-[var(--bg-panel)] px-4 py-3">
          <span className="hidden text-[11px] text-[var(--ink-muted)] sm:inline">
            Ctrl+Enter 写入 · Ctrl+Shift+Enter 连录下一组
          </span>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              data-testid="private-chat-submit-next"
              disabled={!previewInput || submitting}
              onClick={() => void submitEntry(true)}
              className="btn-secondary h-8 px-3 text-xs font-medium"
            >
              提交并录下一组
            </button>
            <button
              type="button"
              data-testid="private-chat-submit"
              disabled={!previewInput || submitting}
              onClick={() => void submitEntry(false)}
              className="btn-primary h-8 px-3.5 text-xs font-medium"
            >
              写入日志
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  )
}
